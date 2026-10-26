import type { PrismaClient } from '../generated/prisma/client.js'
import type {
  Book,
  BookOverview,
  Discussion,
  Member,
  NewReplyInput,
  NewThreadInput,
  ProgressResult,
  ReactionSummary,
  Reply,
  Thread,
  VisibleThread,
} from '../../../shared/types.js'
import { REACTIONS, isReaction } from '../../../shared/reactions.js'
import {
  isCheckpointIndex,
  utcDay,
  validateReplyInput,
  validateTargetDate,
  validateThreadInput,
} from '../../../shared/validation.js'
import { buildVisibleFeed, isVisibleAt } from '../../../shared/visibility.js'
import { badRequest, notFound } from '../errors.js'
import { currentBookOrder, requireMembership, requireOwner } from './access.js'
import { meetingsFor } from './meetings.js'
import { reviewsFor } from './reviews.js'

type ReactionRow = { emoji: string; memberId: string }

type PostRow = {
  id: string
  threadId: string
  authorId: string
  body: string
  createdAt: Date
  checkpoint: { index: number }
  reactions?: ReactionRow[]
}

/** Counts per emoji in REACTIONS order, leaving out unused ones. */
export function summarizeReactions(rows: ReactionRow[], readerId: string): ReactionSummary[] {
  return REACTIONS.flatMap((emoji) => {
    const matching = rows.filter((row) => row.emoji === emoji)
    return matching.length
      ? [{ emoji, count: matching.length, mine: matching.some((row) => row.memberId === readerId) }]
      : []
  })
}

const toReply = (post: PostRow, readerId: string): Reply => ({
  id: post.id,
  threadId: post.threadId,
  authorId: post.authorId,
  body: post.body,
  checkpointIndex: post.checkpoint.index,
  createdAt: post.createdAt.toISOString(),
  reactions: summarizeReactions(post.reactions ?? [], readerId),
})

/** The shared `Book` fields of a database row. */
export const toBook = (book: {
  id: string
  title: string
  author: string
  targetDate: Date | null
  coverId: number | null
  pageCount: number | null
}): Book => ({
  id: book.id,
  title: book.title,
  author: book.author,
  targetDate: book.targetDate ? utcDay(book.targetDate) : null,
  coverId: book.coverId,
  pageCount: book.pageCount,
})

const reactionSelect = { select: { emoji: true, memberId: true } } as const

/**
 * Reading and discussing one book of a club, for a signed-in member.
 *
 * Discussion is filtered here, on the server, with the shared visibility rule
 * before it is returned. Hidden threads never leave this module and hidden
 * replies leave only as a count. Past books work exactly like the current one:
 * each member's progress in that book decides what they see.
 */
