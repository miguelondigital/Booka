import type { NewBookInput } from '../../../shared/types.js'

type Body = Record<string, unknown> | undefined

/** Read a string field from a JSON body; anything else becomes ''. */
export function stringField(body: unknown, field: string): string {
  const value = (body as Body)?.[field]
  return typeof value === 'string' ? value : ''
}

/** Read an optional number: absent or null → null; anything else non-numeric → NaN (invalid). */
export function numberOrNull(body: unknown, field: string): number | null {
  const value = (body as Body)?.[field]
  if (value === undefined || value === null) return null
  return typeof value === 'number' ? value : Number.NaN
}

/** Read an optional string: absent or null → null. */
export function stringOrNull(body: unknown, field: string): string | null {
  const value = (body as Body)?.[field]
  if (value === undefined || value === null) return null
  return typeof value === 'string' ? value : ''
}

/**
 * Read a book from a JSON body: { title, author, checkpoints: string[],
 * targetDate?, coverId?, pageCount?, suggestionId? }.
 */
export function bookField(body: unknown): NewBookInput {
  const checkpoints = (body as Body)?.checkpoints
  return {
    title: stringField(body, 'title'),
    author: stringField(body, 'author'),
    checkpoints: Array.isArray(checkpoints)
      ? checkpoints.map((label) => (typeof label === 'string' ? label : ''))
      : [],
    targetDate: stringOrNull(body, 'targetDate'),
    coverId: numberOrNull(body, 'coverId'),
    pageCount: numberOrNull(body, 'pageCount'),
    suggestionId: stringOrNull(body, 'suggestionId'),
  }
}
