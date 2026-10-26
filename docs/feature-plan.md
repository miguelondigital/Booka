# Booka — next features: implementation handoff

> **Status: implemented** (all seven). Deviations from this plan: the feature integration tests
> live in `backend/test/integration/features.test.ts` rather than `api.test.ts`, and the image
> CSP also allows `https://archive.org` and `https://*.archive.org`, where older Open Library
> covers redirect.

Seven small features, in the order to build them. Every design decision is
made here; where something is not specified, choose the simplest option that
fits the existing code. **Do not add anything beyond what is listed.** Each
feature ends with an explicit "Out of scope" list.

---

## 0. Ground rules (read first)

**Codebase conventions to follow**

- Monorepo: `shared/` (types, validation, pure logic, used by both sides),
  `backend/` (Express 5 + Prisma 7), `frontend/` (Vue 3 + Pinia + Vite).
- Types go in `shared/types.ts`, input validation in `shared/validation.ts`
  (functions return an error message string or `null`; limits go in `LIMITS`).
- Backend: business logic lives in `backend/src/services/*`, routes in
  `backend/src/routes/*` stay thin (read fields with `stringField` from
  `routes/fields.ts`, call a service, send JSON). Errors: `badRequest`,
  `notFound`, `conflict`, `HttpError` from `backend/src/errors.ts`, and
  `forbidden` from `services/access.ts`.
- Access: `requireMembership` / `requireOwner` in `services/access.ts`.
  Non-members always get 404, never 403.
- **Spoiler rule.** Anything tied to a checkpoint is filtered on the server
  with `isVisibleAt` / `buildVisibleFeed` from `shared/visibility.ts`. Never
  re-implement the comparison and never send hidden content to the client.
- All writes (POST/PUT/PATCH/DELETE) must be JSON (`requireJsonWrites` returns
  415 otherwise). The frontend `requestJson` helper in `frontend/src/data/http.ts`
  already handles this; add every new call to `frontend/src/data/api.ts`.
- Former/deleted members show as "Former member" (pattern in `ThreadCard.vue`).
- Match the existing style: comment density, naming, CSS variables in
  `frontend/src/assets/main.css` (`card`, `btn`, `chip`, `badge`, `muted`, …).

**Migrations**

- One migration per feature that changes the schema. Edit
  `prisma/schema.prisma`, then generate SQL non-interactively (`migrate dev`
  will refuse):
  ```bash
  mkdir -p prisma/migrations/<timestamp>_<name>
  npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script > prisma/migrations/<timestamp>_<name>/migration.sql
  npx prisma migrate deploy && npx prisma generate
  ```
  Timestamps must sort after `20261020090000`. Hand-edit the SQL where this
  plan asks for backfills or CHECK constraints.
- Never touch any database other than `booka_dev` and `booka_test`.

**Every feature must**

1. Add integration tests in `backend/test/integration/api.test.ts` (and unit
   tests in `backend/test/*.test.ts` for any pure function). Every feature that
   touches checkpoint-gated data needs a test proving hidden data does not leak.
2. Extend the demo data in `shared/fixtures.ts` / `backend/src/db/seed.ts` so
   the feature is visible after `npm run db:seed` (seed stays idempotent).
3. Update the API list and feature notes in `README.md`.
4. Pass the full local CI before moving on:
   ```bash
   npm run audit:prod && npm run lint && npm run typecheck && npm test && npm run build
   ```
5. Be checked in the browser against the dev server (golden path + one edge
   case), including a phone-width check (375px).

Build them in order. Feature 6 reuses the search component from feature 5.

---

## 1. Unread markers

**Goal:** the homepage card says "3 new" and new threads/replies are
highlighted when you open the discussion.

**Definition:** an item is *new* for you if it is visible to you, was written by
someone else, and was created after your last visit to that book's
discussion. Posts that become visible because you moved your checkpoint
forward are *not* counted as new (keep it time-based only).

**Schema**

- `Progress`: add `seenAt DateTime @default(now())`. The default backfills
  existing rows to the migration time, so nobody starts with a wall of "new".