export function createBookService(prisma: PrismaClient) {
  /** Membership check + the book (with checkpoints) + the member's progress in it. */
  async function access(clubId: string, bookId: string, memberId: string) {
    const club = await requireMembership(prisma, clubId, memberId)
    const book = await prisma.book.findFirst({
      where: { id: bookId, clubId },
      include: { checkpoints: { orderBy: { index: 'asc' } } },
    })
    if (!book) throw notFound('Book not found.')

    let progress = await prisma.progress.findUnique({
      where: { memberId_bookId: { memberId, bookId } },
      include: { checkpoint: true },
    })
    // A member without progress in this book starts at its first checkpoint.
    // Parallel requests can race here, so insert with ON CONFLICT DO NOTHING
    // and read back whichever row won.
    if (!progress) {
      const first = book.checkpoints[0]
      if (!first) throw new Error(`Book ${book.id} has no checkpoints.`)
      await prisma.progress.createMany({
        data: [{ memberId, bookId, checkpointId: first.id }],
        skipDuplicates: true,
      })
      progress = await prisma.progress.findUniqueOrThrow({
        where: { memberId_bookId: { memberId, bookId } },
        include: { checkpoint: true },
      })
    }
    return { club, book, progress, readerIndex: progress.checkpoint.index }
  }

  /** All threads of a book, unfiltered. Internal only — never return this directly. */
  async function allThreads(bookId: string, readerId: string): Promise<Thread[]> {
    const threads = await prisma.thread.findMany({
      where: { bookId },
      orderBy: { createdAt: 'asc' },
      include: {
        checkpoint: true,
        reactions: reactionSelect,
        posts: {
          orderBy: { createdAt: 'asc' },
          include: { checkpoint: true, reactions: reactionSelect },
        },
      },
    })
    return threads.map((thread) => ({
      id: thread.id,
      authorId: thread.authorId,
      title: thread.title,
      body: thread.body,
      checkpointIndex: thread.checkpoint.index,
      createdAt: thread.createdAt.toISOString(),
      reactions: summarizeReactions(thread.reactions, readerId),
      replies: thread.posts.map((post) => toReply(post, readerId)),
    }))
  }

  async function discussionFor(
    bookId: string,
    readerIndex: number,
    readerId: string,
    lastSeenAt: Date,
  ): Promise<Discussion> {
    return {
      readerCheckpointIndex: readerIndex,
      threads: buildVisibleFeed(await allThreads(bookId, readerId), readerIndex),
      lastSeenAt: lastSeenAt.toISOString(),
    }
  }

  /** Current club members with their checkpoint in the book (0 if not started). */
  async function membersIn(clubId: string, bookId: string): Promise<Member[]> {
    const memberships = await prisma.membership.findMany({
      where: { clubId },
      include: {
        member: {
          select: {
            id: true,
            name: true,
            progress: { where: { bookId }, select: { checkpoint: { select: { index: true } } } },
          },
        },
      },
    })
    return memberships
      .map(({ member }) => ({
        id: member.id,
        name: member.name,
        checkpointIndex: member.progress[0]?.checkpoint.index ?? 0,
      }))
      .sort((a, b) => a.checkpointIndex - b.checkpointIndex || a.name.localeCompare(b.name))
  }

  /** A thread or reply the member can see, or a 404 that doesn't reveal it exists. */
  async function visibleTarget(
    bookId: string,
    readerIndex: number,
    target: 'thread' | 'reply',
    id: string,
  ) {
    if (target === 'thread') {
      const thread = await prisma.thread.findFirst({
        where: { id, bookId },
        include: { checkpoint: true },
      })
      if (!thread || !isVisibleAt(thread.checkpoint.index, readerIndex)) {
        throw notFound('Not found.')
      }
      return { threadId: thread.id, postId: null }
    }
    const post = await prisma.post.findFirst({
      where: { id, thread: { bookId } },
      include: { checkpoint: true, thread: { include: { checkpoint: true } } },
    })
    if (
      !post ||
      !isVisibleAt(post.thread.checkpoint.index, readerIndex) ||
      !isVisibleAt(post.checkpoint.index, readerIndex)
    ) {
      throw notFound('Not found.')
    }
    return { threadId: null, postId: post.id }
  }

  return {
    access,
    membersIn,

    /**
     * Visible threads and replies by others in a book since the member last
     * opened its discussion. Built from the filtered feed so the visibility
     * rule stays in one place; clubs are small enough for that to be cheap.
     */
    async newCountFor(bookId: string, memberId: string): Promise<number> {
      const progress = await prisma.progress.findUnique({
        where: { memberId_bookId: { memberId, bookId } },
        include: { checkpoint: { select: { index: true } } },
      })
      if (!progress) return 0
      const { threads } = await discussionFor(
        bookId,
        progress.checkpoint.index,
        memberId,
        progress.seenAt,
      )
      const seen = progress.seenAt.toISOString()
      const isNew = (item: { authorId: string; createdAt: string }) =>
        item.authorId !== memberId && item.createdAt > seen
      return threads.reduce(
        (count, thread) => count + (isNew(thread) ? 1 : 0) + thread.replies.filter(isNew).length,
        0,
      )
    },

    async getOverview(clubId: string, bookId: string, memberId: string): Promise<BookOverview> {
      const { club, book, readerIndex } = await access(clubId, bookId, memberId)
      const [members, current, reviews, meetings] = await Promise.all([
        membersIn(clubId, bookId),
        prisma.book.findFirst({
          where: { clubId },
          orderBy: currentBookOrder,
          select: { id: true },
        }),
        reviewsFor(prisma, bookId, memberId, readerIndex, book.checkpoints.length - 1),
        meetingsFor(prisma, { bookId }),
      ])
      const me = members.find((member) => member.id === memberId)
      if (!me) throw notFound('Club not found.')
      return {
        club: { id: club.id, name: club.name },
        isOwner: club.ownerId === memberId,
        book: {
          ...toBook(book),
          startedAt: book.startedAt.toISOString(),
          isCurrent: current?.id === book.id,
          checkpointCount: book.checkpoints.length,
        },
        checkpoints: book.checkpoints.map(({ id, index, label }) => ({ id, index, label })),
        members,
        me,
        reviews,
        meetings,
      }
    },

    /** The filtered discussion. Opening it marks everything up to now as seen. */
    async getDiscussion(clubId: string, bookId: string, memberId: string): Promise<Discussion> {
      const { readerIndex, progress } = await access(clubId, bookId, memberId)
      const discussion = await discussionFor(bookId, readerIndex, memberId, progress.seenAt)
      await prisma.progress.update({
        where: { memberId_bookId: { memberId, bookId } },
        data: { seenAt: new Date() },
      })
      return discussion
    },

    async updateProgress(
      clubId: string,
      bookId: string,
      memberId: string,
      checkpointIndex: unknown,
    ): Promise<ProgressResult> {
      const { book, progress } = await access(clubId, bookId, memberId)
      const checkpoint = isCheckpointIndex(checkpointIndex, book.checkpoints.length)
        ? book.checkpoints[checkpointIndex]
        : undefined
      if (!checkpoint) throw badRequest('checkpointIndex is not a checkpoint of this book.')
      const updated = await prisma.progress.update({
        where: { memberId_bookId: { memberId: progress.memberId, bookId } },
        data: { checkpointId: checkpoint.id },
        include: { member: { select: { name: true } } },
      })
      const [discussion, reviews] = await Promise.all([
        discussionFor(bookId, checkpoint.index, memberId, progress.seenAt),
        reviewsFor(prisma, bookId, memberId, checkpoint.index, book.checkpoints.length - 1),
      ])
      return {
        me: { id: memberId, name: updated.member.name, checkpointIndex: checkpoint.index },
        discussion,
        reviews,
      }
    },

    /** Set or clear the book's finish-by date (owner). */
    async setTargetDate(clubId: string, bookId: string, memberId: string, targetDate: unknown) {
      await requireOwner(prisma, clubId, memberId)
      const book = await prisma.book.findFirst({ where: { id: bookId, clubId } })
      if (!book) throw notFound('Book not found.')
      if (targetDate !== null) {
        if (typeof targetDate !== 'string') throw badRequest('Pick a finish date.')
        // A day of slack for time zones behind UTC.
        const earliest = utcDay(new Date(book.startedAt.getTime() - 24 * 60 * 60 * 1000))
        const error = validateTargetDate(targetDate, earliest)
        if (error) throw badRequest(error)
      }
      await prisma.book.update({
        where: { id: bookId },
        data: { targetDate: targetDate === null ? null : new Date(`${targetDate}T00:00:00Z`) },
      })
    },

    async createThread(
      clubId: string,
      bookId: string,
      memberId: string,
      input: NewThreadInput,
    ): Promise<VisibleThread> {
      const error = validateThreadInput(input)
      if (error) throw badRequest(error)
      const { progress } = await access(clubId, bookId, memberId)
      const thread = await prisma.thread.create({
        data: {
          bookId,
          authorId: memberId,
          // Stamped from the author's stored progress, never from the request.
          checkpointId: progress.checkpointId,
          title: input.title.trim(),
          body: input.body.trim(),
        },
      })
      const createdAt = thread.createdAt.toISOString()
      return {
        id: thread.id,
        authorId: thread.authorId,
        title: thread.title,
        body: thread.body,
        checkpointIndex: progress.checkpoint.index,
        createdAt,
        reactions: [],
        replies: [],
        hiddenReplyCount: 0,
        lastActivityAt: createdAt,
      }
    },

    async createReply(
      clubId: string,
      bookId: string,
      memberId: string,
      threadId: string,
      input: NewReplyInput,
    ): Promise<Reply> {
      const error = validateReplyInput(input)
      if (error) throw badRequest(error)
      const { progress, readerIndex } = await access(clubId, bookId, memberId)
      const thread = await prisma.thread.findFirst({
        where: { id: threadId, bookId },
        include: { checkpoint: true },
      })
      // A thread beyond the member's checkpoint is reported as missing so its
      // existence is not revealed.
      if (!thread || !isVisibleAt(thread.checkpoint.index, readerIndex)) {
        throw notFound('Thread not found.')
      }
      const post = await prisma.post.create({
        data: {
          threadId: thread.id,
          authorId: memberId,
          checkpointId: progress.checkpointId,
          body: input.body.trim(),
        },
        include: { checkpoint: true },
      })
      return toReply(post, memberId)
    },

    /**
     * Add or remove one emoji reaction (idempotent). Only on threads and
     * replies the member can see; returns that item's new summary.
     */
    async react(
      clubId: string,
      bookId: string,
      memberId: string,
      input: { target: unknown; id: string; emoji: unknown; active: unknown },
    ): Promise<ReactionSummary[]> {
      if (input.target !== 'thread' && input.target !== 'reply') {
        throw badRequest('target must be "thread" or "reply".')
      }
      if (!isReaction(input.emoji)) throw badRequest('That reaction is not available.')
      if (typeof input.active !== 'boolean') throw badRequest('active must be true or false.')
      const { readerIndex } = await access(clubId, bookId, memberId)
      const target = await visibleTarget(bookId, readerIndex, input.target, input.id)
      const where = { memberId, emoji: input.emoji, ...target }
      if (input.active) {
        await prisma.reaction.createMany({ data: [where], skipDuplicates: true })
      } else {
        await prisma.reaction.deleteMany({ where })
      }
      const rows = await prisma.reaction.findMany({
        where: target.threadId ? { threadId: target.threadId } : { postId: target.postId },
        select: { emoji: true, memberId: true },
      })
      return summarizeReactions(rows, memberId)
    },
  }
}

export type BookService = ReturnType<typeof createBookService>
