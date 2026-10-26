import type { BookSearchResult } from '../../../shared/types.js'
import { LIMITS, validateSearchQuery } from '../../../shared/validation.js'
import { HttpError, badRequest } from '../errors.js'
import { logger } from '../logger.js'

type Fetch = typeof fetch

interface OpenLibraryDoc {
  title?: unknown
  author_name?: unknown
  cover_i?: unknown
  number_of_pages_median?: unknown
  first_publish_year?: unknown
}

const positiveInt = (value: unknown) =>
  Number.isInteger(value) && (value as number) > 0 ? (value as number) : null

const unavailable = () =>
  new HttpError(502, 'Book search is unavailable right now. You can still type the details in.')

/**
 * Book lookup through Open Library's public search API (no key needed).
 * Proxied by the server so the browser only talks to Booka, and so tests can
 * pass a stub `fetch`.
 */
export function createBookSearch(appUrl: string, fetchFn: Fetch = fetch) {
  return {
    async search(rawQuery: string): Promise<BookSearchResult[]> {
      const error = validateSearchQuery(rawQuery)
      if (error) throw badRequest(error)
      const url =
        'https://openlibrary.org/search.json?' +
        new URLSearchParams({
          q: rawQuery.trim(),
          limit: '8',
          fields: 'title,author_name,cover_i,number_of_pages_median,first_publish_year',
        }).toString()

      let docs: OpenLibraryDoc[]
      try {
        const response = await fetchFn(url, {
          signal: AbortSignal.timeout(5000),
          headers: { 'user-agent': `Booka (${appUrl})`, accept: 'application/json' },
        })
        if (!response.ok) throw new Error(`Open Library answered HTTP ${response.status}`)
        const data = (await response.json()) as { docs?: unknown }
        docs = Array.isArray(data.docs) ? (data.docs as OpenLibraryDoc[]) : []
      } catch (cause) {
        logger.warn('book search failed', { error: cause })
        throw unavailable()
      }

      return docs.flatMap((doc) => {
        if (typeof doc.title !== 'string' || !doc.title.trim()) return []
        const author = Array.isArray(doc.author_name) ? doc.author_name[0] : undefined
        const pageCount = positiveInt(doc.number_of_pages_median)
        return [
          {
            title: doc.title.trim().slice(0, LIMITS.bookTitleMax),
            author: typeof author === 'string' ? author.trim().slice(0, LIMITS.authorMax) : '',
            coverId: positiveInt(doc.cover_i),
            pageCount: pageCount && pageCount <= LIMITS.pageCountMax ? pageCount : null,
            year: positiveInt(doc.first_publish_year),
          },
        ]
      })
    },
  }
}

export type BookSearch = ReturnType<typeof createBookSearch>