**Backend**

- `services/books.ts`
  - `getDiscussion`: read the member's `progress.seenAt`, build the discussion
    as today, then set `seenAt = now()`. Return the *previous* value as
    `Discussion.lastSeenAt` (ISO string).
  - `updateProgress` and posting do not touch `seenAt`.
  - Add `newCountFor(bookId, memberId, readerIndex, seenAt)`: run the existing
    `discussionFor(...)` (so `buildVisibleFeed` stays the single source of
    truth) and count visible threads + visible replies with
    `createdAt > seenAt` and `authorId !== memberId`. Clubs are small; loading
    one book's discussion per card is fine. Leave a one-line comment saying so.
- `services/clubs.ts` `card()`: add `newPostCount` for the current book (0 if
  the member has no progress row yet).

**Types**

- `Discussion.lastSeenAt: string`
- `ClubCard.newPostCount: number`

**Frontend**

- `ClubTile.vue`: when `newPostCount > 0` show a `badge badge--accent` next to
  the club name reading "3 new".
- Club store: keep the `lastSeenAt` from the **first** discussion load of a page
  visit. Later refetches (after posting or changing progress) must not clear
  the highlights while the page is open.
- `ThreadCard.vue`: a thread created after `lastSeenAt` by someone else gets a
  small "New" chip in its header. A reply that is new gets a 3px accent left
  border on `.reply__content`. Pass `lastSeenAt` and the reader's id down as
  props.

**Tests**

- Another member posts → card shows `newPostCount: 1` → GET discussion returns
  `lastSeenAt` before the post → card now shows 0.
- A post above my checkpoint is never counted.
- My own posts are never counted.

**Out of scope:** per-thread read state, "mark all read", live updates or
polling, email or push notifications.

---

## 2. Reactions

**Goal:** tap 👍 ❤️ 😂 😮 😢 on a thread or reply.

**Decisions**

- Fixed set, in this order: `export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢'] as const`
  in a new `shared/reactions.ts`. The server rejects anything else (400).
- One reaction **per emoji** per member per item (you can 👍 *and* ❤️).
- Show counts and whether *you* reacted. Do not show who reacted.
- Reactions from members who left or deleted their account still count.

**Schema**

```prisma
model Reaction {
  id        String   @id @default(cuid())
  memberId  String
  member    Member   @relation(fields: [memberId], references: [id], onDelete: Cascade)
  threadId  String?
  thread    Thread?  @relation(fields: [threadId], references: [id], onDelete: Cascade)
  postId    String?
  post      Post?    @relation(fields: [postId], references: [id], onDelete: Cascade)
  emoji     String
  createdAt DateTime @default(now())

  @@unique([memberId, threadId, emoji])
  @@unique([memberId, postId, emoji])
  @@index([threadId])
  @@index([postId])
}
```

Add the back-relations on `Member`, `Thread` and `Post`. Hand-add to the
migration:
`ALTER TABLE "Reaction" ADD CONSTRAINT "Reaction_one_target" CHECK (("threadId" IS NULL) <> ("postId" IS NULL));`

**API**

`PUT /api/clubs/:clubId/books/:bookId/reactions`
`{ target: 'thread' | 'reply', id: string, emoji: string, active: boolean }`
→ `200 { reactions: ReactionSummary[] }` for that item.

- Idempotent: `active: true` is an upsert (catch P2002 or use `createMany` +
  `skipDuplicates`), `active: false` is `deleteMany`.
- The target must be visible to the reacting member. Use the same check as
  `createReply`: thread visible and, for replies, the reply visible. Otherwise
  respond 404 "Not found."

**Types**

- `ReactionSummary { emoji: string; count: number; mine: boolean }`
- Add `reactions: ReactionSummary[]` to `Reply`, `Thread` and `VisibleThread`.
  Include only emojis with `count > 0`, in `REACTIONS` order.
- `allThreads(bookId)` becomes `allThreads(bookId, readerId)`. It includes
  `reactions` on threads and posts and summarises them. Hidden replies are
  dropped by `buildVisibleFeed` as today, so their reactions never leave the
  server. Update `buildVisibleFeed` only as needed to pass the field through.

