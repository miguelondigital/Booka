import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp, type AppDeps } from '../src/app.js'
import type { AppConfig } from '../src/config.js'
import { createMemoryMailer, type MemoryMailer } from '../src/email/mailer.js'

/** Password the test seed gives the demo accounts (test database only). */
export const TEST_PASSWORD = 'test-password-123'

export const testConfig = (databaseUrl: string, overrides: Partial<AppConfig> = {}): AppConfig => ({
  port: 0,
  databaseUrl,
  isProduction: false,
  appUrl: 'https://booka.test',
  clientDist: '/nonexistent',
  secureCookies: false,
  sessionTtlDays: 30,
  // The suite signs in far more often than a person would; rate limits get their own tests.
  rateLimits: false,
  email: { provider: 'memory', apiKey: undefined, from: 'Booka <test@booka.test>' },
  sentryDsn: undefined,
  browserSentryDsn: undefined,
  google: undefined,
  ...overrides,
})

export async function startTestServer(
  databaseUrl: string,
  overrides: Partial<AppConfig> = {},
  deps: Omit<AppDeps, 'mailer'> = {},
) {
  const mailbox = createMemoryMailer()
  const app = createApp(testConfig(databaseUrl, overrides), { ...deps, mailer: mailbox })
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, () => resolve(listening))
  })
  const { port } = server.address() as AddressInfo
  return { server, baseUrl: `http://127.0.0.1:${port}`, mailbox }
}

/**
 * The token from the newest email to `to` whose link points at `path`.
 * Polls briefly: some emails (password reset) are sent in the background.
 */
export async function tokenFromMail(mailbox: MemoryMailer, to: string, path: string) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const mail = mailbox.sent.findLast(
      (candidate) =>
        candidate.to === to && candidate.text.includes(`https://booka.test${path}?token=`),
    )
    const token = mail?.text.match(/\?token=([\w%-]+)/)?.[1]
    if (token) return decodeURIComponent(token)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(`No ${path} email to ${to}`)
}

interface RequestOptions {
  method?: string
  body?: unknown
  headers?: Record<string, string>
  /** 'manual' to inspect redirects (Google sign-in) instead of following them. */
  redirect?: 'follow' | 'manual'
}

/** A tiny browser stand-in: sends JSON and keeps the session cookie. */
export function createClient(baseUrl: string) {
  let cookie = ''
  async function request(
    path: string,
    { method = 'GET', body, headers = {}, redirect = 'follow' }: RequestOptions = {},
  ) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: body === undefined ? null : JSON.stringify(body),
      redirect,
    })
    for (const setCookie of response.headers.getSetCookie()) {
      const pair = setCookie.split(';')[0] ?? ''
      cookie = pair.endsWith('=') ? '' : pair
    }
    return response
  }
  return {
    request,
    get cookie() {
      return cookie
    },
    set cookie(value: string) {
      cookie = value
    },
    login: (email: string, password = TEST_PASSWORD) =>
      request('/api/auth/login', { method: 'POST', body: { email, password } }),
  }
}
