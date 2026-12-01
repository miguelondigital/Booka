import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Account } from '../../../shared/types.js'
import { createGoogleAuth } from '../../src/auth/google.js'
import { disconnectPrisma } from '../../src/db/client.js'
import type { MemoryMailer } from '../../src/email/mailer.js'
import { createClient, startTestServer, tokenFromMail } from '../support.js'

// Opt-in like api.test.ts. Google itself is stubbed: no network.
const databaseUrl = process.env.TEST_DATABASE_URL

type Client = ReturnType<typeof createClient>

/** Who the stubbed Google says signed in, or a failure. */
let googleUser: { email: string; email_verified: boolean; name?: string } | 'down' = {
  email: 'nobody@test.example',
  email_verified: true,
}
const fakeFetch = (async (input: string | URL | Request) => {
  if (googleUser === 'down') throw new Error('network down')
  const url = String(input)
  const body = url.includes('/token') ? { access_token: 'fake-token' } : googleUser
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
}) as typeof fetch

const settings = { clientId: 'test-client', clientSecret: 'test-secret' }

describe.skipIf(!databaseUrl)('Google sign-in (PostgreSQL)', () => {
  let server: Server
  let plainServer: Server
  let baseUrl: string
  let plainUrl: string
  let mailbox: MemoryMailer
  let count = 0

  beforeAll(async () => {
    ;({ server, baseUrl, mailbox } = await startTestServer(
      databaseUrl!,
      { google: settings },
      { google: createGoogleAuth(settings, 'https://booka.test', fakeFetch) },
    ))
    ;({ server: plainServer, baseUrl: plainUrl } = await startTestServer(databaseUrl!))
  })
  afterAll(async () => {
    server.close()
    plainServer.close()
    await disconnectPrisma()
  })

  const json = async <T>(response: Response | Promise<Response>) =>
    (await (await response).json()) as T

  const nextEmail = () => `google${++count}@test.example`

  /** Click "Continue with Google"; returns the state Google would send back. */
  const start = async (client: Client, redirect = '/') => {
    const response = await client.request(
      `/api/auth/google?redirect=${encodeURIComponent(redirect)}`,
      { redirect: 'manual' },
    )
    expect(response.status).toBe(302)
    const location = new URL(response.headers.get('location')!)
    expect(location.origin).toBe('https://accounts.google.com')
    expect(location.searchParams.get('client_id')).toBe('test-client')
    expect(location.searchParams.get('redirect_uri')).toBe(
      'https://booka.test/api/auth/google/callback',
    )
    return location.searchParams.get('state')!
  }

  /** Google sends the browser back; returns where Booka redirects to. */
  const callback = async (client: Client, query: Record<string, string>) => {
    const response = await client.request(
      `/api/auth/google/callback?${new URLSearchParams(query).toString()}`,
      { redirect: 'manual' },
    )
    expect(response.status).toBe(302)
    return response.headers.get('location')
  }

  const signInWithGoogle = async (redirect = '/') => {
    const client = createClient(baseUrl)
    const state = await start(client, redirect)
    const location = await callback(client, { code: 'a-code', state })
    return { client, location }
  }

  const me = async (client: Client) => {
    const response = await client.request('/api/auth/me')
    return response.status === 200 ? (await json<{ account: Account }>(response)).account : null
  }

  it('is hidden and unavailable when not configured', async () => {
    const client = createClient(plainUrl)
    expect(await json(client.request('/api/auth/options'))).toEqual({ google: false })
    expect((await client.request('/api/auth/google', { redirect: 'manual' })).status).toBe(404)
    expect(await json(createClient(baseUrl).request('/api/auth/options'))).toEqual({
      google: true,
    })
  })

  it('creates a verified, passwordless account and returns to the page', async () => {
    const email = nextEmail()
    googleUser = { email: email.toUpperCase(), email_verified: true, name: 'Gia Google' }
    const { client, location } = await signInWithGoogle('/join/HARBOUR001')
    expect(location).toBe('/join/HARBOUR001')
    expect(await me(client)).toMatchObject({ email, name: 'Gia Google', emailVerified: true })
    // No password was set.
    expect((await createClient(baseUrl).login(email, 'anything-at-all')).status).toBe(401)
  })

  it('signs in to an existing verified account, which keeps its password', async () => {
    const email = nextEmail()
    const owner = createClient(baseUrl)
    const signup = await owner.request('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Pat', email, password: 'a-long-password' },
    })
    const { account } = await json<{ account: Account }>(signup)
    const token = await tokenFromMail(mailbox, email, '/verify-email')
    await owner.request('/api/auth/verify-email', { method: 'POST', body: { token } })

    googleUser = { email, email_verified: true, name: 'Someone Else' }
    const { client } = await signInWithGoogle()
    expect(await me(client)).toMatchObject({ id: account.id, name: 'Pat' })
    expect((await createClient(baseUrl).login(email, 'a-long-password')).status).toBe(200)
    expect(await me(owner)).not.toBeNull()
  })

  it('takes over an unverified account: its password and sessions stop working', async () => {
    const email = nextEmail()
    const squatter = createClient(baseUrl)
    const signup = await squatter.request('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Squatter', email, password: 'a-long-password' },
    })
    const { account } = await json<{ account: Account }>(signup)

    googleUser = { email, email_verified: true, name: 'Real Owner' }
    const { client } = await signInWithGoogle()
    expect(await me(client)).toMatchObject({ id: account.id, emailVerified: true })
    expect(await me(squatter)).toBeNull()
    expect((await createClient(baseUrl).login(email, 'a-long-password')).status).toBe(401)
  })

  it('sends failures back to sign-in and keeps the return page', async () => {
    googleUser = { email: nextEmail(), email_verified: true }

    // Cancelled at Google.
    const cancelled = createClient(baseUrl)
    await start(cancelled, '/join/HARBOUR001')
    expect(await callback(cancelled, { error: 'access_denied' })).toBe(
      '/login?error=google&redirect=%2Fjoin%2FHARBOUR001',
    )

    // State doesn't match the cookie (forged callback).
    const forged = createClient(baseUrl)
    await start(forged)
    expect(await callback(forged, { code: 'a-code', state: 'not-the-state' })).toBe(
      '/login?error=google',
    )
    expect(await me(forged)).toBeNull()

    // No cookie at all.
    expect(await callback(createClient(baseUrl), { code: 'a-code', state: 'x' })).toBe(
      '/login?error=google',
    )

    // Google down, or the email not verified by Google.
    googleUser = 'down'
    expect((await signInWithGoogle()).location).toBe('/login?error=google')
    googleUser = { email: nextEmail(), email_verified: false }
    const unverified = await signInWithGoogle()
    expect(unverified.location).toBe('/login?error=google')
    expect(await me(unverified.client)).toBeNull()
  })

  it('only returns to paths on this site', async () => {
    for (const redirect of ['//evil.example', 'https://evil.example', '/\\evil.example']) {
      googleUser = { email: nextEmail(), email_verified: true }
      expect((await signInWithGoogle(redirect)).location, redirect).toBe('/')
    }
  })
})
