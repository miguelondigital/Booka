/**
 * Open Library cover image for a stored cover id. Only the numeric id is
 * stored, never a URL, so a book can't point the page at an arbitrary image.
 */
export function coverUrl(coverId: number, size: 'S' | 'M' | 'L' = 'M'): string {
  return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`
}