**Frontend**

- New `ReactionBar.vue`. It shows existing reactions as small pill buttons
  (`emoji count`; the "mine" state uses the accent background, with
  `aria-pressed`), then a "+" button that toggles an inline row of the five
  emojis. Clicking calls the API and replaces that item's reactions with the
  response. Disable the bar while the request is in flight; no optimistic
  updates.
- Use it under the thread body and under each reply body in `ThreadCard.vue`.

**Tests:** add / remove / idempotent repeat; invalid emoji is 400; reacting to a
hidden thread or reply is 404; a hidden reply's reactions are not in the
discussion payload; `mine` is per reader.

**Out of scope:** custom emoji, a list of who reacted, reaction notifications,
reactions on reviews or suggestions.

---

## 3. Reading pace (target finish date)

**Goal:** the owner sets a finish date. Each member sees whether they're on
track and what pace they need.

**Schema:** `Book.targetDate DateTime? @db.Date`.

**API**

- `NewBookInput.targetDate?: string | null` (`YYYY-MM-DD`). Accepted when
  creating a club and when starting a book.
- `PATCH /api/clubs/:clubId/books/:bookId` `{ targetDate: string | null }` →
  204. Owner only, any book of the club.
- Validation (`validateTargetDate` in `shared/validation.ts`): a real calendar
  date in `YYYY-MM-DD` form, not before the book's start date, and at most 2
  years after it. On create, compare against today.
- Serialise as the date string `YYYY-MM-DD` (`toISOString().slice(0, 10)`).

**Types:** add `targetDate: string | null` to `Book`, so it flows to
`BookSummary`, `ClubCard.currentBook` and `InvitePreview.currentBook`. Fill it
everywhere those are built.

