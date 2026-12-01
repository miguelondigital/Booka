/** The genres a club can pick, in display order. Anything else is rejected. */
export const GENRES = [
  'Fiction',
  'Fantasy',
  'Sci-Fi',
  'Mystery/Thriller',
  'Romance',
  'Horror',
  'Non-fiction',
  'Biography',
  'History',
  'Classics',
  'Other',
] as const

export type Genre = (typeof GENRES)[number]

export function isGenre(value: unknown): value is Genre {
  return GENRES.includes(value as Genre)
}
