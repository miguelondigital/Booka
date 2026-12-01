// Data shapes shared by the Express API and the Vue client.
// Checkpoints are referenced by their 0-based `index` within a book,
// because that is what the visibility rule compares.

import type { Genre } from './genres.js'

export interface Club {
  id: string
  name: string
}

export interface Book {
  id: string
  title: string
  author: string
  /** Finish-by date set by the owner, as YYYY-MM-DD. */
  targetDate: string | null
  /** Open Library cover id; see `coverUrl` in shared/books.ts. */
  coverId: number | null
  pageCount: number | null
}

export interface Checkpoint {
  id: string
  index: number
  label: string
}

/** A club member and their checkpoint in a particular book. */
export interface Member {
  id: string
  name: string
  checkpointIndex: number
}

/** The signed-in account. */
export interface Account {
  id: string
  name: string
  email: string
  /** True once the member clicked a verification (or password reset) link. */
  emailVerified: boolean
}

/** One emoji on a thread or reply: how many members used it, and whether you did. */
export interface ReactionSummary {
  emoji: string
  count: number
  mine: boolean
}

/** A reply inside a thread (stored as a `Post` row in the database). */
export interface Reply {
  id: string
  threadId: string
  authorId: string
  body: string
  /** Stamped from the author's progress when the reply was created. */
  checkpointIndex: number
  createdAt: string
  reactions: ReactionSummary[]
}

/** A complete thread. Server-side only: never sent to clients unfiltered. */
export interface Thread {
  id: string
  authorId: string
  title: string
  body: string
  /** Stamped from the author's progress when the thread was created. */
  checkpointIndex: number
  createdAt: string
  reactions: ReactionSummary[]
  replies: Reply[]
}

/**
 * A thread as a reader at a given checkpoint may see it. Hidden replies are
 * reduced to a count: no body, author, timestamp or other preview survives.
 */
export interface VisibleThread {
  id: string
  authorId: string
  title: string
  body: string
  checkpointIndex: number
  createdAt: string
  reactions: ReactionSummary[]
  replies: Reply[]
  hiddenReplyCount: number
  /** Latest timestamp among the thread and its *visible* replies only. */
  lastActivityAt: string
}

// ---- API payloads -------------------------------------------------------

/** One card on the homepage (GET /api/clubs). */
export interface ClubCard {
  id: string
  name: string
  isOwner: boolean
  memberCount: number
  currentBook:
    (Book & { startedAt: string; checkpointCount: number; checkpointLabels: string[] }) | null
  /** Your checkpoint in the current book. */
  myCheckpointIndex: number | null
  /** Every member's checkpoint in the current book. */
  members: Member[]
  /** Visible posts by others in the current book since you last opened it. */
  newPostCount: number
  /** The next upcoming meeting about the current book. */
  nextMeeting: MeetingItem | null
}

export interface BookSummary extends Book {
  startedAt: string
  isCurrent: boolean
  checkpointCount: number
}

export interface ClubMember {
  id: string
  name: string
  isOwner: boolean
  joinedAt: string
}

/** GET /api/clubs/:clubId */
export interface ClubDetail {
  club: Club
  isOwner: boolean
  ownerId: string
  /** Any member may share it; only the owner can reset it. */
  inviteCode: string
  /** Shown on Explore. */
  listed: boolean
  genre: Genre | null
  /** Newest first; the first one is the current book. */
  books: BookSummary[]
  members: ClubMember[]
  /** Removed members who cannot rejoin. Only filled in for the owner. */
  blocked: { id: string; name: string }[]
}

/** GET /api/clubs/:clubId/books/:bookId — no discussion content. */
export interface BookOverview {
  club: Club
  isOwner: boolean
  book: BookSummary
  checkpoints: Checkpoint[]
  /** Current club members and their checkpoint in this book. */
  members: Member[]
  me: Member
  reviews: BookReviews
  /** Oldest first. */
  meetings: MeetingItem[]
}

/** GET …/books/:bookId/discussion — already filtered by the server. */
export interface Discussion {
  readerCheckpointIndex: number
  threads: VisibleThread[]
  /** When you opened this discussion before; later posts by others are new. */
  lastSeenAt: string
}

