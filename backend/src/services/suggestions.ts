import type { PrismaClient } from '../generated/prisma/client.js'
import type { NewSuggestionInput, SuggestionItem } from '../../../shared/types.js'
import { LIMITS, validateSuggestionInput } from '../../../shared/validation.js'
import { badRequest, conflict, notFound } from '../errors.js'
import { forbidden, requireMembership } from './access.js'

const suggestionInclude = {
  member: { select: { id: true, name: true } },
  votes: { select: { memberId: true } },
} as const

/**
 * The club's "Up next" list: any member suggests books and votes for as many
 * as they like. Sorted by votes, then oldest first.
 */
export function createSuggestionService(prisma: PrismaClient) {
  async function rows(clubId: string) {
    return prisma.suggestion.findMany({
      where: { clubId },
      orderBy: { createdAt: 'asc' },
      include: suggestionInclude,
    })
  }

  type Row = Awaited<ReturnType<typeof rows>>[number]

  /** Membership check, plus who owns the club and who is still in it. */
  async function clubContext(clubId: string, memberId: string) {
    const club = await requireMembership(prisma, clubId, memberId)
    const memberships = await prisma.membership.findMany({
      where: { clubId },
      select: { memberId: true },
    })
    return { ownerId: club.ownerId, memberIds: new Set(memberships.map((row) => row.memberId)) }
  }

  type Context = Awaited<ReturnType<typeof clubContext>>

  const toItem = (row: Row, memberId: string, { ownerId, memberIds }: Context): SuggestionItem => ({
    id: row.id,
    title: row.title,
    author: row.author,
    coverId: row.coverId,
    pageCount: row.pageCount,
    note: row.note,
    // People who left the club (or Booka) show as "Former member".
    suggestedBy: memberIds.has(row.memberId) ? { id: row.member.id, name: row.member.name } : null,
    voteCount: row.votes.length,
    votedByMe: row.votes.some((vote) => vote.memberId === memberId),
    canDelete: row.memberId === memberId || ownerId === memberId,
    createdAt: row.createdAt.toISOString(),
  })

  async function findInClub(clubId: string, suggestionId: string) {
    const row = await prisma.suggestion.findFirst({
      where: { id: suggestionId, clubId },
      include: suggestionInclude,
    })
    if (!row) throw notFound('Suggestion not found.')
    return row
  }

  return {
    async list(clubId: string, memberId: string): Promise<SuggestionItem[]> {
      const context = await clubContext(clubId, memberId)
      // Stable sort: equal vote counts keep the oldest-first order.
      return (await rows(clubId))
        .map((row) => toItem(row, memberId, context))
        .sort((a, b) => b.voteCount - a.voteCount)
    },

    async create(
      clubId: string,
      memberId: string,
      input: NewSuggestionInput,
    ): Promise<SuggestionItem> {
      const error = validateSuggestionInput(input)
      if (error) throw badRequest(error)
      const context = await clubContext(clubId, memberId)
      const title = input.title.trim()
      const author = input.author.trim()
      const [count, duplicate] = await Promise.all([
        prisma.suggestion.count({ where: { clubId } }),
        prisma.suggestion.findFirst({
          where: {
            clubId,
            title: { equals: title, mode: 'insensitive' },
            author: { equals: author, mode: 'insensitive' },
          },
          select: { id: true },
        }),
      ])
      if (duplicate) throw conflict('Already suggested. Vote for it instead.')
      if (count >= LIMITS.suggestionsPerClub) {
        throw conflict('The list is full. Remove a few first.')
      }
      const row = await prisma.suggestion.create({
        data: {
          clubId,
          memberId,
          title,
          author,
          coverId: input.coverId,
          pageCount: input.pageCount,
          note: input.note.trim(),
        },
        include: suggestionInclude,
      })
      return toItem(row, memberId, context)
    },

    /** Idempotent: voting twice (or un-voting twice) changes nothing. */
    async vote(
      clubId: string,
      memberId: string,
      suggestionId: string,
      voted: unknown,
    ): Promise<SuggestionItem> {
      if (typeof voted !== 'boolean') throw badRequest('voted must be true or false.')
      const context = await clubContext(clubId, memberId)
      await findInClub(clubId, suggestionId)
      if (voted) {
        await prisma.vote.createMany({ data: [{ suggestionId, memberId }], skipDuplicates: true })
      } else {
        await prisma.vote.deleteMany({ where: { suggestionId, memberId } })
      }
      return toItem(await findInClub(clubId, suggestionId), memberId, context)
    },

    /** The suggester or the club owner can remove a suggestion. */
    async remove(clubId: string, memberId: string, suggestionId: string) {
      const context = await clubContext(clubId, memberId)
      const row = await findInClub(clubId, suggestionId)
      if (row.memberId !== memberId && context.ownerId !== memberId) {
        throw forbidden('Only the person who suggested it or the owner can remove it.')
      }
      await prisma.suggestion.delete({ where: { id: row.id } })
    },
  }
}

export type SuggestionService = ReturnType<typeof createSuggestionService>
