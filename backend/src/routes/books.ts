import { Router } from 'express'
import { requireAccount } from '../auth/sessions.js'
import type { BookService } from '../services/books.js'
import type { MeetingService } from '../services/meetings.js'
import type { ReviewService } from '../services/reviews.js'
import { numberOrNull, stringField } from './fields.js'

/**
 * One book of a club: overview, discussion, progress, posting, reactions,
 * reviews and meetings. Members only.
 */
export function booksRouter(
  books: BookService,
  reviews: ReviewService,
  meetings: MeetingService,
): Router {
  const router = Router()
  const base = '/clubs/:clubId/books/:bookId'

  // Owner: set or clear the finish-by date.
  router.patch(base, async (req, res) => {
    const { clubId, bookId } = req.params
    const targetDate = (req.body as { targetDate?: unknown } | undefined)?.targetDate
    await books.setTargetDate(clubId, bookId, requireAccount(res).id, targetDate ?? null)
    res.status(204).end()
  })

  router.get(base, async (req, res) => {
    const { clubId, bookId } = req.params
    res.json(await books.getOverview(clubId, bookId, requireAccount(res).id))
  })

  // Filtered on the server for the signed-in member's checkpoint in this book.
  router.get(`${base}/discussion`, async (req, res) => {
    const { clubId, bookId } = req.params
    res.json(await books.getDiscussion(clubId, bookId, requireAccount(res).id))
  })

  router.put(`${base}/progress`, async (req, res) => {
    const { clubId, bookId } = req.params
    const { checkpointIndex } = (req.body ?? {}) as { checkpointIndex?: unknown }
    res.json(await books.updateProgress(clubId, bookId, requireAccount(res).id, checkpointIndex))
  })

  // Only title/body are read; the server stamps the author's checkpoint.
  router.post(`${base}/threads`, async (req, res) => {
    const { clubId, bookId } = req.params
    const thread = await books.createThread(clubId, bookId, requireAccount(res).id, {
      title: stringField(req.body, 'title'),
      body: stringField(req.body, 'body'),
    })
    res.status(201).json(thread)
  })

  router.post(`${base}/threads/:threadId/replies`, async (req, res) => {
    const { clubId, bookId, threadId } = req.params
    const reply = await books.createReply(clubId, bookId, requireAccount(res).id, threadId, {
      body: stringField(req.body, 'body'),
    })
    res.status(201).json(reply)
  })

  router.put(`${base}/reactions`, async (req, res) => {
    const { clubId, bookId } = req.params
    const body = (req.body ?? {}) as { target?: unknown; emoji?: unknown; active?: unknown }
    const reactions = await books.react(clubId, bookId, requireAccount(res).id, {
      target: body.target,
      id: stringField(req.body, 'id'),
      emoji: body.emoji,
      active: body.active,
    })
    res.json({ reactions })
  })

  router.put(`${base}/review`, async (req, res) => {
    const { clubId, bookId } = req.params
    res.json(
      await reviews.save(clubId, bookId, requireAccount(res).id, {
        rating: numberOrNull(req.body, 'rating') ?? Number.NaN,
        body: stringField(req.body, 'body'),
      }),
    )
  })

  router.delete(`${base}/review`, async (req, res) => {
    const { clubId, bookId } = req.params
    res.json(await reviews.remove(clubId, bookId, requireAccount(res).id))
  })

  router.post(`${base}/meetings`, async (req, res) => {
    const { clubId, bookId } = req.params
    const meeting = await meetings.create(clubId, bookId, requireAccount(res).id, {
      startsAt: stringField(req.body, 'startsAt'),
      durationMinutes: numberOrNull(req.body, 'durationMinutes') ?? Number.NaN,
      location: stringField(req.body, 'location'),
      checkpointIndex: numberOrNull(req.body, 'checkpointIndex'),
    })
    res.status(201).json(meeting)
  })

  router.delete(`${base}/meetings/:meetingId`, async (req, res) => {
    const { clubId, bookId, meetingId } = req.params
    await meetings.remove(clubId, bookId, requireAccount(res).id, meetingId)
    res.status(204).end()
  })

  // A real URL (not a blob) so phones open it straight in their calendar app.
  router.get(`${base}/meetings/:meetingId/calendar.ics`, async (req, res) => {
    const { clubId, bookId, meetingId } = req.params
    const ics = await meetings.calendar(clubId, bookId, requireAccount(res).id, meetingId)
    res
      .type('text/calendar; charset=utf-8')
      .set('content-disposition', 'attachment; filename="booka-meeting.ics"')
      .send(ics)
  })

  return router
}
