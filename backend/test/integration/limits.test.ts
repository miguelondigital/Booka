import { afterEach, describe, expect, it } from 'vitest'
import { disconnectPrisma } from '../../src/db/client.js'
import { createClient, startTestServer } from '../support.js'

// Opt-in like api.test.ts. Each test gets a fresh server, so limiter counters
// (kept in memory per server) start from zero.
const databaseUrl = process.env.TEST_DATABASE_URL

describe.skipIf(!databaseUrl)('rate limits and production settings', () => {
  const servers: { close: () => void }[] = []
  const start = async () => {
    const started = await startTestServer(databaseUrl!, {
      rateLimits: true,
      isProduction: true,
      secureCookies: true,
    })
    servers.push(started.server)
    return started
  }
  afterEach(async () => {
    for (const server of servers.splice(0)) server.close()
    await disconnectPrisma()
  })

  it('slows down repeated failed sign-ins for one email, existing or not', async () => {
    const { baseUrl } = await start()
    for (const email of ['maya@example.com', 'nobody@example.com']) {
      const statuses = []
      for (let attempt = 0; attempt < 11; attempt++) {
        statuses.push((await createClient(baseUrl).login(email, 'wrong-password')).status)
      }
      expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true)
      expect(statuses[10]).toBe(429)
    }
    // The block holds even for the right password until the window passes.
    expect((await createClient(baseUrl).login('maya@example.com')).status).toBe(429)
  })

  it('does not count successful sign-ins against the email', async () => {
    const { baseUrl } = await start()
    for (let attempt = 0; attempt < 12; attempt++) {
      expect((await createClient(baseUrl).login('riley@example.com')).status).toBe(200)
    }
  })

  it('caps sign-in attempts per IP across emails', async () => {
    const { baseUrl } = await start()
    const statuses = []
    for (let attempt = 0; attempt < 31; attempt++) {
      statuses.push(
        (await createClient(baseUrl).login(`spray${attempt}@example.com`, 'guess')).status,
      )
    }
    expect(statuses.at(-1)).toBe(429)
    const limited = await createClient(baseUrl).login('maya@example.com')
    expect(limited.status).toBe(429)
    expect(limited.headers.get('ratelimit-policy') ?? limited.headers.get('ratelimit')).toBeTruthy()
    expect(await limited.json()).toEqual({
      error: 'Too many attempts. Please wait a few minutes and try again.',
    })
  })

  it('limits password reset requests per email', async () => {
    const { baseUrl } = await start()
    const forgot = () =>
      createClient(baseUrl).request('/api/auth/password/forgot', {
        method: 'POST',
        body: { email: 'jordan@example.com' },
      })
    for (let attempt = 0; attempt < 3; attempt++) expect((await forgot()).status).toBe(204)
    expect((await forgot()).status).toBe(429)
  })

  it('sends HSTS and secure cookies in production', async () => {
    const { baseUrl } = await start()
    const response = await createClient(baseUrl).login('sam@example.com')
    expect(response.headers.get('strict-transport-security')).toContain('max-age=31536000')
    expect(response.headers.get('set-cookie')).toMatch(/;\s*Secure/i)
    expect(response.headers.get('content-security-policy')).toContain('upgrade-insecure-requests')
  })
})
