import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'
import { rateLimit, type Options } from 'express-rate-limit'
import helmet from 'helmet'
import { normalizeEmail } from '../../shared/validation.js'
import type { AppConfig } from './config.js'
import { logger } from './logger.js'

/**
 * Security headers. The CSP only allows the app's own scripts, styles and API
 * (plus the Sentry ingest host when browser error reporting is configured).
 * HSTS is only sent in production, where the site is served over HTTPS.
 */
export function securityHeaders(config: AppConfig): RequestHandler {
  const sentryOrigin = (() => {
    try {
      return config.browserSentryDsn ? new URL(config.browserSentryDsn).origin : undefined
    } catch {
      return undefined
    }
  })()

  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // Vue sets inline style attributes for dynamic values (progress bars).
        styleSrc: ["'self'", "'unsafe-inline'"],
        // Book covers from Open Library (see shared/books.ts). Older covers
        // redirect to archive.org, which serves them from *.archive.org hosts.
        imgSrc: [
          "'self'",
          'data:',
          'https://covers.openlibrary.org',
          'https://archive.org',
          'https://*.archive.org',
        ],
        fontSrc: ["'self'"],
        connectSrc: ["'self'", ...(sentryOrigin ? [sentryOrigin] : [])],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(config.isProduction ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    strictTransportSecurity: config.isProduction
      ? { maxAge: 60 * 60 * 24 * 365, includeSubDomains: true }
      : false,
    // Reset and verification tokens live in page URLs: never leak them via Referer.
    referrerPolicy: { policy: 'no-referrer' },
  })
}

/** Use the platform's request id (Render sends x-request-id) or make one. */
export const requestLogging: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id')
  const requestId = incoming && /^[\w-]{8,128}$/.test(incoming) ? incoming : randomUUID()
  res.locals.requestId = requestId
  res.setHeader('x-request-id', requestId)
  const started = performance.now()
  res.on('finish', () => {
    // Paths only: query strings can carry tokens.
    const fields = {
      requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Math.round(performance.now() - started),
      memberId: (res.locals.account as { id?: string } | undefined)?.id,
    }
    if (fields.path?.startsWith('/api/health')) logger.debug('request', fields)
    else if (res.statusCode >= 500) logger.error('request', fields)
    else logger.info('request', fields)
  })
  next()
}

const MINUTE = 60 * 1000

/**
 * Rate limits (in memory, per server instance). Keys are client IPs —
 * `trust proxy` is set so Render's proxy reports the real client — or, for
 * sign-in and password reset, the email being targeted.
 */
export function rateLimiters(config: AppConfig) {
  const make = (name: string, options: Partial<Options>): RequestHandler => {
    if (!config.rateLimits) return (_req, _res, next) => next()
    return rateLimit({
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      ...options,
      handler: (req, res) => {
        logger.warn('rate limited', { limiter: name, path: req.originalUrl.split('?')[0] })
        res
          .status(429)
          .json({ error: 'Too many attempts. Please wait a few minutes and try again.' })
      },
    })
  }

  const byEmail = (prefix: string) => (req: { body?: unknown }) =>
    `${prefix}:${normalizeEmail(String((req.body as { email?: unknown } | undefined)?.email ?? ''))}`

  return {
    /** Everything under /api: a generous ceiling against floods and scraping. */
    api: make('api', { windowMs: 15 * MINUTE, limit: 1500 }),
    /** Sign-in attempts per IP (credential stuffing). */
    loginByIp: make('login-ip', { windowMs: 15 * MINUTE, limit: 30 }),
    /**
     * Failed sign-ins per targeted email (password guessing). Applies whether
     * or not the account exists, so it reveals nothing about which do.
     */
    loginByEmail: make('login-email', {
      windowMs: 15 * MINUTE,
      limit: 10,
      skipSuccessfulRequests: true,
      keyGenerator: byEmail('login'),
    }),
    signup: make('signup', { windowMs: 60 * MINUTE, limit: 10 }),
    /** Password reset requests, per IP and per targeted email. */
    resetRequestByIp: make('reset-ip', { windowMs: 60 * MINUTE, limit: 10 }),
    resetRequestByEmail: make('reset-email', {
      windowMs: 60 * MINUTE,
      limit: 3,
      keyGenerator: byEmail('reset'),
    }),
    /** Submitting email-link tokens (verify, reset). */
    tokens: make('tokens', { windowMs: 15 * MINUTE, limit: 30 }),
    /** Actions that send email from a signed-in account (resend, change email). */
    sendsEmail: make('sends-email', { windowMs: 60 * MINUTE, limit: 10 }),
    /** Password checks while signed in (change password, change email, delete). */
    passwordConfirm: make('password-confirm', {
      windowMs: 15 * MINUTE,
      limit: 10,
      skipSuccessfulRequests: true,
    }),
    /** Invite previews and joins (guessing codes). */
    invites: make('invites', { windowMs: 15 * MINUTE, limit: 60 }),
    /** Book lookups, which call Open Library. */
    bookSearch: make('book-search', { windowMs: 15 * MINUTE, limit: 60 }),
  }
}

export type RateLimiters = ReturnType<typeof rateLimiters>
