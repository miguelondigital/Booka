import { Router } from 'express'
import { requireAccount } from '../auth/sessions.js'
import type { SuggestionService } from '../services/suggestions.js'
import { numberOrNull, stringField } from './fields.js'

/** A club's "Up next" list of suggested books and votes. Members only. */
export function suggestionsRouter(suggestions: SuggestionService): Router {
  const router = Router()
  const base = '/clubs/:clubId/suggestions'

  router.get(base, async (req, res) => {
    res.json({ suggestions: await suggestions.list(req.params.clubId, requireAccount(res).id) })
  })

  router.post(base, async (req, res) => {
    const suggestion = await suggestions.create(req.params.clubId, requireAccount(res).id, {
      title: stringField(req.body, 'title'),
      author: stringField(req.body, 'author'),
      coverId: numberOrNull(req.body, 'coverId'),
      pageCount: numberOrNull(req.body, 'pageCount'),
      note: stringField(req.body, 'note'),
    })
    res.status(201).json(suggestion)
  })

  router.put(`${base}/:suggestionId/vote`, async (req, res) => {
    const voted = (req.body as { voted?: unknown } | undefined)?.voted
    res.json(
      await suggestions.vote(
        req.params.clubId,
        requireAccount(res).id,
        req.params.suggestionId,
        voted,
      ),
    )
  })

  router.delete(`${base}/:suggestionId`, async (req, res) => {
    await suggestions.remove(req.params.clubId, requireAccount(res).id, req.params.suggestionId)
    res.status(204).end()
  })

  return router
}
