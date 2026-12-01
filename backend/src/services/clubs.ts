import type { PrismaClient } from '../generated/prisma/client.js'
import { isGenre } from '../../../shared/genres.js'
import type {
  BookSummary,
  ClubCard,
  ClubDetail,
  ClubListingInput,
  ExploreClub,
  InvitePreview,
  NewBookInput,
  NewClubInput,
} from '../../../shared/types.js'
import {
  normalizeInviteCode,
  utcDay,
  validateBookInput,
  validateClubName,
  validateGenre,
  validateListing,
  validateTargetDate,
} from '../../../shared/validation.js'
import { HttpError, badRequest, conflict, notFound } from '../errors.js'
import {
  currentBookOrder,
  requireMembership,
  requireOwner,
  withUniqueInviteCode,
} from './access.js'
import { toBook, type BookService } from './books.js'
import { nextMeeting } from './meetings.js'

/** Validates a new book, including the optional finish-by date (from today). */
function validateNewBook(input: NewBookInput): string | null {
  const error = validateBookInput(input)
  if (error || !input.targetDate) return error
  // A day of slack for time zones behind UTC.
  return validateTargetDate(input.targetDate, utcDay(new Date(Date.now() - 24 * 60 * 60 * 1000)))
}

const bookData = (input: NewBookInput) => ({
  title: input.title.trim(),
  author: input.author.trim(),
  targetDate: input.targetDate ? new Date(`${input.targetDate}T00:00:00Z`) : null,
  coverId: input.coverId ?? null,
  pageCount: input.pageCount ?? null,
  checkpoints: {
    create: input.checkpoints.map((label, index) => ({ index, label: label.trim() })),
  },
})

const invalidInvite = () => notFound('That invite link is not valid. It may have been reset.')

/** Explore shows at most this many clubs, newest first. */
export const EXPLORE_LIMIT = 50