**Pace logic** (pure; new file `shared/pace.ts`; computed on the client using
the viewer's local "today")

```ts
export function readingPace(input: {
  startedAt: string        // ISO
  targetDate: string       // YYYY-MM-DD
  checkpointIndex: number
  checkpointCount: number
  today: string            // YYYY-MM-DD, local
  pageCount?: number | null // from feature 5; ignore until it exists
}): {
  status: 'finished' | 'ahead' | 'on-track' | 'behind' | 'overdue'
  daysLeft: number          // >= 0
  checkpointsLeft: number
  checkpointsBehind: number // > 0 only when behind
  pagesPerDay: number | null
}
```

- Work in whole days. Parse both dates as UTC midnight so the day count does
  not depend on DST.
- `done = checkpointIndex / (checkpointCount - 1)` (the last checkpoint means
  finished).
  `expected = clamp(elapsedDays / totalDays, 0, 1)`.
  `step = 1 / (checkpointCount - 1)`.
- Status:
  - `finished` if at the last checkpoint;
  - else `overdue` if today is after `targetDate`;
  - else `ahead` if `done >= expected + step`;
  - else `behind` if `done < expected - step`, with
    `checkpointsBehind = floor((expected - done) / step)`;
  - else `on-track`.
- `pagesPerDay`: when `pageCount` is set,
  `ceil(pageCount * (1 - done) / max(daysLeft, 1))`.

**Frontend**

- `BookProgress.vue` (book page sidebar), under "Your checkpoint", when
  `targetDate` is set, show one line:
  - "Finish by Nov 30 · 12 days left · On track"; or
  - "About 2 checkpoints behind"; or
  - "Finished 🎉"; or
  - "Past the finish date".
  Add "≈ 18 pages a day" when known. Give the status word a colour: accent for
  ahead / on track, `--veil` for behind.
- `ClubTile.vue`: the same status in short form ("On track · 12 days left").
- `BookSetupForm.vue`: an optional "Finish by" `<input type="date">`.
- `ClubSettingsView.vue` (owner): in the current-book section, a "Finish by"
  date input with Save and Clear buttons, calling the PATCH.

**Tests:** unit tests for `readingPace`, covering each status, day 0, the last
day, a 2-checkpoint book and pages per day. Integration tests: owner sets and
clears the date; a non-owner gets 403; an invalid date or one before the start
gets 400; `targetDate` appears on the card.

**Out of scope:** per-member targets, reminders, pace charts, other members'
pace.

---

## 4. Ratings and reviews

**Goal:** when you finish a book, rate it 1–5 stars with an optional short
review. Review text unlocks only for members who have finished.

**Decisions**

- You can write or edit a review only while your progress is at the **last
  checkpoint**. Otherwise respond 403 "Finish the book to review it."
- Review **text** is treated as stamped at the last checkpoint. Use
  `isVisibleAt(lastIndex, readerIndex)` to decide whether the reader sees
  other members' reviews. You always see your own.
- Average and count are visible to every member; star averages aren't
  spoilers.
- One review per member per book. Saving again overwrites it. Deleting it is
  allowed.
- Reviews by former members stay ("Former member").

**Schema**

```prisma
model Review {
  memberId  String
  member    Member   @relation(fields: [memberId], references: [id], onDelete: Cascade)
  bookId    String
  book      Book     @relation(fields: [bookId], references: [id], onDelete: Cascade)
  rating    Int      // 1-5
  body      String   @default("") // up to LIMITS.reviewMax
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@id([memberId, bookId])
}
```

Add a CHECK constraint `rating BETWEEN 1 AND 5` in the migration. Add
`LIMITS.reviewMax = 1000`.

**API**

- `PUT /api/clubs/:clubId/books/:bookId/review` `{ rating: number, body: string }`
  → 200 with the new `BookReviews`.
- `DELETE /api/clubs/:clubId/books/:bookId/review` → 200 with the new
  `BookReviews`.
- Validation: `validateReviewInput` (integer rating 1–5; body trimmed, at most
  `reviewMax`).

**Types**

```ts
interface ReviewItem { memberId: string; rating: number; body: string; updatedAt: string }
interface BookReviews {
  average: number | null  // one decimal
  count: number
  mine: ReviewItem | null
  /** Other members' reviews. Empty unless the reader has finished the book. */
  others: ReviewItem[]
  canReview: boolean      // reader is at the last checkpoint
}
```

- Add `reviews: BookReviews` to `BookOverview`.
- `ProgressResult` also returns `reviews`, because moving to or from the last
  checkpoint changes them.
- Add `myRating: number | null` to `HistoryEntry`.

**Frontend**

- New `ReviewsCard.vue` in the book page sidebar, under `BookProgress`.
  - Header: "★ 4.3 · 3 reviews", or "No reviews yet".
  - Not finished: "Finish the book to rate it and read the reviews."
  - Finished: a star picker (5 radio buttons styled as stars, keyboard
    accessible), an optional textarea and Save; then your review with Edit and
    Delete, then others' reviews with name, stars and text.
- `AccountView.vue` history: show "★ 4" when `myRating` is set.

**Tests:**
- Review before finishing is 403.
- Finish, review, then overwrite.
- A not-finished member gets `others: []`, but the right `average` and `count`.
- A finished member sees others.
- Moving back from the last checkpoint hides others again and sets
  `canReview: false`, but keeps `mine`.
- A rating outside 1–5 is 400.
- Delete works.

**Out of scope:** reviews visible outside the club, likes or replies on
reviews, half stars, sorting options.

---

## 5. Book lookup with covers (Open Library)

**Goal:** when creating a club or starting a book, search by title/author and
pick a result to fill in the title, author, cover and page count.

**Decisions**

- Proxy through the backend (not the browser), so `connect-src` stays `'self'`,
  the endpoint is rate-limited, and tests can stub it.
- Store only the Open Library **cover id** (an integer). Build the image URL on
  the client: `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` (use `-S`
  for thumbnails in results). Never store arbitrary URLs.
- No caching and no API key.

**Schema:** `Book.coverId Int?`, `Book.pageCount Int?`.

**Backend**

- New `backend/src/services/bookSearch.ts`:
  `createBookSearch(fetchFn = fetch)` returns
  `search(q): Promise<BookSearchResult[]>`.
  - Calls
    `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=8&fields=title,author_name,cover_i,number_of_pages_median,first_publish_year`.
  - Options: `signal: AbortSignal.timeout(5000)` and header
    `User-Agent: Booka (${config.appUrl})`.
  - Maps each result to `{ title, author: author_name?.[0] ?? '', coverId: cover_i ?? null, pageCount: number_of_pages_median ?? null, year: first_publish_year ?? null }`.
  - Truncates title and author to `LIMITS`.
- Inject it via `createApp(config, deps: { mailer?, bookSearch? })`, as with
  the mailer; tests pass a stub.
- `GET /api/book-search?q=…` (signed in) → `{ results: BookSearchResult[] }`.
  - `q` is trimmed, 2–100 characters, otherwise 400.
  - Any upstream failure or timeout → 502 "Book search is unavailable right
    now. You can still type the details in." Log it as a warning.
- Rate limiter `bookSearch` in `security.ts`: 60 per 15 minutes per IP.
- CSP `imgSrc`: add `https://covers.openlibrary.org`. Cover requests may
  redirect to `*.archive.org`. Check in the browser whether images load and
  whether the console shows CSP violations, and add only the host(s) that turn
  out to be needed.
- `NewBookInput` gains `coverId?: number | null` and
  `pageCount?: number | null`. Validate both as positive integers, with
  `pageCount <= 10000`.
- Return `coverId` and `pageCount` on `Book`.

**Shared**

- `shared/checkpoints.ts`: add `suggestCheckpointsByPages(pageCount, pagesPerCheckpoint = 50)`.
  - Returns `Pages 1-50`, `Pages 51-100`, …, then `Ending`.
  - Caps at `LIMITS.checkpointsMax` by growing the page step.
  - Unit test it.

**Frontend**

- New `BookSearch.vue` (reused by feature 6).
  - A search input, debounced 350 ms, minimum 2 characters.
  - A results list: thumbnail (or the existing gradient placeholder), title,
    author, year.
  - Selecting a result emits it. Show the 502 message inline.
  - Ignore stale responses: keep only the latest request.
- `BookSetupForm.vue`: put `BookSearch` at the top. Picking a result fills in
  `title`, `author`, `coverId` and `pageCount`; the fields stay editable. Show
  the chosen cover with a "Remove cover" link.
- When `pageCount` is known, offer a toggle "Split by: Chapters | Pages", with
  pages per checkpoint 25 / 50 / 100. It uses the same "edited by hand →
  confirm before regenerating" behaviour.
- Covers: in `ClubTile.vue` and `BookProgress.vue`, when `coverId` is set, show
  `<img loading="lazy" alt="">` in place of the gradient. Fall back to the
  gradient on `@error`.
- Feature 3: pass `pageCount` into `readingPace`.

**Tests:**
- Search with a stub returns mapped results.
- A short `q` is 400.
- The stub throwing gives 502.
- `coverId` and `pageCount` round-trip on create and start book.
- A negative or non-integer `coverId` is 400.
- No test may hit the real network.

**Out of scope:** ISBN scanning, descriptions or subjects, caching, editing a
book's metadata after creation, other providers.

---

## 6. Next-book voting

**Goal:** members suggest books and vote. The owner starts the winner with one
click.

**Decisions**

- One always-open "Up next" list per club; no rounds or deadlines.
- Approval voting: vote for as many suggestions as you like, one vote each.
  Sort by votes (descending), then oldest first.
- Any member can suggest. The suggester or the owner can delete. No editing.
- At most 30 suggestions per club → 409 "The list is full. Remove a few
  first." A duplicate (same title and author, case-insensitive, in the same
  club) → 409 "Already suggested. Vote for it instead."
