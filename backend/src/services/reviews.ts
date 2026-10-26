import type { PrismaClient } from '../generated/prisma/client.js'
import type { BookReviews, ReviewInput, ReviewItem } from '../../../shared/types.js'
import { validateReviewInput } from '../../../shared/validation.js'
import { isVisibleAt } from '../../../shared/visibility.js'
import { badRequest } from '../errors.js'
import { forbidden } from './access.js'
import type { BookService } from './books.js'

const toItem = (review: {
  memberId: string
  rating: number
  body: string
  updatedAt: Date
}): ReviewItem => ({
  memberId: review.memberId,
  rating: review.rating,
  body: review.body,
  updatedAt: review.updatedAt.toISOString(),
})

/**
 * A book's reviews as one reader may see them. Review text counts as written
 * at the book's last checkpoint, so the visibility rule decides who reads
 * other members' reviews. The average and count are shown to everyone.
 */
export async function reviewsFor(
  prisma: PrismaClient,
  bookId: string,
  readerId: string,
  readerIndex: number,
  lastIndex: number,
): Promise<BookReviews> {
  const rows = await prisma.review.findMany({ where: { bookId }, orderBy: { updatedAt: 'desc' } })
  const finished = isVisibleAt(lastIndex, readerIndex)
  const mine = rows.find((row) => row.memberId === readerId)
  const total = rows.reduce((sum, row) => sum + row.rating, 0)
  return {
    average: rows.length ? Math.round((total / rows.length) * 10) / 10 : null,
    count: rows.length,
    mine: mine ? toItem(mine) : null,
    others: finished ? rows.filter((row) => row.memberId !== readerId).map(toItem) : [],
    canReview: finished,
  }
}

/** Writing and removing your own review of a book. */
export function createReviewService(prisma: PrismaClient, books: BookService) {
  return {
    async save(
      clubId: string,
      bookId: string,
      memberId: string,
      input: ReviewInput,
    ): Promise<BookReviews> {
      const error = validateReviewInput(input)
      if (error) throw badRequest(error)
      const { book, readerIndex } = await books.access(clubId, bookId, memberId)
      const lastIndex = book.checkpoints.length - 1
      if (!isVisibleAt(lastIndex, readerIndex)) throw forbidden('Finish the book to review it.')
      const data = { rating: input.rating, body: input.body.trim() }
      await prisma.review.upsert({
        where: { memberId_bookId: { memberId, bookId } },
        create: { memberId, bookId, ...data },
        update: data,
      })
      return reviewsFor(prisma, bookId, memberId, readerIndex, lastIndex)
    },

    async remove(clubId: string, bookId: string, memberId: string): Promise<BookReviews> {
      const { book, readerIndex } = await books.access(clubId, bookId, memberId)
      await prisma.review.deleteMany({ where: { memberId, bookId } })
      return reviewsFor(prisma, bookId, memberId, readerIndex, book.checkpoints.length - 1)
    },
  }
}

export type ReviewService = ReturnType<typeof createReviewService>
