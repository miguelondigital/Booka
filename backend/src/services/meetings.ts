import type { PrismaClient, Prisma } from '../generated/prisma/client.js'
import type { MeetingItem, NewMeetingInput } from '../../../shared/types.js'
import { validateMeetingInput } from '../../../shared/validation.js'
import { buildIcs } from '../calendar.js'
import { badRequest, notFound } from '../errors.js'
import { requireOwner } from './access.js'
import type { BookService } from './books.js'

const meetingInclude = { checkpoint: { select: { label: true } } } as const

type MeetingRow = Prisma.MeetingGetPayload<{ include: typeof meetingInclude }>

const toItem = (meeting: MeetingRow): MeetingItem => ({
  id: meeting.id,
  startsAt: meeting.startsAt.toISOString(),
  durationMinutes: meeting.durationMinutes,
  location: meeting.location,
  checkpointLabel: meeting.checkpoint?.label ?? null,
})

/** Meetings matching `where`, soonest first. */
export async function meetingsFor(
  prisma: PrismaClient,
  where: Prisma.MeetingWhereInput,
  take?: number,
): Promise<MeetingItem[]> {
  const rows = await prisma.meeting.findMany({
    where,
    orderBy: { startsAt: 'asc' },
    include: meetingInclude,
    ...(take ? { take } : {}),
  })
  return rows.map(toItem)
}

/** The next meeting about a book that hasn't ended yet. */
export async function nextMeeting(prisma: PrismaClient, bookId: string) {
  // Meetings last at most two hours: one that started recently is still "next".
  const since = new Date(Date.now() - 2 * 60 * 60 * 1000)
  const [meeting] = await meetingsFor(prisma, { bookId, startsAt: { gte: since } }, 1)
  return meeting ?? null
}

/** Club meetings about a book: the owner schedules them, members add them to calendars. */
export function createMeetingService(prisma: PrismaClient, books: BookService, appUrl: string) {
  async function findMeeting(bookId: string, meetingId: string) {
    const meeting = await prisma.meeting.findFirst({
      where: { id: meetingId, bookId },
      include: meetingInclude,
    })
    if (!meeting) throw notFound('Meeting not found.')
    return meeting
  }

  return {
    async create(
      clubId: string,
      bookId: string,
      memberId: string,
      input: NewMeetingInput,
    ): Promise<MeetingItem> {
      await requireOwner(prisma, clubId, memberId)
      const { book } = await books.access(clubId, bookId, memberId)
      const error = validateMeetingInput(input, book.checkpoints.length)
      if (error) throw badRequest(error)
      const checkpoint =
        input.checkpointIndex === null ? undefined : book.checkpoints[input.checkpointIndex]
      const meeting = await prisma.meeting.create({
        data: {
          bookId,
          startsAt: new Date(input.startsAt),
          durationMinutes: input.durationMinutes,
          location: input.location.trim(),
          checkpointId: checkpoint?.id ?? null,
        },
        include: meetingInclude,
      })
      return toItem(meeting)
    },

    async remove(clubId: string, bookId: string, memberId: string, meetingId: string) {
      await requireOwner(prisma, clubId, memberId)
      await books.access(clubId, bookId, memberId)
      const meeting = await findMeeting(bookId, meetingId)
      await prisma.meeting.delete({ where: { id: meeting.id } })
    },

    /** An .ics file for one meeting (members only). */
    async calendar(clubId: string, bookId: string, memberId: string, meetingId: string) {
      const { club, book } = await books.access(clubId, bookId, memberId)
      const meeting = await findMeeting(bookId, meetingId)
      const link = `${appUrl}/clubs/${club.id}`
      return buildIcs({
        uid: `${meeting.id}@booka`,
        start: meeting.startsAt,
        durationMinutes: meeting.durationMinutes,
        summary: `${club.name}: ${book.title}`,
        location: meeting.location,
        description: meeting.checkpoint
          ? `Discussing up to ${meeting.checkpoint.label}.\n${link}`
          : link,
      })
    },
  }
}

export type MeetingService = ReturnType<typeof createMeetingService>