- When a member leaves or is removed, delete their votes in that club (one
  `deleteMany` in `leave` and `removeMember`). Their suggestions stay, shown
  as "Former member".
- Starting a book from a suggestion deletes that suggestion in the same
  transaction.

**Schema**

```prisma
model Suggestion {
  id          String   @id @default(cuid())
  clubId      String
  club        Club     @relation(fields: [clubId], references: [id], onDelete: Cascade)
  memberId    String
  member      Member   @relation(fields: [memberId], references: [id])
  title       String
  author      String
  coverId     Int?
  pageCount   Int?
  note        String   @default("") // up to LIMITS.suggestionNoteMax (280)
  createdAt   DateTime @default(now())
  votes       Vote[]

  @@index([clubId])
}

model Vote {
  suggestionId String
  suggestion   Suggestion @relation(fields: [suggestionId], references: [id], onDelete: Cascade)
  memberId     String
  member       Member     @relation(fields: [memberId], references: [id], onDelete: Cascade)

  @@id([suggestionId, memberId])
}
```

**API** (members only; all under `/api/clubs/:clubId`; keep it in a new
`services/suggestions.ts` and `routes/suggestions.ts`)

- `GET /suggestions` → `{ suggestions: SuggestionItem[] }`
- `POST /suggestions` `{ title, author, coverId?, pageCount?, note? }` → 201
  `SuggestionItem`
