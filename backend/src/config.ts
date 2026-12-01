import { resolve } from 'node:path'
import type { GoogleSettings } from './auth/google.js'
import { repoRoot } from './env.js'

export type EmailProvider = 'console' | 'resend' | 'postmark' | 'memory'

export interface AppConfig {
  port: number
  databaseUrl: string
  isProduction: boolean
  /** Public origin of the site, used in emailed links (no trailing slash). */
  appUrl: string
  /** Built Vue app served in production. */
  clientDist: string
  /** Send the session cookie only over HTTPS (on in production). */
  secureCookies: boolean
  sessionTtlDays: number
  /** Turn off only in automated tests that make many requests from one IP. */
  rateLimits: boolean
  email: {
    provider: EmailProvider
    apiKey: string | undefined
    from: string
  }
  /** Sentry DSN for server errors (optional). */
  sentryDsn: string | undefined
  /** Sentry DSN baked into the frontend build, so CSP can allow reporting to it. */
  browserSentryDsn: string | undefined
  /** "Continue with Google"; off unless both the client id and secret are set. */
  google: GoogleSettings | undefined
}

/** Defaults to "console": emails are logged instead of sent (see email/mailer.ts). */
function readEmailProvider(value: string | undefined): EmailProvider {
  const provider = (value ?? '').trim().toLowerCase() || 'console'
  if (provider === 'resend' || provider === 'postmark' || provider === 'console') return provider
  throw new Error(`EMAIL_PROVIDER must be "resend", "postmark" or "console".`)
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (!env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL is not set. Copy .env.example to .env and point it at PostgreSQL.',
    )
  }
  const isProduction = env.NODE_ENV === 'production'

  // Render sets RENDER_EXTERNAL_URL automatically; APP_URL wins (custom domain).
  const appUrl = (
    env.APP_URL ||
    env.RENDER_EXTERNAL_URL ||
    (isProduction ? '' : 'http://localhost:5173')
  )
    .trim()
    .replace(/\/+$/, '')
  if (!appUrl) {
    throw new Error(
      'APP_URL is not set. It is needed for links in emails (e.g. https://booka.example.com).',
    )
  }

  const provider = readEmailProvider(env.EMAIL_PROVIDER)
  if ((provider === 'resend' || provider === 'postmark') && !env.EMAIL_API_KEY) {
    throw new Error(`EMAIL_PROVIDER=${provider} needs EMAIL_API_KEY.`)
  }

  return {
    port: Number(env.PORT) || 3000,
    databaseUrl: env.DATABASE_URL,
    isProduction,
    appUrl,
    clientDist: resolve(repoRoot, 'frontend/dist'),
    secureCookies: isProduction,
    sessionTtlDays: Number(env.SESSION_TTL_DAYS) || 30,
    rateLimits: env.RATE_LIMITS !== 'off',
    email: {
      provider,
      apiKey: env.EMAIL_API_KEY || undefined,
      from: env.EMAIL_FROM || 'Booka <no-reply@localhost>',
    },
    sentryDsn: env.SENTRY_DSN || undefined,
    browserSentryDsn: env.VITE_SENTRY_DSN || undefined,
    google:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
        : undefined,
  }
}