/** PUT …/books/:bookId/progress */
export interface ProgressResult {
  me: Member
  discussion: Discussion
  /** Reaching or leaving the last checkpoint changes what reviews you see. */
  reviews: BookReviews
}

export interface ReviewItem {
  memberId: string
  rating: number
  body: string
  updatedAt: string
}

/**
 * Ratings for one book. The average and count are shown to every member;
 * review text by others only to members who have reached the last checkpoint.
 */
export interface BookReviews {
  /** Rounded to one decimal; null with no reviews. */
  average: number | null
  count: number
  mine: ReviewItem | null
  /** Other members' reviews. Empty unless you have finished the book. */
  others: ReviewItem[]
  /** You are at the last checkpoint, so you can write or edit a review. */
  canReview: boolean
}

export interface ReviewInput {
  rating: number
  body: string
}

/** A meeting about a book (times are ISO strings in UTC). */
export interface MeetingItem {
  id: string
  startsAt: string
  durationMinutes: number
  location: string
  /** The checkpoint the meeting discusses, if any. */
  checkpointLabel: string | null
}

export interface NewMeetingInput {
  startsAt: string
  durationMinutes: number
  location: string
  checkpointIndex: number | null
}

/** GET /api/book-search — one Open Library result. */
export interface BookSearchResult {
  title: string
  author: string
  coverId: number | null
  pageCount: number | null
  year: number | null
}

/** A book suggested for the club to read next (GET /api/clubs/:clubId/suggestions). */
export interface SuggestionItem {
  id: string
  title: string
  author: string
  coverId: number | null
  pageCount: number | null
  note: string
  /** Null once the suggester left Booka ("Former member"). */
  suggestedBy: { id: string; name: string } | null
  voteCount: number
  votedByMe: boolean
  /** The suggester and the owner can remove it. */
  canDelete: boolean
  createdAt: string
}

export interface NewSuggestionInput {
  title: string
  author: string
  coverId: number | null
  pageCount: number | null
  note: string
}

/** GET /api/invites/:code */
export interface InvitePreview {
  club: Club
  currentBook: Book | null
  memberCount: number
  alreadyMember: boolean
  blocked: boolean
}

/** A book the member has progress in, across all clubs. */
export interface HistoryEntry {
  clubId: string
  clubName: string
  /** False once the member left the club (progress is kept). */
  isMember: boolean
  bookId: string
  title: string
  author: string
  isCurrent: boolean
  startedAt: string
  checkpointIndex: number
  checkpointLabel: string
  checkpointCount: number
  /** Your rating of the book, if you reviewed it. */
  myRating: number | null
}

/** GET /api/account */
export interface AccountProfile {
  account: Account
  /** A new address waiting for its confirmation link to be clicked. */
  pendingEmail: string | null
  history: HistoryEntry[]
  /** Clubs you own; ones with other members must change owner before you can delete your account. */
  ownedClubs: { id: string; name: string; otherMemberCount: number }[]
}

export interface SignupInput {
  name: string
  email: string
  password: string
}

export interface LoginInput {
  email: string
  password: string
}

export interface NewBookInput {
  title: string
  author: string
  /** Checkpoint labels in reading order. */
  checkpoints: string[]
  /** Optional finish-by date, YYYY-MM-DD. */
  targetDate?: string | null
  coverId?: number | null
  pageCount?: number | null
  /** Starting the next book from a suggestion removes it from the list. */
  suggestionId?: string | null
}

export interface NewClubInput {
  name: string
  book: NewBookInput
  /** One of GENRES (shared/genres.ts), or none. */
  genre?: string | null
}

/** PUT /api/clubs/:clubId/listing — owner only. */
export interface ClubListingInput {
  listed: boolean
  genre: string | null
}

/**
 * A club on Explore. Deliberately only these fields: no discussion, progress
 * or reviews, so browsing can't spoil anything.
 */
export interface ExploreClub {
  id: string
  name: string
  genre: Genre
  memberCount: number
  currentBook: { title: string; coverId: number | null } | null
  isMember: boolean
}

/** Client input for a new thread. There is deliberately no checkpoint field. */
export interface NewThreadInput {
  title: string
  body: string
}

/** Client input for a new reply. There is deliberately no checkpoint field. */
export interface NewReplyInput {
  body: string
}
