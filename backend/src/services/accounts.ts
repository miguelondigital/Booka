import type { PrismaClient } from '../generated/prisma/client.js'
import type {
  Account,
  AccountProfile,
  HistoryEntry,
  LoginInput,
  SignupInput,
} from '../../../shared/types.js'
import {
  LIMITS,
  normalizeEmail,
  validateEmail,
  validateLoginInput,
  validateName,
  validateNewPassword,
  validateSignupInput,
} from '../../../shared/validation.js'
import { hashPassword, rejectWithDummyCheck, verifyPassword } from '../auth/password.js'
import { toAccount } from '../auth/sessions.js'
import type { EmailTokens } from '../auth/tokens.js'
import { sendSafely, type Mailer } from '../email/mailer.js'
import {
  emailChangedMail,
  passwordChangedMail,
  resetPasswordMail,
  verifyEmailMail,
} from '../email/templates.js'
import { HttpError, badRequest, conflict } from '../errors.js'
import { logger } from '../logger.js'
import { currentBookOrder } from './access.js'

const invalidCredentials = () => new HttpError(401, 'Email or password is incorrect.')
const emailTaken = () => conflict('An account with that email already exists.')
const isUniqueViolation = (error: unknown) => (error as { code?: string }).code === 'P2002'

const ACCOUNT_FIELDS = { id: true, name: true, email: true, emailVerifiedAt: true } as const

export interface AccountDeps {
  tokens: EmailTokens
  mailer: Mailer
  /** Public site origin for links in emails. */
  appUrl: string
}