/** Clubs, membership, invites and owner tools for a signed-in member. */
export function createClubService(prisma: PrismaClient, books: BookService) {
  async function card(clubId: string, memberId: string): Promise<ClubCard> {
    const club = await prisma.club.findUniqueOrThrow({
      where: { id: clubId },
      include: {
        _count: { select: { memberships: true } },
        books: {
          orderBy: currentBookOrder,
          take: 1,
          include: { checkpoints: { orderBy: { index: 'asc' }, select: { label: true } } },
        },
      },
    })
    const current = club.books[0]
    const [members, newPostCount, upcoming] = current
      ? await Promise.all([
          books.membersIn(club.id, current.id),
          books.newCountFor(current.id, memberId),
          nextMeeting(prisma, current.id),
        ])
      : [[], 0, null]
    return {
      id: club.id,
      name: club.name,
      isOwner: club.ownerId === memberId,
      memberCount: club._count.memberships,
      currentBook: current
        ? {
            ...toBook(current),
            startedAt: current.startedAt.toISOString(),
            checkpointCount: current.checkpoints.length,
            checkpointLabels: current.checkpoints.map((checkpoint) => checkpoint.label),
          }
        : null,
      myCheckpointIndex: members.find((member) => member.id === memberId)?.checkpointIndex ?? null,
      members,
      newPostCount,
      nextMeeting: upcoming,
    }
  }

  /**
   * Add the member to a club (from an invite link or Explore). Blocked members
   * can't join; joining a club you're already in is a no-op.
   */
  async function addMember(club: { id: string; blocks: unknown[] }, memberId: string) {
    if (club.blocks.length > 0) throw new HttpError(403, 'You can no longer join this club.')
    // Idempotent and safe against double-submits.
    await prisma.membership.createMany({
      data: [{ memberId, clubId: club.id }],
      skipDuplicates: true,
    })
    return { clubId: club.id }
  }

  return {
    /** Homepage: every club the member belongs to, oldest membership first. */
    async listCards(memberId: string): Promise<ClubCard[]> {
      const memberships = await prisma.membership.findMany({
        where: { memberId },
        orderBy: { joinedAt: 'asc' },
        select: { clubId: true },
      })
      return Promise.all(memberships.map(({ clubId }) => card(clubId, memberId)))
    },

    /** Anyone signed in can create a club; they become its owner. */
    async createClub(memberId: string, input: NewClubInput): Promise<ClubCard> {
      const error =
        validateClubName(input.name) ?? validateGenre(input.genre) ?? validateNewBook(input.book)
      if (error) throw badRequest(error)
      const club = await withUniqueInviteCode((inviteCode) =>
        prisma.club.create({
          data: {
            name: input.name.trim(),
            genre: input.genre ?? null,
            ownerId: memberId,
            inviteCode,
            memberships: { create: { memberId } },
            books: { create: bookData(input.book) },
          },
        }),
      )
      return card(club.id, memberId)
    },

    async getDetail(clubId: string, memberId: string): Promise<ClubDetail> {
      const club = await requireMembership(prisma, clubId, memberId)
      const isOwner = club.ownerId === memberId
      const [bookRows, memberships, blocks] = await Promise.all([
        prisma.book.findMany({
          where: { clubId },
          orderBy: currentBookOrder,
          include: { _count: { select: { checkpoints: true } } },
        }),
        prisma.membership.findMany({
          where: { clubId },
          orderBy: { joinedAt: 'asc' },
          include: { member: { select: { id: true, name: true } } },
        }),
        isOwner
          ? prisma.clubBlock.findMany({
              where: { clubId },
              orderBy: { createdAt: 'asc' },
              include: { member: { select: { id: true, name: true } } },
            })
          : Promise.resolve([]),
      ])
      return {
        club: { id: club.id, name: club.name },
        isOwner,
        ownerId: club.ownerId,
        inviteCode: club.inviteCode,
        listed: club.listed,
        genre: isGenre(club.genre) ? club.genre : null,
        books: bookRows.map((book, position) => ({
          ...toBook(book),
          startedAt: book.startedAt.toISOString(),
          isCurrent: position === 0,
          checkpointCount: book._count.checkpoints,
        })),
        members: memberships.map(({ member, joinedAt }) => ({
          id: member.id,
          name: member.name,
          isOwner: member.id === club.ownerId,
          joinedAt: joinedAt.toISOString(),
        })),
        blocked: blocks.map(({ member }) => ({ id: member.id, name: member.name })),
      }
    },

    async rename(clubId: string, memberId: string, name: string) {
      const error = validateClubName(name)
      if (error) throw badRequest(error)
      await requireOwner(prisma, clubId, memberId)
      await prisma.club.update({ where: { id: clubId }, data: { name: name.trim() } })
    },

    /** Owner: show or hide the club on Explore, and set its genre. */
    async setListing(clubId: string, memberId: string, input: ClubListingInput) {
      const error = validateListing(input)
      if (error) throw badRequest(error)
      await requireOwner(prisma, clubId, memberId)
      await prisma.club.update({
        where: { id: clubId },
        data: { listed: input.listed, genre: input.genre },
      })
    },

    /** Listed clubs, newest first, optionally of one genre. Hides clubs you're blocked from. */
    async explore(memberId: string, genre: string): Promise<ExploreClub[]> {
      if (genre && !isGenre(genre)) throw badRequest('Pick a genre from the list.')
      const clubs = await prisma.club.findMany({
        where: {
          listed: true,
          ...(genre ? { genre } : {}),
          blocks: { none: { memberId } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: EXPLORE_LIMIT,
        include: {
          _count: { select: { memberships: true } },
          books: { orderBy: currentBookOrder, take: 1, select: { title: true, coverId: true } },
          memberships: { where: { memberId }, select: { memberId: true } },
        },
      })
      return clubs.flatMap((club) =>
        isGenre(club.genre)
          ? [
              {
                id: club.id,
                name: club.name,
                genre: club.genre,
                memberCount: club._count.memberships,
                currentBook: club.books[0] ?? null,
                isMember: club.memberships.length > 0,
              },
            ]
          : [],
      )
    },

    /** Join a club from Explore, without an invite link. Only listed clubs. */
    async joinListed(clubId: string, memberId: string): Promise<{ clubId: string }> {
      const club = await prisma.club.findFirst({
        where: { id: clubId, listed: true },
        include: { blocks: { where: { memberId }, select: { memberId: true } } },
      })
      if (!club) throw notFound("That club isn't listed on Explore.")
      return addMember(club, memberId)
    },

    /** Deletes the club with all its books and discussion. */
    async deleteClub(clubId: string, memberId: string) {
      await requireOwner(prisma, clubId, memberId)
      await prisma.club.delete({ where: { id: clubId } })
    },

    /** New invite code; links with the old one stop working. */
    async resetInvite(clubId: string, memberId: string): Promise<string> {
      await requireOwner(prisma, clubId, memberId)
      const club = await withUniqueInviteCode((inviteCode) =>
        prisma.club.update({ where: { id: clubId }, data: { inviteCode } }),
      )
      return club.inviteCode
    },

    /**
     * The owner starts the club's next book; earlier books stay browsable.
     * Starting it from a suggestion removes that suggestion (and its votes).
     */
    async startBook(clubId: string, memberId: string, input: NewBookInput): Promise<BookSummary> {
      const error = validateNewBook(input)
      if (error) throw badRequest(error)
      await requireOwner(prisma, clubId, memberId)
      const latest = await prisma.book.findFirst({
        where: { clubId },
        orderBy: currentBookOrder,
        select: { startedAt: true },
      })
      // Strictly after the previous book, so "current" is unambiguous.
      const startedAt = new Date(Math.max(Date.now(), (latest?.startedAt.getTime() ?? 0) + 1))
      const book = await prisma.$transaction(async (tx) => {
        // Scoped to this club: another club's suggestion id is ignored.
        if (input.suggestionId) {
          await tx.suggestion.deleteMany({ where: { id: input.suggestionId, clubId } })
        }
        return tx.book.create({
          data: { clubId, startedAt, ...bookData(input) },
          include: { _count: { select: { checkpoints: true } } },
        })
      })
      return {
        ...toBook(book),
        startedAt: book.startedAt.toISOString(),
        isCurrent: true,
        checkpointCount: book._count.checkpoints,
      }
    },

    /**
     * Leave a club. Progress is kept so rejoining restores it, and posts stay.
     * The owner must hand over ownership first, unless they are the only
     * member, in which case leaving deletes the club.
     */
    async leave(clubId: string, memberId: string): Promise<{ clubDeleted: boolean }> {
      const club = await requireMembership(prisma, clubId, memberId)
      if (club.ownerId === memberId) {
        const others = await prisma.membership.count({
          where: { clubId, memberId: { not: memberId } },
        })
        if (others > 0) {
          throw conflict('Hand ownership to another member before leaving the club.')
        }
        await prisma.club.delete({ where: { id: clubId } })
        return { clubDeleted: true }
      }
      await prisma.$transaction([
        prisma.membership.delete({ where: { memberId_clubId: { memberId, clubId } } }),
        // Only current members vote on what the club reads next.
        prisma.vote.deleteMany({ where: { memberId, suggestion: { clubId } } }),
      ])
      return { clubDeleted: false }
    },

    async transferOwnership(clubId: string, memberId: string, newOwnerId: string) {
      await requireOwner(prisma, clubId, memberId)
      if (newOwnerId === memberId) throw badRequest('You already own this club.')
      const target = await prisma.membership.findUnique({
        where: { memberId_clubId: { memberId: newOwnerId, clubId } },
      })
      if (!target) throw notFound('That person is not a member of this club.')
      await prisma.club.update({ where: { id: clubId }, data: { ownerId: newOwnerId } })
    },

    /** Remove a member and block them from rejoining through the invite link. */
    async removeMember(clubId: string, memberId: string, targetId: string) {
      const club = await requireOwner(prisma, clubId, memberId)
      if (targetId === club.ownerId) throw badRequest('The owner cannot be removed.')
      await prisma.$transaction(async (tx) => {
        const removed = await tx.membership.deleteMany({ where: { clubId, memberId: targetId } })
        if (removed.count === 0) throw notFound('That person is not a member of this club.')
        await tx.vote.deleteMany({ where: { memberId: targetId, suggestion: { clubId } } })
        await tx.clubBlock.upsert({
          where: { clubId_memberId: { clubId, memberId: targetId } },
          create: { clubId, memberId: targetId },
          update: {},
        })
      })
    },

    /** Lift a block so the person can rejoin with the invite link. */
    async unblock(clubId: string, memberId: string, targetId: string) {
      await requireOwner(prisma, clubId, memberId)
      await prisma.clubBlock.deleteMany({ where: { clubId, memberId: targetId } })
    },

    async previewInvite(rawCode: string, memberId: string): Promise<InvitePreview> {
      const club = await prisma.club.findUnique({
        where: { inviteCode: normalizeInviteCode(rawCode) },
        include: {
          _count: { select: { memberships: true } },
          books: { orderBy: currentBookOrder, take: 1 },
          memberships: { where: { memberId }, select: { memberId: true } },
          blocks: { where: { memberId }, select: { memberId: true } },
        },
      })
      if (!club) throw invalidInvite()
      const current = club.books[0]
      return {
        club: { id: club.id, name: club.name },
        currentBook: current ? toBook(current) : null,
        memberCount: club._count.memberships,
        alreadyMember: club.memberships.length > 0,
        blocked: club.blocks.length > 0,
      }
    },

    /** Join through an invite code. Joining a club you're already in is a no-op. */
    async joinWithInvite(rawCode: string, memberId: string): Promise<{ clubId: string }> {
      const club = await prisma.club.findUnique({
        where: { inviteCode: normalizeInviteCode(rawCode) },
        include: { blocks: { where: { memberId }, select: { memberId: true } } },
      })
      if (!club) throw invalidInvite()
      return addMember(club, memberId)
    },
  }
}

export type ClubService = ReturnType<typeof createClubService>
