import { Router } from 'express'
import { requireAccount } from '../auth/sessions.js'
import type { RateLimiters } from '../security.js'
import type { BookSearch } from '../services/bookSearch.js'

/** Look up books on Open Library to fill in title, author, cover and pages. */
export function bookSearchRouter(bookSearch: BookSearch, limits: RateLimiters): Router {
  const router = Router()

  router.get('/book-search', limits.bookSearch, async (req, res) => {
    requireAccount(res)
    const query = typeof req.query.q === 'string' ? req.query.q : ''
    res.json({ results: await bookSearch.search(query) })
  })

  return router
}