export function createAccountService(
  prisma: PrismaClient,
  { tokens, mailer, appUrl }: AccountDeps,
) {
  const link = (path: string, token: string) =>
    `${appUrl}${path}?token=${encodeURIComponent(token)}`

  /** Re-check the password for sensitive changes (email, password, deletion). */
  async function confirmPassword(memberId: string, password: string) {
    const member = await prisma.member.findUniqueOrThrow({
      where: { id: memberId },
      select: { passwordHash: true },
    })
    const ok =
      password.length <= LIMITS.passwordMax &&
      member.passwordHash !== null &&
      (await verifyPassword(password, member.passwordHash))
    if (!ok) throw new HttpError(403, 'That password is not correct.')
  }

  async function sendVerification(memberId: string, name: string, email: string) {
    const token = await tokens.issue(memberId, 'VERIFY_EMAIL', email)
    return sendSafely(mailer, verifyEmailMail(email, name, link('/verify-email', token)))
  }

  return {
    /** New accounts start with no clubs and an unverified email. */
    async signup(input: SignupInput): Promise<Account> {
      const error = validateSignupInput(input)
      if (error) throw badRequest(error)
      const email = normalizeEmail(input.email)
      if (await prisma.member.findUnique({ where: { email }, select: { id: true } })) {
        throw conflict('An account with that email already exists. Try signing in.')
      }
      let member
      try {
        member = await prisma.member.create({
          data: {
            name: input.name.trim(),
            email,
            passwordHash: await hashPassword(input.password),
          },
          select: ACCOUNT_FIELDS,
        })
      } catch (cause) {
        // Lost a race with a concurrent signup for the same email.
        if (isUniqueViolation(cause)) {
          throw conflict('An account with that email already exists. Try signing in.')
        }
        throw cause
      }
      // A delivery failure must not block signup; the member can resend.
      await sendVerification(member.id, member.name, member.email)
      return toAccount(member)
    },

    async login(input: LoginInput): Promise<Account> {
      if (validateLoginInput(input)) throw invalidCredentials()
      const member = await prisma.member.findUnique({
        where: { email: normalizeEmail(input.email) },
        select: { ...ACCOUNT_FIELDS, passwordHash: true },
      })
      if (!member?.passwordHash) {
        await rejectWithDummyCheck(input.password)
        throw invalidCredentials()
      }
      if (!(await verifyPassword(input.password, member.passwordHash))) throw invalidCredentials()
      return toAccount(member)
    },

    /**
     * Sign in (or sign up) with a Google account whose email Google verified.
     * An existing account with that email is used. If that account never
     * confirmed its email, whoever created it may not own the address, so its
     * password, sessions and pending email links are dropped; the owner can set
     * a password again with "Forgot your password?".
     */
    async signInWithGoogle(profile: { email: string; name: string }): Promise<Account> {
      const email = normalizeEmail(profile.email)
      if (validateEmail(email)) throw badRequest('Google did not share a usable email address.')
      const existing = await prisma.member.findUnique({ where: { email }, select: ACCOUNT_FIELDS })
      if (existing?.emailVerifiedAt) return toAccount(existing)
      if (existing) {
        const [, , updated] = await prisma.$transaction([
          prisma.session.deleteMany({ where: { memberId: existing.id } }),
          prisma.emailToken.deleteMany({ where: { memberId: existing.id, usedAt: null } }),
          prisma.member.update({
            where: { id: existing.id },
            data: { emailVerifiedAt: new Date(), passwordHash: null },
            select: ACCOUNT_FIELDS,
          }),
        ])
        logger.info('google sign-in claimed unverified account', { memberId: existing.id })
        return toAccount(updated)
      }
      const name =
        profile.name.trim().slice(0, LIMITS.nameMax).trim() ||
        email.split('@')[0]!.slice(0, LIMITS.nameMax)
      try {
        return toAccount(
          await prisma.member.create({
            data: { name, email, emailVerifiedAt: new Date() },
            select: ACCOUNT_FIELDS,
          }),
        )
      } catch (cause) {
        // Lost a race with a concurrent sign-in for the same email.
        if (!isUniqueViolation(cause)) throw cause
        return toAccount(
          await prisma.member.findUniqueOrThrow({ where: { email }, select: ACCOUNT_FIELDS }),
        )
      }
    },

    /** Send (again) the confirmation link for the account's current email. */
    async resendVerification(memberId: string) {
      const member = await prisma.member.findUniqueOrThrow({
        where: { id: memberId },
        select: ACCOUNT_FIELDS,
      })
      if (member.emailVerifiedAt) return
      if (!(await sendVerification(member.id, member.name, member.email))) {
        throw new HttpError(502, 'We could not send the email right now. Try again in a minute.')
      }
    },

    /**
     * Click on a confirmation link. Confirms the current address, or — when
     * the link was sent to a new address — switches the account to it.
     */
    async verifyEmail(token: string): Promise<Account> {
      const { member, email } = await tokens.consume(token, 'VERIFY_EMAIL')
      if (member.deletedAt)
        throw badRequest('This link is invalid or has expired. Request a new one.')
      if (email === member.email) {
        return toAccount(
          await prisma.member.update({
            where: { id: member.id },
            data: { emailVerifiedAt: member.emailVerifiedAt ?? new Date() },
            select: ACCOUNT_FIELDS,
          }),
        )
      }
      let updated
      try {
        updated = await prisma.member.update({
          where: { id: member.id },
          data: { email, emailVerifiedAt: new Date() },
          select: ACCOUNT_FIELDS,
        })
      } catch (cause) {
        if (isUniqueViolation(cause)) throw emailTaken()
        throw cause
      }
      // Tell the old address, in case the change wasn't the owner's doing.
      await sendSafely(mailer, emailChangedMail(member.email, member.name, email))
      logger.info('email changed', { memberId: member.id })
      return toAccount(updated)
    },

    /**
     * Start a password reset. Always succeeds from the caller's point of view
     * so it cannot be used to discover which emails have accounts; the email
     * is sent in the background so timing does not reveal it either.
     */
    async requestPasswordReset(rawEmail: string) {
      const email = normalizeEmail(rawEmail)
      if (validateEmail(email)) return
      const member = await prisma.member.findUnique({
        where: { email },
        select: { id: true, name: true, deletedAt: true },
      })
      if (!member || member.deletedAt) return
      void (async () => {
        const token = await tokens.issue(member.id, 'RESET_PASSWORD', email)
        await sendSafely(
          mailer,
          resetPasswordMail(email, member.name, link('/reset-password', token)),
        )
      })().catch((error) => logger.error('password reset email failed', { error }))
    },

    /** Finish a password reset. Ends every existing session. */
    async resetPassword(token: string, password: string): Promise<Account> {
      const error = validateNewPassword(password)
      if (error) throw badRequest(error)
      const { member, email } = await tokens.consume(token, 'RESET_PASSWORD')
      if (member.deletedAt || member.email !== email) {
        throw badRequest('This link is invalid or has expired. Request a new one.')
      }
      const [, updated] = await prisma.$transaction([
        prisma.session.deleteMany({ where: { memberId: member.id } }),
        prisma.member.update({
          where: { id: member.id },
          // Opening the emailed link also proves the member controls the address.
          data: {
            passwordHash: await hashPassword(password),
            emailVerifiedAt: member.emailVerifiedAt ?? new Date(),
          },
          select: ACCOUNT_FIELDS,
        }),
        prisma.emailToken.deleteMany({ where: { memberId: member.id, usedAt: null } }),
      ])
      await sendSafely(mailer, passwordChangedMail(member.email, member.name, appUrl))
      logger.info('password reset', { memberId: member.id })
      return toAccount(updated)
    },

    /** Change password while signed in. The caller ends the other sessions. */
    async changePassword(memberId: string, currentPassword: string, newPassword: string) {
      const error = validateNewPassword(newPassword)
      if (error) throw badRequest(error)
      await confirmPassword(memberId, currentPassword)
      const member = await prisma.member.update({
        where: { id: memberId },
        data: { passwordHash: await hashPassword(newPassword) },
        select: { name: true, email: true },
      })
      await sendSafely(mailer, passwordChangedMail(member.email, member.name, appUrl))
      logger.info('password changed', { memberId })
    },

    /** Account, reading history across all clubs, and clubs you own. */
    async profile(memberId: string): Promise<AccountProfile> {
      const [account, progress, memberships, owned] = await Promise.all([
        prisma.member.findUniqueOrThrow({ where: { id: memberId }, select: ACCOUNT_FIELDS }),
        prisma.progress.findMany({
          where: { memberId },
          include: {
            checkpoint: { select: { index: true, label: true } },
            book: {
              include: {
                club: { select: { id: true, name: true } },
                _count: { select: { checkpoints: true } },
                reviews: { where: { memberId }, select: { rating: true } },
              },
            },
          },
        }),
        prisma.membership.findMany({ where: { memberId }, select: { clubId: true } }),
        prisma.club.findMany({
          where: { ownerId: memberId },
          orderBy: { createdAt: 'asc' },
          include: { _count: { select: { memberships: true } } },
        }),
      ])

      const clubIds = [...new Set(progress.map((row) => row.book.clubId))]
      const currentBooks = await Promise.all(
        clubIds.map((clubId) =>
          prisma.book.findFirst({
            where: { clubId },
            orderBy: currentBookOrder,
            select: { id: true },
          }),
        ),
      )
      const currentIds = new Set(currentBooks.flatMap((book) => (book ? [book.id] : [])))
      const memberOf = new Set(memberships.map((membership) => membership.clubId))

      const history: HistoryEntry[] = progress
        .map(({ book, checkpoint }) => ({
          clubId: book.club.id,
          clubName: book.club.name,
          isMember: memberOf.has(book.club.id),
          bookId: book.id,
          title: book.title,
          author: book.author,
          isCurrent: currentIds.has(book.id),
          startedAt: book.startedAt.toISOString(),
          checkpointIndex: checkpoint.index,
          checkpointLabel: checkpoint.label,
          checkpointCount: book._count.checkpoints,
          myRating: book.reviews[0]?.rating ?? null,
        }))
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))

      return {
        account: toAccount(account),
        pendingEmail: await tokens.pendingEmail(memberId, account.email),
        history,
        ownedClubs: owned.map((club) => ({
          id: club.id,
          name: club.name,
          otherMemberCount: club._count.memberships - 1,
        })),
      }
    },

    async updateName(memberId: string, name: string): Promise<Account> {
      const error = validateName(name)
      if (error) throw badRequest(error)
      return toAccount(
        await prisma.member.update({
          where: { id: memberId },
          data: { name: name.trim() },
          select: ACCOUNT_FIELDS,
        }),
      )
    },

    /**
     * Change the sign-in email. Requires the current password, and the email
     * only switches once the link sent to the new address is clicked.
     */
    async requestEmailChange(memberId: string, rawEmail: string, password: string) {
      const error = validateEmail(rawEmail)
      if (error) throw badRequest(error)
      const email = normalizeEmail(rawEmail)
      await confirmPassword(memberId, password)
      const member = await prisma.member.findUniqueOrThrow({
        where: { id: memberId },
        select: ACCOUNT_FIELDS,
      })
      if (email === member.email) throw badRequest('That is already your email address.')
      if (await prisma.member.findUnique({ where: { email }, select: { id: true } })) {
        throw emailTaken()
      }
      if (!(await sendVerification(memberId, member.name, email))) {
        throw new HttpError(502, 'We could not send the email right now. Try again in a minute.')
      }
      return { pendingEmail: email }
    },

    /**
     * Delete an account. Owners must first hand over clubs that have other
     * members; clubs where they are the only member are deleted. The member is
     * anonymised rather than removed, so their posts stay as "Former member".
     */
    async deleteAccount(memberId: string, password: string) {
      await confirmPassword(memberId, password)
      const owned = await prisma.club.findMany({
        where: { ownerId: memberId },
        include: { _count: { select: { memberships: true } } },
      })
      const shared = owned.filter((club) => club._count.memberships > 1)
      if (shared.length > 0) {
        throw conflict(
          `Choose a new owner for ${shared.map((club) => club.name).join(', ')} before deleting your account.`,
        )
      }
      await prisma.$transaction([
        prisma.club.deleteMany({ where: { id: { in: owned.map((club) => club.id) } } }),
        prisma.session.deleteMany({ where: { memberId } }),
        prisma.membership.deleteMany({ where: { memberId } }),
        prisma.clubBlock.deleteMany({ where: { memberId } }),
        prisma.progress.deleteMany({ where: { memberId } }),
        prisma.vote.deleteMany({ where: { memberId } }),
        prisma.emailToken.deleteMany({ where: { memberId } }),
        prisma.member.update({
          where: { id: memberId },
          data: {
            name: 'Former member',
            email: `deleted-${memberId}@members.invalid`,
            passwordHash: null,
            emailVerifiedAt: null,
            deletedAt: new Date(),
          },
        }),
      ])
    },
  }
}

export type AccountService = ReturnType<typeof createAccountService>
