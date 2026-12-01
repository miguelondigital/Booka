import { randomBytes } from 'node:crypto'
import { Router, type CookieOptions } from 'express'
import type { GoogleAuth } from '../auth/google.js'
import { readCookie, requireAccount, sessionToken, type SessionStore } from '../auth/sessions.js'
import { notFound } from '../errors.js'
import { logger } from '../logger.js'
import type { RateLimiters } from '../security.js'
import type { AccountService } from '../services/accounts.js'
import { stringField } from './fields.js'

/** Holds the OAuth `state` and the page to return to while the user is at Google. */
const GOOGLE_COOKIE = 'booka_google'

/** Only follow same-site, path-only redirects (same rule as the sign-in page). */
export function safeRedirect(target: unknown): string {
  return typeof target === 'string' &&
    target.startsWith('/') &&
    !target.startsWith('//') &&
    !target.includes('\\')
    ? target
    : '/'
}

export function authRouter(
  accounts: AccountService,
  sessions: SessionStore,
  limits: RateLimiters,
  options: { google: GoogleAuth | undefined; secureCookies: boolean },
): Router {
  const router = Router()
  const { google } = options
  const googleCookie: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: options.secureCookies,
    path: '/api/auth/google',
  }

  router.post('/auth/signup', limits.signup, async (req, res) => {
    const account = await accounts.signup({
      name: stringField(req.body, 'name'),
      email: stringField(req.body, 'email'),
      password: stringField(req.body, 'password'),
    })
    await sessions.start(res, account.id)
    res.status(201).json({ account })
  })

  router.post('/auth/login', limits.loginByIp, limits.loginByEmail, async (req, res) => {
    const account = await accounts.login({
      email: stringField(req.body, 'email'),
      password: stringField(req.body, 'password'),
    })
    await sessions.start(res, account.id)
    res.json({ account })
  })

  router.post('/auth/logout', async (req, res) => {
    await sessions.end(res, sessionToken(req.headers.cookie))
    res.status(204).end()
  })

  // Sign out of every device, including this one.
  router.post('/auth/logout-all', async (req, res) => {
    await sessions.endAllFor(requireAccount(res).id)
    await sessions.end(res, sessionToken(req.headers.cookie))
    res.status(204).end()
  })

  // Which sign-in options the sign-in page should show.
  router.get('/auth/options', (_req, res) => {
    res.json({ google: Boolean(google) })
  })

  // "Continue with Google": remember state + return page, then go to Google.
  router.get('/auth/google', limits.loginByIp, (req, res) => {
    if (!google) throw notFound('Google sign-in is not set up.')
    const state = randomBytes(24).toString('base64url')
    res.cookie(GOOGLE_COOKIE, `${state}:${safeRedirect(req.query.redirect)}`, {
      ...googleCookie,
      maxAge: 10 * 60 * 1000,
    })
    res.redirect(google.authorizeUrl(state))
  })

  // Google sends the browser back here with ?code&state (or ?error if cancelled).
  router.get('/auth/google/callback', limits.loginByIp, async (req, res) => {
    const saved = readCookie(req.headers.cookie, GOOGLE_COOKIE) ?? ''
    res.clearCookie(GOOGLE_COOKIE, googleCookie)
    const separator = saved.indexOf(':')
    const state = separator > 0 ? saved.slice(0, separator) : ''
    const redirect = safeRedirect(saved.slice(separator + 1))
    const fail = () => {
      const query = new URLSearchParams({ error: 'google' })
      if (redirect !== '/') query.set('redirect', redirect)
      res.redirect(`/login?${query.toString()}`)
    }

    const code = req.query.code
    if (!google || !state || req.query.state !== state || typeof code !== 'string' || !code) {
      return fail()
    }
    const profile = await google.profile(code)
    if (!profile) return fail()
    try {
      const account = await accounts.signInWithGoogle(profile)
      await sessions.start(res, account.id)
    } catch (error) {
      logger.error('google sign-in failed', { error })
      return fail()
    }
    res.redirect(redirect)
  })

  router.get('/auth/me', (_req, res) => {
    res.json({ account: requireAccount(res) })
  })

  // Email verification link (from signup or an email change).
  router.post('/auth/verify-email', limits.tokens, async (req, res) => {
    res.json({ account: await accounts.verifyEmail(stringField(req.body, 'token')) })
  })

  router.post('/auth/verify-email/resend', limits.sendsEmail, async (_req, res) => {
    await accounts.resendVerification(requireAccount(res).id)
    res.status(204).end()
  })

  // Always 204, whether or not the email has an account.
  router.post(
    '/auth/password/forgot',
    limits.resetRequestByIp,
    limits.resetRequestByEmail,
    async (req, res) => {
      await accounts.requestPasswordReset(stringField(req.body, 'email'))
      res.status(204).end()
    },
  )

  // Reset with the emailed token; signs the member in on this device only.
  router.post('/auth/password/reset', limits.tokens, async (req, res) => {
    const account = await accounts.resetPassword(
      stringField(req.body, 'token'),
      stringField(req.body, 'password'),
    )
    await sessions.start(res, account.id)
    res.json({ account })
  })

  return router
}
