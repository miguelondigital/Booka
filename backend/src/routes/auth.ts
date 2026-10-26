import { Router } from 'express'
import { requireAccount, sessionToken, type SessionStore } from '../auth/sessions.js'
import type { RateLimiters } from '../security.js'
import type { AccountService } from '../services/accounts.js'
import { stringField } from './fields.js'

export function authRouter(
  accounts: AccountService,
  sessions: SessionStore,
  limits: RateLimiters,
): Router {
  const router = Router()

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
