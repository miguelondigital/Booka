import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type {
  Account,
  AccountProfile,
  BookOverview,
  BookReviews,
  BookSearchResult,
  BookSummary,
  ClubCard,
  ClubDetail,
  Discussion,
  ExploreClub,
  MeetingItem,
  ProgressResult,
  ReactionSummary,
  Reply,
  SuggestionItem,
  VisibleThread,
} from '../../../shared/types.js'
import { LIMITS } from '../../../shared/validation.js'
import { disconnectPrisma } from '../../src/db/client.js'
import { createBookSearch } from '../../src/services/bookSearch.js'
import { createClient, startTestServer } from '../support.js'

// Opt-in like api.test.ts. Every test builds its own clubs, so it doesn't
// depend on (or disturb) the seeded demo data.
const databaseUrl = process.env.TEST_DATABASE_URL

type Client = ReturnType<typeof createClient>

/** What the stubbed Open Library answers: a document list, or a failure. */
let openLibrary: { docs: unknown[] } | 'down' = { docs: [] }
const fakeFetch = (async () => {
  if (openLibrary === 'down') throw new Error('network down')
  return new Response(JSON.stringify(openLibrary), {
    headers: { 'content-type': 'application/json' },
  })
}) as typeof fetch

describe.skipIf(!databaseUrl)('features (PostgreSQL)', () => {
  let server: Server
  let baseUrl: string
  let userCount = 0

  beforeAll(async () => {
    ;({ server, baseUrl } = await startTestServer(
      databaseUrl!,
      {},
      { bookSearch: createBookSearch('https://booka.test', fakeFetch) },
    ))
  })
  afterAll(async () => {
    server.close()
    await disconnectPrisma()
  })

  const json = async <T>(response: Response | Promise<Response>) =>
    (await (await response).json()) as T

  const newUser = async (name = 'Reader') => {
    const client = createClient(baseUrl)
    const response = await client.request('/api/auth/signup', {
      method: 'POST',
      body: { name, email: `feature${++userCount}@test.example`, password: 'a-long-password' },
    })
    expect(response.status).toBe(201)
    const { account } = await json<{ account: Account }>(response)
    return { client, account }
  }

  /** An owner and a second member in a fresh club with a 3-checkpoint book. */
  const clubWithTwo = async (book: Record<string, unknown> = {}) => {
    const owner = await newUser('Owner')
    const created = await owner.client.request('/api/clubs', {
      method: 'POST',
      body: {
        name: 'Feature Club',
        book: {
          title: 'Test Book',
          author: 'A. Writer',
          checkpoints: ['Part 1', 'Part 2', 'End'],
          ...book,
        },
      },
    })
    expect(created.status).toBe(201)
    const card = await json<ClubCard>(created)
    const { inviteCode } = await json<{ inviteCode: string }>(
      owner.client.request(`/api/clubs/${card.id}`),
    )
    const member = await newUser('Member')
    await member.client.request(`/api/invites/${inviteCode}/join`, { method: 'POST', body: {} })
    const bookId = card.currentBook!.id
    const path = `/api/clubs/${card.id}/books/${bookId}`
    return { owner, member, clubId: card.id, bookId, path, inviteCode }
  }

  const cardFor = async (client: Client, clubId: string) => {
    const { clubs } = await json<{ clubs: ClubCard[] }>(client.request('/api/clubs'))
    return clubs.find((club) => club.id === clubId)!
  }

  const moveTo = (client: Client, path: string, checkpointIndex: number) =>
    json<ProgressResult>(
      client.request(`${path}/progress`, { method: 'PUT', body: { checkpointIndex } }),
    )

  const postThread = (client: Client, path: string, title = 'A thread') =>
    json<VisibleThread>(
      client.request(`${path}/threads`, { method: 'POST', body: { title, body: 'Thoughts.' } }),
    )

  describe('unread markers', () => {
    it('counts visible posts by others since your last visit', async () => {
      const { owner, member, clubId, path } = await clubWithTwo()
      await json<Discussion>(member.client.request(`${path}/discussion`))

      const thread = await postThread(owner.client, path)
      expect((await cardFor(member.client, clubId)).newPostCount).toBe(1)
      // Your own posts are never new to you.
      expect((await cardFor(owner.client, clubId)).newPostCount).toBe(0)

      // A post beyond the member's checkpoint is not counted.
      await moveTo(owner.client, path, 2)
      await postThread(owner.client, path, 'Ending talk')
      await owner.client.request(`${path}/threads/${thread.id}/replies`, {
        method: 'POST',
        body: { body: 'A spoiler reply' },
      })
      expect((await cardFor(member.client, clubId)).newPostCount).toBe(1)

      const opened = await json<Discussion>(member.client.request(`${path}/discussion`))
      expect(opened.lastSeenAt < thread.createdAt).toBe(true)
      expect((await cardFor(member.client, clubId)).newPostCount).toBe(0)
      const reopened = await json<Discussion>(member.client.request(`${path}/discussion`))
      expect(reopened.lastSeenAt > thread.createdAt).toBe(true)
    })
  })

  describe('reactions', () => {
    const react = (client: Client, path: string, body: Record<string, unknown>) =>
      client.request(`${path}/reactions`, { method: 'PUT', body })

    it('adds and removes reactions idempotently, per reader', async () => {
      const { owner, member, path } = await clubWithTwo()
      const thread = await postThread(owner.client, path)
      const like = { target: 'thread', id: thread.id, emoji: '👍', active: true }

      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await react(member.client, path, like)
        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({
          reactions: [{ emoji: '👍', count: 1, mine: true }],
        })
      }
      await react(owner.client, path, { ...like, emoji: '❤️' })
      const ownerView = await json<Discussion>(owner.client.request(`${path}/discussion`))
      expect(ownerView.threads[0]!.reactions).toEqual<ReactionSummary[]>([
        { emoji: '👍', count: 1, mine: false },
        { emoji: '❤️', count: 1, mine: true },
      ])

      const removed = await json<{ reactions: ReactionSummary[] }>(
        react(member.client, path, { ...like, active: false }),
      )
      expect(removed.reactions).toEqual([{ emoji: '❤️', count: 1, mine: false }])
    })

    it('rejects other emoji and hidden targets, and never leaks hidden reactions', async () => {
      const { owner, member, path } = await clubWithTwo()
      const thread = await postThread(owner.client, path)
      await moveTo(owner.client, path, 2)
      const reply = await json<Reply>(
        owner.client.request(`${path}/threads/${thread.id}/replies`, {
          method: 'POST',
          body: { body: 'Spoiler!' },
        }),
      )
      const hiddenThread = await postThread(owner.client, path, 'Ending')
      await react(owner.client, path, { target: 'reply', id: reply.id, emoji: '😮', active: true })

      expect(
        (
          await react(member.client, path, {
            target: 'thread',
            id: thread.id,
            emoji: '🍕',
            active: true,
          })
        ).status,
      ).toBe(400)
      expect(
        (
          await react(member.client, path, {
            target: 'post',
            id: thread.id,
            emoji: '👍',
            active: true,
          })
        ).status,
      ).toBe(400)
      for (const target of [
        { target: 'reply', id: reply.id },
        { target: 'thread', id: hiddenThread.id },
        { target: 'thread', id: 'no-such-thread' },
      ]) {
        const response = await react(member.client, path, { ...target, emoji: '👍', active: true })
        expect(response.status, target.id).toBe(404)
      }

      const memberView = await member.client.request(`${path}/discussion`)
      expect(await memberView.text()).not.toContain('😮')
    })
  })

  describe('reading pace', () => {
    it('lets the owner set and clear a finish date', async () => {
      const { owner, member, clubId, path } = await clubWithTwo({ targetDate: '2027-01-15' })
      expect((await cardFor(member.client, clubId)).currentBook?.targetDate).toBe('2027-01-15')

      const set = (client: Client, targetDate: unknown) =>
        client.request(path, { method: 'PATCH', body: { targetDate } })
      expect((await set(member.client, '2027-02-01')).status).toBe(403)
      expect((await set(owner.client, '2027-13-01')).status).toBe(400)
      expect((await set(owner.client, '2020-01-01')).status).toBe(400)
      expect((await set(owner.client, '2027-02-01')).status).toBe(204)
      const overview = await json<BookOverview>(member.client.request(path))
      expect(overview.book.targetDate).toBe('2027-02-01')
      expect(overview.isOwner).toBe(false)

      expect((await set(owner.client, null)).status).toBe(204)
      expect((await cardFor(member.client, clubId)).currentBook?.targetDate).toBeNull()
    })

    it('refuses a finish date in the past when creating a club', async () => {
      const { client } = await newUser()
      const response = await client.request('/api/clubs', {
        method: 'POST',
        body: {
          name: 'Late Club',
          book: { title: 'T', author: 'A', checkpoints: ['1', '2'], targetDate: '2020-01-01' },
        },
      })
      expect(response.status).toBe(400)
    })
  })

  describe('reviews', () => {
    const review = (client: Client, path: string, rating: unknown, body = '') =>
      client.request(`${path}/review`, { method: 'PUT', body: { rating, body } })

    it('unlock at the last checkpoint and hide text from readers who have not finished', async () => {
      const { owner, member, path, clubId } = await clubWithTwo()
      expect((await review(member.client, path, 4)).status).toBe(403)

      await moveTo(owner.client, path, 2)
      const first = await json<BookReviews>(review(owner.client, path, 4, 'Great'))
      expect(first).toMatchObject({ count: 1, average: 4, canReview: true, others: [] })
      expect(first.mine).toMatchObject({ rating: 4, body: 'Great' })
      const updated = await json<BookReviews>(review(owner.client, path, 5, 'Even better'))
      expect(updated).toMatchObject({ count: 1, average: 5 })

      // Not finished: the average, but no text.
      const notFinished = await json<BookOverview>(member.client.request(path))
      expect(notFinished.reviews).toEqual({
        average: 5,
        count: 1,
        mine: null,
        others: [],
        canReview: false,
      })
      expect(JSON.stringify(notFinished)).not.toContain('Even better')

      const finished = await moveTo(member.client, path, 2)
      expect(finished.reviews.others).toHaveLength(1)
      expect(finished.reviews.others[0]).toMatchObject({ rating: 5, body: 'Even better' })
      expect((await review(member.client, path, 2)).status).toBe(200)

      // Moving back hides others' reviews again but keeps yours.
      const back = await moveTo(member.client, path, 1)
      expect(back.reviews).toMatchObject({ canReview: false, others: [], count: 2, average: 3.5 })
      expect(back.reviews.mine?.rating).toBe(2)

      const profile = await json<AccountProfile>(owner.client.request('/api/account'))
      expect(profile.history.find((entry) => entry.clubId === clubId)?.myRating).toBe(5)

      for (const rating of [0, 6, 3.5, '4']) {
        expect((await review(owner.client, path, rating)).status, String(rating)).toBe(400)
      }
      const afterDelete = await json<BookReviews>(
        owner.client.request(`${path}/review`, { method: 'DELETE', body: {} }),
      )
      expect(afterDelete).toMatchObject({ count: 1, mine: null })
    })
  })

  describe('book search', () => {
    it('maps Open Library results', async () => {
      openLibrary = {
        docs: [
          {
            title: 'The Hobbit',
            author_name: ['J.R.R. Tolkien', 'Someone Else'],
            cover_i: 6979861,
            number_of_pages_median: 310,
            first_publish_year: 1937,
          },
          { title: 'No extras' },
          { author_name: ['Untitled'] },
        ],
      }
      const { client } = await newUser()
      const response = await client.request('/api/book-search?q=hobbit')
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual<{ results: BookSearchResult[] }>({
        results: [
          {
            title: 'The Hobbit',
            author: 'J.R.R. Tolkien',
            coverId: 6979861,
            pageCount: 310,
            year: 1937,
          },
          { title: 'No extras', author: '', coverId: null, pageCount: null, year: null },
        ],
      })
    })

    it('validates the query, needs a session and reports outages', async () => {
      const { client } = await newUser()
      expect((await client.request('/api/book-search?q=a')).status).toBe(400)
      expect((await createClient(baseUrl).request('/api/book-search?q=hobbit')).status).toBe(401)
      openLibrary = 'down'
      const down = await client.request('/api/book-search?q=hobbit')
      expect(down.status).toBe(502)
      expect(await down.json()).toEqual({
        error: 'Book search is unavailable right now. You can still type the details in.',
      })
      openLibrary = { docs: [] }
    })

    it('stores a cover id and page count with a book', async () => {
      const { owner, clubId, path } = await clubWithTwo({ coverId: 6979861, pageCount: 310 })
      const overview = await json<BookOverview>(owner.client.request(path))
      expect(overview.book).toMatchObject({ coverId: 6979861, pageCount: 310 })

      const start = (book: Record<string, unknown>) =>
        owner.client.request(`/api/clubs/${clubId}/books`, {
          method: 'POST',
          body: { title: 'Next', author: 'B', checkpoints: ['1', '2'], ...book },
        })
      for (const bad of [{ coverId: -1 }, { coverId: 1.5 }, { coverId: '12' }, { pageCount: 0 }]) {
        expect((await start(bad)).status, JSON.stringify(bad)).toBe(400)
      }
      const next = await json<BookSummary>(start({ coverId: 42, pageCount: 200 }))
      expect(next).toMatchObject({ coverId: 42, pageCount: 200, isCurrent: true })
    })
  })

  describe('next-book voting', () => {
    const suggest = (client: Client, clubId: string, title: string, author = 'Some Author') =>
      client.request(`/api/clubs/${clubId}/suggestions`, {
        method: 'POST',
        body: { title, author, note: 'Looks good', coverId: null, pageCount: 250 },
      })
    const list = async (client: Client, clubId: string) =>
      (
        await json<{ suggestions: SuggestionItem[] }>(
          client.request(`/api/clubs/${clubId}/suggestions`),
        )
      ).suggestions
    const vote = (client: Client, clubId: string, id: string, voted: boolean) =>
      client.request(`/api/clubs/${clubId}/suggestions/${id}/vote`, {
        method: 'PUT',
        body: { voted },
      })

    it('suggests, votes and sorts by votes', async () => {
      const { owner, member, clubId } = await clubWithTwo()
      const mine = await json<SuggestionItem>(suggest(member.client, clubId, 'First Pick'))
      expect(mine).toMatchObject({
        suggestedBy: { id: member.account.id, name: 'Member' },
        voteCount: 0,
        canDelete: true,
        pageCount: 250,
      })
      const theirs = await json<SuggestionItem>(suggest(owner.client, clubId, 'Second Pick'))

      for (let attempt = 0; attempt < 2; attempt++) {
        const voted = await json<SuggestionItem>(vote(member.client, clubId, theirs.id, true))
        expect(voted).toMatchObject({ voteCount: 1, votedByMe: true })
      }
      await vote(owner.client, clubId, theirs.id, true)
      expect(
        (await list(member.client, clubId)).map((item) => [item.title, item.voteCount]),
      ).toEqual([
        ['Second Pick', 2],
        ['First Pick', 0],
      ])
      const unvoted = await json<SuggestionItem>(vote(owner.client, clubId, theirs.id, false))
      expect(unvoted).toMatchObject({ voteCount: 1, votedByMe: false })

      expect((await suggest(owner.client, clubId, 'first pick', 'some author')).status).toBe(409)
      expect(
        (await vote(member.client, clubId, theirs.id, 'yes' as unknown as boolean)).status,
      ).toBe(400)
    })

    it('limits who can delete, hides other clubs and caps the list', async () => {
      const { owner, member, clubId, inviteCode } = await clubWithTwo()
      const third = await newUser('Third')
      await third.client.request(`/api/invites/${inviteCode}/join`, { method: 'POST', body: {} })
      const pick = await json<SuggestionItem>(suggest(member.client, clubId, 'Pick'))
      expect((await list(third.client, clubId))[0]?.canDelete).toBe(false)

      const remove = (client: Client) =>
        client.request(`/api/clubs/${clubId}/suggestions/${pick.id}`, {
          method: 'DELETE',
          body: {},
        })
      expect((await remove(third.client)).status).toBe(403)
      expect((await remove(owner.client)).status).toBe(204)

      const outsider = await newUser('Outsider')
      expect((await outsider.client.request(`/api/clubs/${clubId}/suggestions`)).status).toBe(404)

      for (let index = 0; index < LIMITS.suggestionsPerClub; index++) {
        expect((await suggest(owner.client, clubId, `Book ${index}`)).status).toBe(201)
      }
      expect((await suggest(owner.client, clubId, 'One too many')).status).toBe(409)
    })

    it("drops a leaver's votes and shows them as a former member", async () => {
      const { owner, member, clubId } = await clubWithTwo()
      const ownersPick = await json<SuggestionItem>(suggest(owner.client, clubId, 'Owner Pick'))
      await json<SuggestionItem>(suggest(member.client, clubId, 'Member Pick'))
      await vote(member.client, clubId, ownersPick.id, true)

      await member.client.request(`/api/clubs/${clubId}/leave`, { method: 'POST', body: {} })
      const after = await list(owner.client, clubId)
      expect(after.find((item) => item.title === 'Owner Pick')?.voteCount).toBe(0)
      expect(after.find((item) => item.title === 'Member Pick')?.suggestedBy).toBeNull()
    })

    it('removes a suggestion when the owner starts it as the next book', async () => {
      const { owner, member, clubId } = await clubWithTwo()
      const pick = await json<SuggestionItem>(suggest(member.client, clubId, 'Winner'))
      const other = await clubWithTwo()
      const elsewhere = await json<SuggestionItem>(
        suggest(other.owner.client, other.clubId, 'Other'),
      )

      const started = await owner.client.request(`/api/clubs/${clubId}/books`, {
        method: 'POST',
        body: {
          title: pick.title,
          author: pick.author,
          checkpoints: ['1', '2'],
          suggestionId: pick.id,
        },
      })
      expect(started.status).toBe(201)
      expect(await list(owner.client, clubId)).toEqual([])

      // Another club's suggestion id is ignored.
      await owner.client.request(`/api/clubs/${clubId}/books`, {
        method: 'POST',
        body: { title: 'X', author: 'Y', checkpoints: ['1', '2'], suggestionId: elsewhere.id },
      })
      expect((await list(other.owner.client, other.clubId)).map((item) => item.id)).toEqual([
        elsewhere.id,
      ])
    })
  })

  describe('meetings', () => {
    const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
    const schedule = (client: Client, path: string, body: Record<string, unknown> = {}) =>
      client.request(`${path}/meetings`, {
        method: 'POST',
        body: {
          startsAt: inDays(3),
          durationMinutes: 90,
          location: 'Café, Main St; back room',
          checkpointIndex: 1,
          ...body,
        },
      })

    it('the owner schedules meetings that members see and download', async () => {
      const { owner, member, clubId, path } = await clubWithTwo()
      const created = await schedule(owner.client, path)
      expect(created.status).toBe(201)
      const meeting = await json<MeetingItem>(created)
      expect(meeting).toMatchObject({ durationMinutes: 90, checkpointLabel: 'Part 2' })

      await schedule(owner.client, path, { startsAt: inDays(10), checkpointIndex: null })
      const overview = await json<BookOverview>(member.client.request(path))
      expect(overview.meetings.map((item) => item.id)[0]).toBe(meeting.id)
      expect(overview.meetings).toHaveLength(2)
      expect((await cardFor(member.client, clubId)).nextMeeting?.id).toBe(meeting.id)

      const ics = await member.client.request(`${path}/meetings/${meeting.id}/calendar.ics`)
      expect(ics.status).toBe(200)
      expect(ics.headers.get('content-type')).toMatch(/^text\/calendar/)
      expect(ics.headers.get('content-disposition')).toContain('attachment')
      const text = await ics.text()
      expect(text).toContain('DTSTART:')
      expect(text).toContain('LOCATION:Café\\, Main St\\; back room')
      expect(text).toContain('SUMMARY:Feature Club: Test Book')

      const outsider = await newUser('Outsider')
      expect(
        (await outsider.client.request(`${path}/meetings/${meeting.id}/calendar.ics`)).status,
      ).toBe(404)

      const removed = await owner.client.request(`${path}/meetings/${meeting.id}`, {
        method: 'DELETE',
        body: {},
      })
      expect(removed.status).toBe(204)
      expect((await json<BookOverview>(member.client.request(path))).meetings).toHaveLength(1)
    })

    it('validates meetings and limits scheduling to the owner', async () => {
      const { owner, member, path } = await clubWithTwo()
      expect((await schedule(member.client, path)).status).toBe(403)
      for (const bad of [
        { startsAt: inDays(-2) },
        { startsAt: 'next week' },
        { durationMinutes: 45 },
        { checkpointIndex: 9 },
        { location: 'x'.repeat(LIMITS.locationMax + 1) },
      ]) {
        expect((await schedule(owner.client, path, bad)).status, JSON.stringify(bad)).toBe(400)
      }
      expect(
        (await member.client.request(`${path}/meetings/nope`, { method: 'DELETE', body: {} }))
          .status,
      ).toBe(403)
    })
  })

  describe('explore', () => {
    const setListing = (client: Client, clubId: string, body: Record<string, unknown>) =>
      client.request(`/api/clubs/${clubId}/listing`, { method: 'PUT', body })

    const explore = (client: Client, genre = '') =>
      json<{ clubs: ExploreClub[] }>(
        client.request(`/api/explore${genre ? `?genre=${encodeURIComponent(genre)}` : ''}`),
      ).then(({ clubs }) => clubs)

    const joinListed = (client: Client, clubId: string) =>
      client.request(`/api/explore/${clubId}/join`, { method: 'POST', body: {} })

    it('starts unlisted; only the owner can list it, and only with a genre', async () => {
      const { owner, member, clubId } = await clubWithTwo()
      const before = await json<ClubDetail>(owner.client.request(`/api/clubs/${clubId}`))
      expect(before).toMatchObject({ listed: false, genre: null })

      expect((await setListing(owner.client, clubId, { listed: true, genre: null })).status).toBe(
        400,
      )
      expect(
        (await setListing(owner.client, clubId, { listed: true, genre: 'Poetry?' })).status,
      ).toBe(400)
      expect(
        (await setListing(member.client, clubId, { listed: true, genre: 'Fantasy' })).status,
      ).toBe(403)
      expect(
        (await setListing(owner.client, clubId, { listed: true, genre: 'Fantasy' })).status,
      ).toBe(204)
      const after = await json<ClubDetail>(member.client.request(`/api/clubs/${clubId}`))
      expect(after).toMatchObject({ listed: true, genre: 'Fantasy' })
    })

    it('takes an optional genre when creating a club', async () => {
      const { client } = await newUser()
      const create = (genre: unknown) =>
        client.request('/api/clubs', {
          method: 'POST',
          body: {
            name: 'Genre Club',
            genre,
            book: { title: 'T', author: 'A', checkpoints: ['1', '2'] },
          },
        })
      expect((await create('Westerns')).status).toBe(400)
      const created = await create('Classics')
      expect(created.status).toBe(201)
      const { id } = await json<ClubCard>(created)
      expect(await json<ClubDetail>(client.request(`/api/clubs/${id}`))).toMatchObject({
        listed: false,
        genre: 'Classics',
      })
      // Having a genre doesn't list it.
      expect((await explore(client)).some((club) => club.id === id)).toBe(false)
    })

    it('shows listed clubs with only the card fields, filtered by genre', async () => {
      const { owner, clubId } = await clubWithTwo()
      const outsider = await newUser('Outsider')
      expect((await explore(outsider.client)).some((club) => club.id === clubId)).toBe(false)

      await setListing(owner.client, clubId, { listed: true, genre: 'Mystery/Thriller' })
      const listed = (await explore(outsider.client, 'Mystery/Thriller')).find(
        (club) => club.id === clubId,
      )
      expect(listed).toEqual<ExploreClub>({
        id: clubId,
        name: 'Feature Club',
        genre: 'Mystery/Thriller',
        memberCount: 2,
        currentBook: { title: 'Test Book', coverId: null },
        isMember: false,
      })
      expect((await explore(outsider.client, 'Romance')).some((club) => club.id === clubId)).toBe(
        false,
      )
      expect((await outsider.client.request('/api/explore?genre=Nope')).status).toBe(400)
      expect((await createClient(baseUrl).request('/api/explore')).status).toBe(401)

      await setListing(owner.client, clubId, { listed: false, genre: 'Mystery/Thriller' })
      expect((await explore(outsider.client)).some((club) => club.id === clubId)).toBe(false)
    })

    it('joins listed clubs only, and blocked members stay out', async () => {
      const { owner, clubId, inviteCode } = await clubWithTwo()
      const reader = await newUser('Reader')
      expect((await joinListed(reader.client, clubId)).status).toBe(404)

      await setListing(owner.client, clubId, { listed: true, genre: 'Fiction' })
      const joined = await joinListed(reader.client, clubId)
      expect(joined.status).toBe(200)
      expect(await joined.json()).toEqual({ clubId })
      expect((await joinListed(reader.client, clubId)).status).toBe(200) // already in: no-op
      expect(await cardFor(reader.client, clubId)).toMatchObject({ memberCount: 3 })
      expect(
        (await explore(reader.client, 'Fiction')).find((club) => club.id === clubId),
      ).toMatchObject({ isMember: true })

      // Removed members are blocked: hidden from Explore and can't join from it.
      await owner.client.request(`/api/clubs/${clubId}/members/${reader.account.id}`, {
        method: 'DELETE',
        body: {},
      })
      expect((await explore(reader.client)).some((club) => club.id === clubId)).toBe(false)
      expect((await joinListed(reader.client, clubId)).status).toBe(403)

      // Invite links still work while listed.
      const invited = await newUser('Invited')
      const viaInvite = await invited.client.request(`/api/invites/${inviteCode}/join`, {
        method: 'POST',
        body: {},
      })
      expect(viaInvite.status).toBe(200)
    })
  })
})
