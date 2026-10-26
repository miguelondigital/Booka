import { createHash, randomBytes } from 'node:crypto'
import type { EmailTokenPurpose, PrismaClient } from '../generated/prisma/client.js'
import { badRequest } from '../errors.js'

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export const TOKEN_TTL: Record<EmailTokenPurpose, number> = {
  VERIFY_EMAIL: 24 * 60 * 60 * 1000,
  RESET_PASSWORD: 60 * 60 * 1000,
}

const invalidLink = () => badRequest('This link is invalid or has expired. Request a new one.')

/**
 * Single-use links sent by email. The raw token only ever exists in the email;
 * the database stores its SHA-256 hash.
 */
export function createEmailTokens(prisma: PrismaClient) {
  return {
    /** Issue a token, replacing any unused one for the same purpose. */
    async issue(memberId: string, purpose: EmailTokenPurpose, email: string): Promise<string> {
      const token = randomBytes(32).toString('base64url')
      await prisma.$transaction([
        prisma.emailToken.deleteMany({ where: { memberId, purpose, usedAt: null } }),
        prisma.emailToken.create({
          data: {
            id: hashToken(token),
            memberId,
            purpose,
            email,
            expiresAt: new Date(Date.now() + TOKEN_TTL[purpose]),
          },
        }),
      ])
      return token
    },

    /** Mark a token used and return it. Each token works exactly once. */
    async consume(token: string, purpose: EmailTokenPurpose) {
      if (!token || token.length > 200) throw invalidLink()
      const id = hashToken(token)
      // Conditional update: two simultaneous clicks cannot both succeed.
      const claimed = await prisma.emailToken.updateMany({
        where: { id, purpose, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      })
      if (claimed.count !== 1) throw invalidLink()
      return prisma.emailToken.findUniqueOrThrow({
        where: { id },
        include: { member: true },
      })
    },

    /** The address a member is switching to, if a confirmation is outstanding. */
    async pendingEmail(memberId: string, currentEmail: string): Promise<string | null> {
      const token = await prisma.emailToken.findFirst({
        where: {
          memberId,
          purpose: 'VERIFY_EMAIL',
          usedAt: null,
          expiresAt: { gt: new Date() },
          email: { not: currentEmail },
        },
        orderBy: { createdAt: 'desc' },
        select: { email: true },
      })
      return token?.email ?? null
    },
  }
}

export type EmailTokens = ReturnType<typeof createEmailTokens>
