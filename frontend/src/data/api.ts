import type {
  Account,
  AccountProfile,
  BookOverview,
  BookReviews,
  BookSearchResult,
  BookSummary,
  ClubCard,
  ClubDetail,
  ClubListingInput,
  Discussion,
  ExploreClub,
  InvitePreview,
  LoginInput,
  MeetingItem,
  NewBookInput,
  NewClubInput,
  NewMeetingInput,
  NewReplyInput,
  NewSuggestionInput,
  NewThreadInput,
  ProgressResult,
  ReactionSummary,
  Reply,
  ReviewInput,
  SignupInput,
  SuggestionItem,
  VisibleThread,
} from '@shared/types'
import { ApiError, requestJson } from './http'

const club = (clubId: string) => `/api/clubs/${encodeURIComponent(clubId)}`
const book = (clubId: string, bookId: string) =>
  `${club(clubId)}/books/${encodeURIComponent(bookId)}`

/**
 * The client's only door to data. Discussion arrives already filtered by the
 * server for the signed-in member; the client never decides visibility.
 */
export const api = {
  // ---- Auth -------------------------------------------------------------
  async me(): Promise<Account | null> {
    try {
      return (await requestJson<{ account: Account }>('/api/auth/me', { allowUnauthorized: true }))
        .account
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  },

  /** Sign-in options the server has set up (e.g. Google). */
  authOptions(): Promise<{ google: boolean }> {
    return requestJson('/api/auth/options', { allowUnauthorized: true })
  },

  async login(input: LoginInput): Promise<Account> {
    return (
      await requestJson<{ account: Account }>('/api/auth/login', {
        method: 'POST',
        body: input,
        allowUnauthorized: true,
      })
    ).account
  },

  async signup(input: SignupInput): Promise<Account> {
    return (
      await requestJson<{ account: Account }>('/api/auth/signup', {
        method: 'POST',
        body: input,
        allowUnauthorized: true,
      })
    ).account
  },

  logout(): Promise<void> {
    return requestJson('/api/auth/logout', { method: 'POST', allowUnauthorized: true })
  },

  /** Sign out on every device, this one included. */
  logoutAll(): Promise<void> {
    return requestJson('/api/auth/logout-all', { method: 'POST' })
  },

  async verifyEmail(token: string): Promise<Account> {
    return (
      await requestJson<{ account: Account }>('/api/auth/verify-email', {
        method: 'POST',
        body: { token },
        allowUnauthorized: true,
      })
    ).account
  },

  resendVerification(): Promise<void> {
    return requestJson('/api/auth/verify-email/resend', { method: 'POST' })
  },

  /** Always succeeds, whether or not the email has an account. */
  forgotPassword(email: string): Promise<void> {
    return requestJson('/api/auth/password/forgot', {
      method: 'POST',
      body: { email },
      allowUnauthorized: true,
    })
  },

  /** Sets the new password and signs in on this device. */
  async resetPassword(token: string, password: string): Promise<Account> {
    return (
      await requestJson<{ account: Account }>('/api/auth/password/reset', {
        method: 'POST',
        body: { token, password },
        allowUnauthorized: true,
      })
    ).account
  },

  // ---- Account ----------------------------------------------------------
  profile(): Promise<AccountProfile> {
    return requestJson('/api/account')
  },

  async updateName(name: string): Promise<Account> {
    return (
      await requestJson<{ account: Account }>('/api/account', { method: 'PATCH', body: { name } })
    ).account
  },

  /** Sends a confirmation link to the new address; the email switches once it's clicked. */
  changeEmail(email: string, password: string): Promise<{ pendingEmail: string }> {
    return requestJson('/api/account/email', { method: 'PUT', body: { email, password } })
  },

  /** Other devices are signed out. */
  changePassword(currentPassword: string, newPassword: string): Promise<void> {
    return requestJson('/api/account/password', {
      method: 'PUT',
      body: { currentPassword, newPassword },
    })
  },

  deleteAccount(password: string): Promise<void> {
    return requestJson('/api/account', { method: 'DELETE', body: { password } })
  },

  // ---- Clubs ------------------------------------------------------------
  async clubs(): Promise<ClubCard[]> {
    return (await requestJson<{ clubs: ClubCard[] }>('/api/clubs')).clubs
  },

  createClub(input: NewClubInput): Promise<ClubCard> {
    return requestJson('/api/clubs', { method: 'POST', body: input })
  },

  clubDetail(clubId: string): Promise<ClubDetail> {
    return requestJson(club(clubId))
  },

  renameClub(clubId: string, name: string): Promise<void> {
    return requestJson(club(clubId), { method: 'PATCH', body: { name } })
  },

  deleteClub(clubId: string): Promise<void> {
    return requestJson(club(clubId), { method: 'DELETE' })
  },

  async resetInvite(clubId: string): Promise<string> {
    return (
      await requestJson<{ inviteCode: string }>(`${club(clubId)}/invite/reset`, { method: 'POST' })
    ).inviteCode
  },

  startBook(clubId: string, input: NewBookInput): Promise<BookSummary> {
    return requestJson(`${club(clubId)}/books`, { method: 'POST', body: input })
  },

  leaveClub(clubId: string): Promise<{ clubDeleted: boolean }> {
    return requestJson(`${club(clubId)}/leave`, { method: 'POST' })
  },

  transferOwnership(clubId: string, memberId: string): Promise<void> {
    return requestJson(`${club(clubId)}/owner`, { method: 'POST', body: { memberId } })
  },

  removeMember(clubId: string, memberId: string): Promise<void> {
    return requestJson(`${club(clubId)}/members/${encodeURIComponent(memberId)}`, {
      method: 'DELETE',
    })
  },

  unblock(clubId: string, memberId: string): Promise<void> {
    return requestJson(`${club(clubId)}/blocks/${encodeURIComponent(memberId)}`, {
      method: 'DELETE',
    })
  },

  setListing(clubId: string, input: ClubListingInput): Promise<void> {
    return requestJson(`${club(clubId)}/listing`, { method: 'PUT', body: input })
  },

  // ---- Explore ----------------------------------------------------------
  /** Listed clubs; an empty genre means all of them. */
  async explore(genre: string): Promise<ExploreClub[]> {
    const query = genre ? `?${new URLSearchParams({ genre }).toString()}` : ''
    return (await requestJson<{ clubs: ExploreClub[] }>(`/api/explore${query}`)).clubs
  },

  joinListed(clubId: string): Promise<{ clubId: string }> {
    return requestJson(`/api/explore/${encodeURIComponent(clubId)}/join`, { method: 'POST' })
  },

  // ---- Invites ----------------------------------------------------------
  previewInvite(code: string): Promise<InvitePreview> {
    return requestJson(`/api/invites/${encodeURIComponent(code)}`)
  },

  joinWithInvite(code: string): Promise<{ clubId: string }> {
    return requestJson(`/api/invites/${encodeURIComponent(code)}/join`, { method: 'POST' })
  },

  // ---- Books ------------------------------------------------------------
  book(clubId: string, bookId: string): Promise<BookOverview> {
    return requestJson(book(clubId, bookId))
  },

  discussion(clubId: string, bookId: string): Promise<Discussion> {
    return requestJson(`${book(clubId, bookId)}/discussion`)
  },

  updateProgress(clubId: string, bookId: string, checkpointIndex: number): Promise<ProgressResult> {
    return requestJson(`${book(clubId, bookId)}/progress`, {
      method: 'PUT',
      body: { checkpointIndex },
    })
  },

  // Only title and body are sent; the server stamps the checkpoint.
  createThread(
    clubId: string,
    bookId: string,
    { title, body }: NewThreadInput,
  ): Promise<VisibleThread> {
    return requestJson(`${book(clubId, bookId)}/threads`, {
      method: 'POST',
      body: { title, body },
    })
  },

  createReply(
    clubId: string,
    bookId: string,
    threadId: string,
    { body }: NewReplyInput,
  ): Promise<Reply> {
    return requestJson(`${book(clubId, bookId)}/threads/${encodeURIComponent(threadId)}/replies`, {
      method: 'POST',
      body: { body },
    })
  },

  async react(
    clubId: string,
    bookId: string,
    target: { target: 'thread' | 'reply'; id: string },
    emoji: string,
    active: boolean,
  ): Promise<ReactionSummary[]> {
    return (
      await requestJson<{ reactions: ReactionSummary[] }>(`${book(clubId, bookId)}/reactions`, {
        method: 'PUT',
        body: { ...target, emoji, active },
      })
    ).reactions
  },

  /** Owner: set (YYYY-MM-DD) or clear (null) the finish-by date. */
  setTargetDate(clubId: string, bookId: string, targetDate: string | null): Promise<void> {
    return requestJson(book(clubId, bookId), { method: 'PATCH', body: { targetDate } })
  },

  saveReview(clubId: string, bookId: string, input: ReviewInput): Promise<BookReviews> {
    return requestJson(`${book(clubId, bookId)}/review`, { method: 'PUT', body: input })
  },

  deleteReview(clubId: string, bookId: string): Promise<BookReviews> {
    return requestJson(`${book(clubId, bookId)}/review`, { method: 'DELETE' })
  },

  createMeeting(clubId: string, bookId: string, input: NewMeetingInput): Promise<MeetingItem> {
    return requestJson(`${book(clubId, bookId)}/meetings`, { method: 'POST', body: input })
  },

  deleteMeeting(clubId: string, bookId: string, meetingId: string): Promise<void> {
    return requestJson(`${book(clubId, bookId)}/meetings/${encodeURIComponent(meetingId)}`, {
      method: 'DELETE',
    })
  },

  /** A plain link target: the browser downloads it with the session cookie. */
  meetingCalendarUrl(clubId: string, bookId: string, meetingId: string): string {
    return `${book(clubId, bookId)}/meetings/${encodeURIComponent(meetingId)}/calendar.ics`
  },

  // ---- Book search and suggestions -------------------------------------
  async searchBooks(query: string): Promise<BookSearchResult[]> {
    return (
      await requestJson<{ results: BookSearchResult[] }>(
        `/api/book-search?${new URLSearchParams({ q: query }).toString()}`,
      )
    ).results
  },

  async suggestions(clubId: string): Promise<SuggestionItem[]> {
    return (await requestJson<{ suggestions: SuggestionItem[] }>(`${club(clubId)}/suggestions`))
      .suggestions
  },

  suggest(clubId: string, input: NewSuggestionInput): Promise<SuggestionItem> {
    return requestJson(`${club(clubId)}/suggestions`, { method: 'POST', body: input })
  },

  vote(clubId: string, suggestionId: string, voted: boolean): Promise<SuggestionItem> {
    return requestJson(`${club(clubId)}/suggestions/${encodeURIComponent(suggestionId)}/vote`, {
      method: 'PUT',
      body: { voted },
    })
  },

  deleteSuggestion(clubId: string, suggestionId: string): Promise<void> {
    return requestJson(`${club(clubId)}/suggestions/${encodeURIComponent(suggestionId)}`, {
      method: 'DELETE',
    })
  },
}

export type Api = typeof api
