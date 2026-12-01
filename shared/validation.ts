import { isGenre } from './genres.js'
import type {
  ClubListingInput,
  LoginInput,
  NewBookInput,
  NewMeetingInput,
  NewReplyInput,
  NewSuggestionInput,
  NewThreadInput,
  ReviewInput,
  SignupInput,
} from './types.js'

export const LIMITS = {
  titleMax: 120,
  bodyMax: 4000,
  nameMax: 40,
  emailMax: 254,
  passwordMin: 8,
  passwordMax: 200,
  clubNameMax: 60,
  bookTitleMax: 120,
  authorMax: 80,
  checkpointLabelMax: 60,
  checkpointsMin: 2,
  checkpointsMax: 40,
  chaptersMax: 300,
  pageCountMax: 10000,
  reviewMax: 1000,
  suggestionNoteMax: 280,
  suggestionsPerClub: 30,
  locationMax: 200,
  searchMin: 2,
  searchMax: 100,
} as const

/** Meeting lengths the owner can pick, in minutes. */
export const MEETING_DURATIONS = [30, 60, 90, 120] as const

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Returns an error message, or null when the input is valid. */
export function validateName(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Tell the club what to call you.'
  if (trimmed.length > LIMITS.nameMax) return `Names can be at most ${LIMITS.nameMax} characters.`
  return null
}

/** Returns an error message, or null when the input is valid. */
export function validateEmail(email: string): string | null {
  const normalized = normalizeEmail(email)
  if (!EMAIL_PATTERN.test(normalized) || normalized.length > LIMITS.emailMax)
    return 'Enter a valid email address.'
  return null
}

/** Returns an error message, or null when the new password is acceptable. */
export function validateNewPassword(password: string): string | null {
  if (password.length < LIMITS.passwordMin)
    return `Passwords need at least ${LIMITS.passwordMin} characters.`
  if (password.length > LIMITS.passwordMax)
    return `Passwords can be at most ${LIMITS.passwordMax} characters.`
  return null
}

/** Returns an error message, or null when the input is valid. */
export function validateSignupInput(input: SignupInput): string | null {
  return (
    validateName(input.name) ?? validateEmail(input.email) ?? validateNewPassword(input.password)
  )
}

/** Returns an error message, or null when the input is valid. */
export function validateLoginInput(input: LoginInput): string | null {
  if (!normalizeEmail(input.email)) return 'Enter your email address.'
  if (!input.password) return 'Enter your password.'
  if (input.password.length > LIMITS.passwordMax) return 'Email or password is incorrect.'
  return null
}

/** Returns an error message, or null when the input is valid. */
export function validateThreadInput(input: NewThreadInput): string | null {
  const title = input.title.trim()
  const body = input.body.trim()
  if (!title) return 'Give your thread a title.'
  if (title.length > LIMITS.titleMax) return `Titles can be at most ${LIMITS.titleMax} characters.`
  if (!body) return 'Write something to start the discussion.'
  if (body.length > LIMITS.bodyMax) return `Posts can be at most ${LIMITS.bodyMax} characters.`
  return null
}

/** Returns an error message, or null when the input is valid. */
export function validateReplyInput(input: NewReplyInput): string | null {
  const body = input.body.trim()
  if (!body) return 'Write a reply first.'
  if (body.length > LIMITS.bodyMax) return `Replies can be at most ${LIMITS.bodyMax} characters.`
  return null
}

export function isCheckpointIndex(value: unknown, checkpointCount: number): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < checkpointCount
}

/** Returns an error message, or null when the input is valid. */
export function validateClubName(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Give your club a name.'
  if (trimmed.length > LIMITS.clubNameMax)
    return `Club names can be at most ${LIMITS.clubNameMax} characters.`
  return null
}

/** A club's genre: one from the list, or none. */
export function validateGenre(genre: string | null | undefined): string | null {
  return genre === null || genre === undefined || isGenre(genre)
    ? null
    : 'Pick a genre from the list.'
}

/** Listing on Explore needs a genre. */
export function validateListing(input: ClubListingInput): string | null {
  return (
    validateGenre(input.genre) ??
    (input.listed && !input.genre ? 'Pick a genre to list your club on Explore.' : null)
  )
}

/** Returns an error message, or null when the title and author are valid. */
export function validateTitleAuthor(input: { title: string; author: string }): string | null {
  const title = input.title.trim()
  const author = input.author.trim()
  if (!title) return 'Enter the book title.'
  if (title.length > LIMITS.bookTitleMax)
    return `Titles can be at most ${LIMITS.bookTitleMax} characters.`
  if (!author) return 'Enter the author.'
  if (author.length > LIMITS.authorMax)
    return `Author names can be at most ${LIMITS.authorMax} characters.`
  return null
}