- `PUT /suggestions/:suggestionId/vote` `{ voted: boolean }` → 200
  `SuggestionItem` (idempotent)
- `DELETE /suggestions/:suggestionId` → 204 (the suggester or the owner,
  otherwise 403)
- `POST /books` (start book, already exists): accepts an optional
  `suggestionId`. If it belongs to the club, delete it in the same transaction.

```ts
interface SuggestionItem {
  id: string; title: string; author: string
  coverId: number | null; pageCount: number | null; note: string
  suggestedBy: { id: string; name: string } | null // null = former member
  voteCount: number; votedByMe: boolean; canDelete: boolean
  createdAt: string
}
```

Validation reuses the title and author rules from `validateBookInput` (extract
a small `validateTitleAuthor` helper rather than duplicating).

**Frontend**

- New route `/clubs/:clubId/next` (`name: 'club-next'`) → `NextBooksView.vue`.
  Link to it from the club page header as "Up next" (next to Club settings).
- The view lists suggestions as cards with: cover, title, author, note, "Suggested
  by Maya", a vote toggle button ("▲ 3", pressed when `votedByMe`), and Delete
  when `canDelete`.
- Owners also get a "Start this book" button, which goes to
  `new-book?suggestion=<id>`.
- Below the list, a "Suggest a book" form: `BookSearch` from feature 5, title
  and author fields, an optional note, and Submit.
- `NewBookView.vue`: when `?suggestion=` is present, load the suggestions,
  prefill title, author, coverId and pageCount, and send `suggestionId` with
  `startBook`.

**Tests:**
- Suggest, vote, unvote (idempotent), with the right sort order.
- A duplicate is 409; the cap is 409.
- A non-suggester, non-owner delete is 403.
- A non-member is 404.
- Leaving removes your votes.
- Starting a book with `suggestionId` removes the suggestion; another club's
  suggestion id is ignored or 404.

**Out of scope:** voting deadlines, ranked choice, comments on suggestions,
notifications, editing suggestions.

---

## 7. Meetings with a calendar invite

