import { Router } from 'express'
import { requireAccount, sessionToken, type SessionStore } from '../auth/sessions.js'
import type { RateLimiters } from '../security.js'
import type { AccountService } from '../services/accounts.js'
import { stringField } from './fields.js'

/** The signed-in member's own account. */
export function accountRouter(
  accounts: AccountService,
  sessions: SessionStore,
  limits: RateLimiters,
): Router {
  const router = Router()

  router.get('/account', async (_req, res) => {
    res.json(await accounts.profile(requireAccount(res).id))
  })

  router.patch('/account', async (req, res) => {
    const account = await accounts.updateName(requireAccount(res).id, stringField(req.body, 'name'))
    res.json({ account })
  })

  // Sends a confirmation link to the new address; the email switches once it's clicked.
  router.put('/account/email', limits.passwordConfirm, limits.sendsEmail, async (req, res) => {
    res.json(
      await accounts.requestEmailChange(
        requireAccount(res).id,
        stringField(req.body, 'email'),
        stringField(req.body, 'password'),
      ),
    )
  })

  // Change password; every other device is signed out.
  router.put('/account/password', limits.passwordConfirm, async (req, res) => {
    const memberId = requireAccount(res).id
    await accounts.changePassword(
      memberId,
      stringField(req.body, 'currentPassword'),
      stringField(req.body, 'newPassword'),
    )
    await sessions.endAllFor(memberId, sessionToken(req.headers.cookie))
    res.status(204).end()
  })

  router.delete('/account', limits.passwordConfirm, async (req, res) => {
    await accounts.deleteAccount(requireAccount(res).id, stringField(req.body, 'password'))
    await sessions.end(res, sessionToken(req.headers.cookie))
    res.status(204).end()
  })

  return router
}