const isPositiveInt = (value: unknown, max = Number.MAX_SAFE_INTEGER) =>
  Number.isInteger(value) && (value as number) > 0 && (value as number) <= max

/** Optional Open Library cover id and page count. */
export function validateBookExtras(input: {
  coverId?: number | null
  pageCount?: number | null
}): string | null {
  if (input.coverId != null && !isPositiveInt(input.coverId)) return 'That cover is not valid.'
  if (input.pageCount != null && !isPositiveInt(input.pageCount, LIMITS.pageCountMax))
    return `Page counts must be a whole number from 1 to ${LIMITS.pageCountMax}.`
  return null
}

/** Returns an error message, or null when the input is valid. */
export function validateBookInput(input: NewBookInput): string | null {
  const basics = validateTitleAuthor(input) ?? validateBookExtras(input)
  if (basics) return basics
  const labels = input.checkpoints.map((label) => label.trim())
  if (labels.length < LIMITS.checkpointsMin)
    return `A book needs at least ${LIMITS.checkpointsMin} checkpoints.`
  if (labels.length > LIMITS.checkpointsMax)
    return `A book can have at most ${LIMITS.checkpointsMax} checkpoints.`
  if (labels.some((label) => !label)) return 'Every checkpoint needs a name.'
  if (labels.some((label) => label.length > LIMITS.checkpointLabelMax))
    return `Checkpoint names can be at most ${LIMITS.checkpointLabelMax} characters.`
  return null
}

/** Invite codes are shown upper-case; accept any case, spaces or dashes. */
export function normalizeInviteCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 24 * 60 * 60 * 1000

/** YYYY-MM-DD for a moment, in UTC. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/**
 * A finish-by date: a real YYYY-MM-DD day, not before `earliest` (also
 * YYYY-MM-DD) and at most two years after it.
 */
export function validateTargetDate(value: string, earliest: string): string | null {
  if (!DATE_PATTERN.test(value)) return 'Pick a finish date.'
  const time = Date.parse(`${value}T00:00:00Z`)
  if (Number.isNaN(time) || utcDay(new Date(time)) !== value) return 'Pick a finish date.'
  const from = Date.parse(`${earliest}T00:00:00Z`)
  if (time < from) return 'The finish date must be after the book starts.'
  if (time > from + 731 * DAY_MS) return 'The finish date must be within two years.'
  return null
}

/** Returns an error message, or null when the input is valid. */
export function validateReviewInput(input: ReviewInput): string | null {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)
    return 'Pick a rating from 1 to 5 stars.'
  if (input.body.trim().length > LIMITS.reviewMax)
    return `Reviews can be at most ${LIMITS.reviewMax} characters.`
  return null
}

/** Returns an error message, or null when the input is valid. */
export function validateSuggestionInput(input: NewSuggestionInput): string | null {
  const basics = validateTitleAuthor(input) ?? validateBookExtras(input)
  if (basics) return basics
  if (input.note.trim().length > LIMITS.suggestionNoteMax)
    return `Notes can be at most ${LIMITS.suggestionNoteMax} characters.`
  return null
}

/** Returns an error message, or null when the input is valid. */
export function validateMeetingInput(
  input: NewMeetingInput,
  checkpointCount: number,
  now = new Date(),
): string | null {
  const startsAt = Date.parse(input.startsAt)
  if (!input.startsAt || Number.isNaN(startsAt)) return 'Pick a date and time.'
  // An hour of slack for clock differences between browser and server.
  if (startsAt < now.getTime() - 60 * 60 * 1000) return 'Meetings must be in the future.'
  if (startsAt > now.getTime() + 731 * DAY_MS) return 'Meetings must be within two years.'
  if (!(MEETING_DURATIONS as readonly number[]).includes(input.durationMinutes))
    return 'Pick a meeting length.'
  if (input.location.trim().length > LIMITS.locationMax)
    return `Locations can be at most ${LIMITS.locationMax} characters.`
  if (input.checkpointIndex !== null && !isCheckpointIndex(input.checkpointIndex, checkpointCount))
    return 'Pick a checkpoint of this book.'
  return null
}

/** Returns an error message, or null when the search text is usable. */
export function validateSearchQuery(query: string): string | null {
  const trimmed = query.trim()
  if (trimmed.length < LIMITS.searchMin) return 'Type at least 2 characters to search.'
  if (trimmed.length > LIMITS.searchMax) return 'That search is too long.'
  return null
}