**Goal:** the owner schedules meetings for a book ("discuss up to Chapters
5-6"). Everyone sees the next one and can add it to their calendar.

**Decisions**

- Several meetings per book are allowed. The UI emphasises the next upcoming
  one; past meetings are listed faded.
- Owner only: create and delete (no editing; delete and recreate).
- Store `startsAt` in UTC. The browser converts its `datetime-local` value with
  `new Date(value).toISOString()`; display uses the viewer's local time.
- The calendar file is served by the backend (a real URL works on iOS, unlike
  blob downloads).

**Schema**

```prisma
model Meeting {
  id              String      @id @default(cuid())
  bookId          String
  book            Book        @relation(fields: [bookId], references: [id], onDelete: Cascade)
  checkpointId    String?     // "discuss up to"
  checkpoint      Checkpoint? @relation(fields: [checkpointId], references: [id], onDelete: SetNull)
  startsAt        DateTime
  durationMinutes Int         @default(60) // 30, 60, 90 or 120
  location        String      @default("") // free text, may be a video link; up to 200
  createdAt       DateTime    @default(now())

  @@index([bookId, startsAt])
}
```

**API** (under `/api/clubs/:clubId/books/:bookId`)

- `POST /meetings` (owner)
  `{ startsAt: ISO string, durationMinutes, location, checkpointIndex: number | null }`
  → 201 `MeetingItem`.
  - `startsAt` must parse and be in the future (allow up to 1 hour in the past
    for clock skew), and at most 2 years ahead.
  - `durationMinutes` must be one of 30, 60, 90 or 120.
  - `checkpointIndex` must be valid for the book.
- `DELETE /meetings/:meetingId` (owner) → 204.
- `GET /meetings/:meetingId/calendar.ics` (members) → `text/calendar; charset=utf-8`
  with `Content-Disposition: attachment; filename="booka-meeting.ics"`.
- Add `meetings: MeetingItem[]` (ascending `startsAt`) to `BookOverview`.
- Add `nextMeeting: MeetingItem | null` (the next upcoming one in the current
  book) to `ClubCard`.

```ts
interface MeetingItem {
  id: string; startsAt: string; durationMinutes: number
  location: string; checkpointLabel: string | null
}
```

Checkpoint labels are already visible to every member, so they are not
spoilers.

**Calendar file** (pure function `buildIcs()` in `backend/src/calendar.ts`, with
unit tests)

- Use CRLF line endings, `VERSION:2.0` and `PRODID:-//Booka//EN`, and one
  `VEVENT` containing:
  - `UID:<meetingId>@booka`;
  - `DTSTAMP`, `DTSTART` and `DTEND` in UTC `YYYYMMDDTHHMMSSZ` form;
  - `SUMMARY:<club name>: <book title>`;
  - `LOCATION` (when set);
  - `DESCRIPTION`, which is "Discussing up to <label>." when set, plus
    `<appUrl>/clubs/<clubId>`.
- Escape `\`, `;`, `,` and newlines (RFC 5545 §3.3.11). Fold lines longer than
  75 octets.

**Frontend**

- New `MeetingsCard.vue` in the book page sidebar (under `ReviewsCard`).
  - The next meeting in bold: "Thu, Oct 30 · 7:00 PM", the location, and
    "Discussing up to Chapters 5-6".
  - An "Add to calendar" link: a plain `<a href>` to the `.ics` URL with the
    `download` attribute.
  - Past meetings are listed faded, and the owner gets a Delete button on each.
- Owner: a "Schedule a meeting" disclosure containing a `datetime-local`
  input, a duration select, a location input, a "Discuss up to" select (the
  book's checkpoints plus "—") and Save. `BookOverview` needs an `isOwner`
  flag for this; add it.
- `ClubTile.vue`: "Next meeting: Thu, Oct 30, 7:00 PM" when `nextMeeting` is
  set. Add a `formatMeeting` helper to `frontend/src/format.ts`.

**Tests:**
- Owner creates, a member sees it in the overview and on the card, the owner
  deletes it.
- A non-owner create is 403.
- A past date, a bad duration or a bad checkpoint index is 400.
- `.ics` returns the right content type and contains `DTSTART:` and an escaped
  location.
- A non-member gets 404 for the `.ics`.
- Unit tests: escaping, folding and UTC formatting.

**Out of scope:** RSVPs, reminders or emails, recurring meetings, time-zone
pickers, calendar subscriptions or feeds, editing meetings.

---

## Definition of done (all seven)

- Full local CI is green (command in §0), and `npm run db:verify` passes after
  `npm run db:seed`.
- Every migration applies cleanly on a fresh database:
  `npx prisma migrate reset --force` against `booka_dev` only, then seed.
- The README API list and features are updated, and `.env.example` is unchanged
  (no new env vars are needed).
- No new runtime dependencies.
- Browser check: no CSP violations in the console on any page, and layouts
  hold at 375px wide.
