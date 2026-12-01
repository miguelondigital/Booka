# Booka: spoiler-safe book club

Book clubs lose members to pace mismatch. A reader who falls behind skips the discussion to
avoid spoilers, and may quietly drop out. Booka ties what you can see in the discussion to your
**reading checkpoint**, so an uneven reading pace is normal.

Members sign in, join clubs by invite, record where they are in each club's book, and talk in
threads. A thread or reply is only ever sent to members who have reached its checkpoint. The
server enforces this; the browser never receives hidden content.

## Quick start

Requires Node `^22.18` or `>=24.12` and PostgreSQL.

```bash
npm install
cp .env.example .env        # set DATABASE_URL (and DEMO_PASSWORD for demo logins)
npm run db:migrate          # apply migrations
npm run db:seed             # demo clubs, books, members and discussion
npm run dev
```

Open http://localhost:5173. Vite serves the Vue app on port 5173 and proxies `/api` to Express
on port 3000.

In development, emails (sign-up confirmation, password reset) are printed in the terminal running
`npm run dev` instead of being sent, so you can open the links from there.

**Demo data.** The seed creates two clubs with fictional books:

| Club | Owner | Members | Books |
| --- | --- | --- | --- |
| Thursday Night Readers (invite `SALTORCH01`) | Riley | Maya, Jordan, Riley | *The Salt Orchard* |
| Harbour Lights Book Circle (invite `HARBOUR001`) | Maya | Maya, Riley, Sam | *Winter at Harrow Fen* (current), *The Glass Cartographer* (past) |

If `DEMO_PASSWORD` is set when you seed, `maya@`, `jordan@`, `riley@` and `sam@example.com` can
sign in with it. Maya is in both clubs, so her homepage shows two. Riley stopped partway through
the past book, so that book still hides its ending from Riley.

You can also **create an account**. New accounts start with an empty homepage: create a club or
join one with an invite code.

## Features

- **Landing page:** signed-out visitors at `/` see what Booka is, with "Create an account" and
  "Sign in". Signed-in members see the homepage instead.
- **Homepage:** a card for every club you're in, showing the current book, your checkpoint, and
  where your club-mates are on a progress track. From here you can create a club or join one with
  an invite code or link.
- **Creating a club:** any signed-in user can create one and becomes its owner. Enter the book's
  title, author and chapter count. Booka suggests checkpoints (`shared/checkpoints.ts`, for
  example every 2 chapters plus "Ending"), which you can rename, add to, or remove before saving.
- **Invites:** each club has one invite link (`/join/CODE`) and code. Any member can see and
  share it; only the owner can reset it, which stops old links working. Opening a link while
  signed out sends you to sign in, then back to the invite.
- **Explore** (`/explore`): owners can list a club in club settings (off by default; needs a
  genre from `shared/genres.ts`). Signed-in members browse listed clubs, newest 50 first, filter by
  genre, and join without an invite. Cards show only the name, genre, current book (title and
  cover) and member count, never discussion or progress. Blocked members don't see the club and
  can't join from Explore.
- **Books and history:** a club reads one book at a time. The owner starts the next book, and
  everyone begins at its first checkpoint. Past books stay in the book switcher and remain open:
  you can keep posting and updating progress, and filtering still uses your progress in that book.
- **Owner tools** (club settings): start the next book, reset the invite, remove members, rename
  the club, delete it, and hand ownership to another member.
  - Removed members are blocked from rejoining until the owner unblocks them.
  - The owner must hand over ownership before leaving. If they're the only member, leaving
    deletes the club.
- **Account page:** edit your name. Change your email, which needs your current password. See your
  reading history across all clubs, and delete your account.
  - Deleting your account requires your password.
  - Clubs you own with other members must get a new owner first.
  - Clubs where you're the only member are deleted.
  - Your posts stay, shown as "Former member". The account is anonymised, not removed.
- **Leaving a club** keeps your posts and your progress, so rejoining restores it.
- **Unread markers:** a club card shows "3 new" for posts by others in the current book since you
  last opened its discussion. New threads get a "New" chip and new replies an accent edge. Only
  posts you can see are counted, and only by time: older posts revealed by moving forward aren't
  "new".
- **Reactions:** 👍 ❤️ 😂 😮 😢 on threads and replies (`shared/reactions.ts`), one of each per
  member. Shown as counts plus whether you reacted. You can only react to what you can see, and a
  hidden reply's reactions are never sent.
- **Reading pace:** the owner can set a finish-by date (when creating the book, or in club
  settings). Each member sees "On track", "About 2 checkpoints behind", "Finished 🎉" and so on,
  days left, and pages a day when the page count is known (`shared/pace.ts`, worked out in the
  browser from your local date).
- **Ratings and reviews:** at a book's last checkpoint you can rate it 1–5 stars with an optional
  review. Everyone sees the average and count. Review text unlocks only for members who have
  finished, using the same visibility rule (reviews count as written at the last checkpoint).
  Your rating shows in your reading history.
- **Book lookup:** when creating a club, starting a book or suggesting one, search Open Library to
  fill in the title, author, cover and page count. The server proxies the search (5 s timeout,
  rate-limited) and only the numeric cover id is stored. With a page count, checkpoints can be
  split by pages instead of chapters.
- **Up next (voting):** members suggest books for the next read and vote for as many as they like
  (most votes first, then oldest). The suggester or owner can remove one; there's a cap of 30 per
  club. The owner can start a suggestion as the next book, which removes it from the list. Leaving
  a club removes your votes.
- **Meetings:** the owner schedules meetings for a book (date and time, length, place, and the
  checkpoint to discuss up to). Members see the next one on the club card and book page, and
  "Add to calendar" downloads an `.ics` file. Times are stored in UTC and shown in your time zone.

## The visibility rule

```
post.checkpointIndex <= currentMember.checkpointIndex
```

The rule applies to threads and replies alike. It lives in one place,
[`shared/visibility.ts`](shared/visibility.ts):

- `isVisibleAt(itemIndex, readerIndex)` is the comparison itself.
- `buildVisibleFeed(threads, readerIndex)` returns visible threads with only their visible
  replies, plus a `hiddenReplyCount`.

**Enforcement is on the server.** Every endpoint that returns discussion
(`GET …/discussion`, and `PUT …/progress`, which returns the new discussion) goes through
[`backend/src/services/books.ts`](backend/src/services/books.ts). That service loads the book's
threads and returns only `buildVisibleFeed(threads, member's stored checkpoint in that book)`. The
same applies to current and past books:

- Threads beyond your checkpoint are never sent.
- Hidden replies are sent only as a count. The UI shows "Some replies are hidden until you reach
  a later checkpoint." with that number. No body, author, id, or timestamp is sent, and thread
  ordering uses visible activity only.
- Replying to a thread beyond your checkpoint returns `404`, as if it didn't exist.

**Stamping:** a new thread or reply's checkpoint always comes from the author's progress stored
in the database. The API reads only `title` and `body`, so any checkpoint the client sends is
ignored.

## Accounts and security

**Accounts**

- Passwords are hashed with scrypt using `node:crypto`. Each hash is salted and stores its own
  parameters.
- **Email verification:** sign-up emails a confirmation link (valid 24 hours). Until it's
  clicked, a banner asks the member to confirm, with a "Resend link" button. Unverified members
  can still use the app.
- **Sign in with Google** (when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set): the
  standard OAuth code flow, with a `state` cookie against forged callbacks. Google's verified
  email decides the account: an existing account with that email is used, otherwise a new,
  verified, passwordless one is created. If the existing account had never confirmed its email,
  its password, sessions and pending email links are dropped, so whoever created it with someone
  else's address loses access. Google-only members can add a password with "Forgot your
  password?".
- **Password reset:** "Forgot your password?" emails a single-use link (valid 1 hour).
  - The request always answers the same, whether or not the email has an account. The email is
    sent in the background, so response time doesn't reveal it either.
  - Resetting ends every existing session, signs you in on the device that reset, and counts as
    email verification.
- **Change password** (account page) needs the current password. It signs out your other devices
  and emails you a notice.
- **Change email** needs the current password. The new address gets a confirmation link, and the
  sign-in email only switches once it's clicked. The old address is then notified.
- **Sign out of all devices** (account page) deletes every session for the account.
- Email links are stored as SHA-256 hashes, are single-use (claimed with a conditional update),
  and expire.
- The reset and verify pages remove the token from the address bar as soon as they've read it.
- Email goes through **Resend** or **Postmark** over HTTPS (`backend/src/email/`). With
  `EMAIL_PROVIDER=console`, emails are logged instead of sent:
  - in development the full text is logged, so you can click the links;
  - in production only the recipient and subject are logged.

**Sessions**

- Signing in sets an `HttpOnly`, `SameSite=Lax` cookie, which is also `Secure` in production. It
  holds a random 256-bit token; only the token's SHA-256 hash is stored.
- Sessions expire after `SESSION_TTL_DAYS` (default 30). Sign-out deletes the session on the
  server.

**Protections**

- **Rate limits** (`backend/src/security.ts`, in memory per server instance):

  | What | Limit |
  | --- | --- |
  | Sign-in, per IP | 30 per 15 min |
  | Failed sign-ins, per targeted email | 10 per 15 min |
  | Sign-ups, per IP | 10 per hour |
  | Password-reset requests | 10 per hour per IP, 3 per hour per email |
  | Email-link submissions | 30 per 15 min |
  | Actions that send email | 10 per hour |
  | Password confirmations | 10 failures per 15 min |
  | Invite previews and joins | 60 per 15 min |
  | Overall API | 1,500 per 15 min |

  The per-email sign-in limit works the same for emails that don't have an account, so it can't
  be used to discover which do. Over-limit requests get `429` with a friendly message.
- A wrong password and an unknown email get the same response, after the same hashing work.
- **Security headers** (Helmet):
  - a strict Content-Security-Policy: scripts, styles and API from the site itself only (plus the
    Sentry host when browser error reporting is on), and `frame-ancestors 'none'`. Images may
    also come from Open Library's cover host and `archive.org`, where older covers redirect;
  - `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and no `X-Powered-By`;
  - HSTS (1 year) and `upgrade-insecure-requests` in production.
- **CSRF:** writes must be `application/json` (otherwise `415`). Cross-site forms can't send JSON
  without a CORS preflight, and the cookie is `SameSite=Lax`.
- API responses are `Cache-Control: no-store`.
- **Membership:** every club and book endpoint checks that you belong to the club. Other clubs
  return `404`, so club ids can't be probed. Owner-only actions return `403` for members.
- **Dependencies:** `npm run audit:prod` audits what ships (fails on high severity), and CI runs
  it. Keep it clean with plain `npm audit fix`, never `--force`, which can downgrade tooling.

## Tests

```bash
npm test
```

- **Unit tests** (always run): the visibility acceptance matrix (`backend/test/visibility.test.ts`),
  password hashing, reading pace, page-based checkpoints, calendar files and the new validation
  rules (`backend/test/features.test.ts`), and the client store
  (`frontend/src/__tests__/clubStore.spec.ts`).
- **API integration tests** (`backend/test/integration/`) run when
  `TEST_DATABASE_URL` is set, for example in `.env`. It must point to a **separate, disposable**
  database: each run migrates it, wipes it, and seeds it. The suite refuses to run if
  `TEST_DATABASE_URL` equals `DATABASE_URL`.

| Acceptance test | Covered by (integration test, real HTTP + PostgreSQL) |
| --- | --- |
| Member at checkpoint 1 can't see checkpoints 2–5 | the response JSON contains no later titles, bodies, or ids |
| Member at checkpoint 3 sees 0–3 | exact set of checkpoint indexes returned |
| Member at checkpoint 5 sees everything | every seeded thread and reply is returned |
| New post uses the author's checkpoint | a client-sent `checkpointIndex: 5` is ignored, and the post is stamped 1 |
| Hidden replies are a count only | `hiddenReplyCount` is returned, the reply is not |
| Progress change updates the feed | `PUT /progress` returns the newly visible discussion |
| Past books keep filtering | Riley, partway through the past book, doesn't receive its ending |

The suites also cover:

- sign-up, sign-in and sign-out, the homepage cards, and creating clubs;
- invites, resetting the invite, and blocking removed members;
- the owner tools, starting the next book, ownership transfer, and leaving;
- account edits and deletion, and parallel first visits to a book;
- email verification (single use, expiry, hashed storage) and password reset (no enumeration,
  ends all sessions);
- password change, sign-out everywhere, and confirmed email changes;
- security headers and request ids;
- rate limits and production cookie and HSTS settings (`limits.test.ts`);
- config validation and HTML escaping in emails;
- unread counts, reactions, finish dates, reviews, book search (with a stubbed Open Library, never
  the network), suggestions and votes, and meetings with their `.ics` files (`features.test.ts`),
  including that hidden posts, reactions and review text never leak.

`npm run db:verify` runs a similar check against your dev database. It calls the same service
the API uses, for every member of every book in every club.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `NODE_ENV` | production | `production`: Secure cookies, HSTS, JSON logs |
| `APP_URL` | production* | Public origin used in emailed links. *Falls back to Render's `RENDER_EXTERNAL_URL`; set it for a custom domain. |
| `EMAIL_PROVIDER` | for real email | `resend`, `postmark`, or `console` (default: log only) |
| `EMAIL_API_KEY` | with a provider | Resend API key / Postmark server token |
| `EMAIL_FROM` | with a provider | Sender, e.g. `Booka <no-reply@yourdomain.com>`, on a domain verified with the provider |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | "Continue with Google". Redirect URI: `<APP_URL>/api/auth/google/callback` |
| `SENTRY_DSN` | no | Server error tracking |
| `VITE_SENTRY_DSN` | no | Browser error tracking (read at build time) |
| `DEMO_PASSWORD` | no | Password `db:seed` gives the demo accounts. If unset, they can't sign in. |
| `TEST_DATABASE_URL` | no | Disposable database for the API integration tests |
| `SESSION_TTL_DAYS` | no (30) | How long a sign-in lasts |
| `LOG_FORMAT`, `LOG_LEVEL` | no | `json`/`pretty`; `debug`/`info`/`warn`/`error`/`silent` |
| `RATE_LIMITS` | no | `off` disables rate limiting (only for load tests) |
| `PORT` | no (3000) | Express port. Render sets it automatically. |

Commit `.env.example` only. Never commit `.env`, a real `DATABASE_URL`, or API keys.

## Database

The schema is in [`prisma/schema.prisma`](prisma/schema.prisma): `Club`, `Book`, `Checkpoint`,
`Member` (an account), `Session`, `EmailToken`, `Membership`, `ClubBlock`, `Progress`, `Thread`,
`Post` (a reply), `Reaction`, `Review`, `Suggestion`, `Vote` and `Meeting`.

- A Club has an owner (`ownerId`), a unique `inviteCode`, and many Books. The **current book** is
  the one started most recently (`startedAt`).
- A Book has many Checkpoints, with `@@unique([bookId, index])`.
- Member to Club goes through `Membership`. `ClubBlock` lists removed members who can't rejoin.
- Member to Book goes through `Progress`: the member's checkpoint in that book, kept when they
  leave.
- A Thread belongs to a Book and a Checkpoint. A Post belongs to a Thread and a Checkpoint.
- `Progress.seenAt` is when the member last opened that book's discussion (unread markers).
- A Book can have a `targetDate` (finish by), an Open Library `coverId` and a `pageCount`.
- A Reaction belongs to exactly one Thread or Post (a CHECK constraint), unique per member and
  emoji. A Review is one per member and book, rated 1–5 (CHECK constraint).
- Suggestions and their Votes belong to a Club; Meetings belong to a Book, optionally to the
  Checkpoint they discuss.
- Deleted accounts are anonymised (`deletedAt`, name "Former member", placeholder email, no
  password), so their posts keep conversations intact.

| Script | What it does |
| --- | --- |
| `npm run db:migrate` | `prisma migrate dev`: apply and create migrations in development |
| `npm run db:deploy` | `prisma migrate deploy`: apply committed migrations (production) |
| `npm run db:seed` | Idempotent seed. Re-running restores the demo records, including the demo members' progress. Accounts and posts created in the app are kept. |
| `npm run db:verify` | Connectivity, migrations, seed, and a no-leak check of every member's discussion |

The migrations upgrade existing databases in place:

- `accounts_and_sessions` gives existing members a placeholder `@members.invalid` email and no
  password.
- `multi_club` turns each club's active book into its first book, makes the earliest member the
  owner, generates an invite code, and moves threads onto their book.
- `email_verification` adds `emailVerifiedAt` and single-use `EmailToken` links. Existing
  accounts start unverified and are asked to confirm.
- `unread_markers` adds `Progress.seenAt`, set to the migration time for existing rows so nobody
  starts with everything marked new.
- `reactions`, `reading_pace`, `reviews`, `book_lookup`, `suggestions` and `meetings` only add
  tables and nullable columns.

## API

All endpoints are under `/api` and use JSON; writes must send `application/json`, including
`DELETE` (send `{}`). Everything except health and sign-in/sign-up needs a session.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health`, `/health/db` | Server is running / PostgreSQL answers within 3 s |
| POST | `/auth/signup`, `/auth/login`, `/auth/logout` | Accounts and sessions |
| POST | `/auth/logout-all` | End every session of the account |
| GET | `/auth/options` | `{ google }`: whether "Continue with Google" is set up |
| GET | `/auth/google` | `?redirect=/path`: starts Google sign-in (browser navigation, not JSON) |
| GET | `/auth/google/callback` | Google returns here; signs in and redirects (to `/login?error=google` on failure) |
| GET | `/auth/me` | The signed-in account, incl. `emailVerified` (`401` if none) |
| POST | `/auth/verify-email` | `{ token }` from the emailed link |
| POST | `/auth/verify-email/resend` | Send a new confirmation link |
| POST | `/auth/password/forgot` | `{ email }`: always `204` |
| POST | `/auth/password/reset` | `{ token, password }`: sets it, ends all sessions, signs in |
| GET | `/account` | Account, pending email change, reading history, clubs you own |
| PATCH | `/account` | `{ name }` |
| PUT | `/account/email` | `{ email, password }`: emails a confirmation link to the new address |
| PUT | `/account/password` | `{ currentPassword, newPassword }`: other devices are signed out |
| DELETE | `/account` | `{ password }`: anonymise the account (`409` if you own clubs with members) |
| GET | `/clubs` | Homepage cards for your clubs |
| POST | `/clubs` | `{ name, genre?, book: { title, author, checkpoints[], targetDate?, coverId?, pageCount? } }`: create a club |
| GET | `/clubs/:clubId` | Club detail: books (newest first), members, invite code, blocks (owner) |
| PATCH / DELETE | `/clubs/:clubId` | Rename / delete (owner) |
| POST | `/clubs/:clubId/invite/reset` | New invite code (owner) |
| POST | `/clubs/:clubId/books` | Same book fields, plus optional `suggestionId` (removed from Up next): start the next book (owner) |
| POST | `/clubs/:clubId/leave` | Leave (`409` for an owner with other members) |
| POST | `/clubs/:clubId/owner` | `{ memberId }`: hand over ownership (owner) |
| DELETE | `/clubs/:clubId/members/:memberId` | Remove and block a member (owner) |
| DELETE | `/clubs/:clubId/blocks/:memberId` | Lift a block (owner) |
| PUT | `/clubs/:clubId/listing` | `{ listed, genre }`: show on Explore (owner; listing needs a genre) |
| GET | `/explore` | `?genre=`: listed clubs, newest 50 first |
| POST | `/explore/:clubId/join` | Join a listed club (`404` if not listed, `403` if blocked); idempotent |
| GET | `/invites/:code` | Preview: club, current book, member count, already a member, blocked |
| POST | `/invites/:code/join` | Join (`403` if blocked); idempotent |
| GET | `/clubs/:clubId/books/:bookId` | Book, checkpoints, members' progress, `me`, `isOwner`, reviews, meetings |
| PATCH | `/clubs/:clubId/books/:bookId` | `{ targetDate: 'YYYY-MM-DD' \| null }`: finish-by date (owner) |
| GET | `/clubs/:clubId/books/:bookId/discussion` | Discussion filtered for your checkpoint, plus `lastSeenAt`; marks it seen |
| PUT | `/clubs/:clubId/books/:bookId/progress` | `{ checkpointIndex }`: returns `{ me, discussion, reviews }` |
| POST | `/clubs/:clubId/books/:bookId/threads` | `{ title, body }`, stamped with your checkpoint |
| POST | `…/threads/:threadId/replies` | `{ body }`, stamped with your checkpoint |
| PUT | `…/books/:bookId/reactions` | `{ target: 'thread' \| 'reply', id, emoji, active }`: idempotent; returns that item's reactions |
| PUT / DELETE | `…/books/:bookId/review` | `{ rating, body }` (`403` before the last checkpoint) / remove yours; both return the reviews |
| POST | `…/books/:bookId/meetings` | `{ startsAt, durationMinutes, location, checkpointIndex }` (owner) |
| DELETE | `…/books/:bookId/meetings/:meetingId` | Cancel a meeting (owner) |
| GET | `…/meetings/:meetingId/calendar.ics` | The meeting as an iCalendar file |
| GET / POST | `/clubs/:clubId/suggestions` | Up next list / `{ title, author, coverId, pageCount, note }` (`409` for duplicates or a full list) |
| PUT | `/clubs/:clubId/suggestions/:id/vote` | `{ voted }`: idempotent |
| DELETE | `/clubs/:clubId/suggestions/:id` | Remove (the suggester or the owner) |
| GET | `/book-search?q=` | Open Library lookup: title, author, cover id, pages, year (`502` if it's down) |

## Project structure

```
package.json        npm workspaces + shared dev/build/start/db scripts
prisma.config.ts    Prisma 7 config (schema, migrations, seed command)
prisma/             schema.prisma, migrations/, seed.ts, verify.ts
shared/             types, demo fixtures, visibility rule, checkpoint suggestions, validation,
                    reading pace, reaction set, cover URLs
backend/            Express API (TypeScript); serves frontend/dist in production
  src/auth/         password hashing, sessions, single-use email tokens
  src/email/        mailer (Resend / Postmark / console) and email templates
  src/security.ts   Helmet headers, rate limits, request logging
  src/logger.ts     structured (JSON) logs; src/monitoring.ts: Sentry
  src/services/     accounts, clubs (cards, invites, owner tools), books (discussion, posting,
                    reactions, finish date), reviews, meetings, suggestions, bookSearch
  src/calendar.ts   iCalendar (.ics) files for meetings
  src/routes/       HTTP layer
  src/db/           Prisma client and the reusable seed
  test/             unit tests + integration/ (needs TEST_DATABASE_URL)
frontend/           Vue 3 + Vite + Pinia client
  src/data/api.ts   every API call (the client never filters discussion itself)
  src/stores/       auth store, club page store
  src/views/        sign in/up, forgot/reset password, verify email, homepage, new club,
                    join, club page, club settings, next book, up next (voting), account
render.yaml         Render blueprint (web service + paid PostgreSQL)
.github/workflows/  CI: audit, lint, type-check, tests against PostgreSQL, build
```

The Prisma client is generated into `backend/src/generated/` on `npm install` (gitignored). The
backend is type-checked with `tsc` and bundled with esbuild into `backend/dist/server.js`.

| Script (repo root) | What it does |
| --- | --- |
| `npm run dev` | API (tsx watch, :3000) + Vite (:5173) |
| `npm run build` | Type-check and build the Vue app, then type-check and bundle the server |
| `npm start` | `node backend/dist/server.js`: serves `/api` and `frontend/dist` |
| `npm test` | All tests (integration tests only with `TEST_DATABASE_URL`) |
| `npm run lint` / `typecheck` | Lint (oxlint + ESLint) / type-check frontend and backend |
| `npm run audit:prod` | Audit production dependencies (fails on high severity) |

## Hosting on Render

[`render.yaml`](render.yaml) describes one Node web service plus one managed PostgreSQL
database on a **paid plan**. Free databases expire after 30 days and have no backups; paid plans
add daily backups and point-in-time recovery.

1. Push the repository to GitHub, then create the Blueprint (or the two services by hand).
2. Build command: `npm ci --include=dev && npm run build`. `--include=dev` is needed because
   `NODE_ENV=production` would otherwise skip the build tools.
3. Pre-deploy command: `npx prisma migrate deploy`. This needs a paid instance; on the free one,
   append it to the build command.
4. Start command: `npm start`. Health check path: `/api/health`.
5. Environment variables: `DATABASE_URL` (the database's internal URL) and `NODE_ENV=production`,
   plus the email variables below.
6. Optional, for a demo deployment: seed once with `npm run db:seed`. The seed creates the demo
   clubs with **fixed, published invite codes** (`SALTORCH01`, `HARBOUR001`), so don't seed a real
   deployment.
7. Check `https://<your-service>.onrender.com/api/health/db`.

### Email (verification and password reset)

Without a provider, emails are only logged, so members can't verify or reset passwords. To send
email:

1. Create an account at [Resend](https://resend.com) or [Postmark](https://postmarkapp.com) and
   verify your sending domain (add the DNS records they give you).
2. Set `EMAIL_PROVIDER` (`resend` or `postmark`), `EMAIL_API_KEY`, and `EMAIL_FROM` (for example
   `Booka <no-reply@yourdomain.com>`).
3. Redeploy, sign up with a real address, and check the confirmation email arrives.

### Custom domain and HTTPS

1. In the web service, open **Settings → Custom Domains**, add your domain, and create the DNS
   record Render shows. Render issues and renews the HTTPS certificate.
2. Set `APP_URL=https://yourdomain.com` so emailed links use it, then redeploy.
3. HSTS is sent in production, so browsers will only use HTTPS for the domain after the first
   visit.

### Monitoring

- **Uptime:** point an external monitor, such as UptimeRobot or Better Stack (both have free
  tiers), at `https://yourdomain.com/api/health/db` every 1–5 minutes. Alert on non-200 responses.
  The check fails within 3 seconds if PostgreSQL is unreachable. Render's own health check uses
  `/api/health` and restarts the service if it stops answering.
- **Errors:** create a Sentry project and set `SENTRY_DSN` (server) and `VITE_SENTRY_DSN` (browser,
  read at build time, so redeploy after setting it).
  - Only unexpected errors are reported. Cookies, headers, bodies, query strings and user
    details are turned off.
  - Server errors are tagged with the deploy's commit and the request id.
- **Logs:** production logs are JSON lines, one per API request. Each has the request id (Render's
  `x-request-id` when present), method, path without the query string, status, duration, and
  member id. Errors include stack traces. Search them in Render's **Logs** tab or stream them to a
  log service. Passwords, tokens, cookies and bodies are never logged.
- **CI:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push and pull
  request: production-dependency audit, lint, type-check, all tests (including the API
  integration tests against a PostgreSQL service), and the build. In GitHub's branch settings,
  require it to pass before merging.

## Not done yet

- **Moderation:** editing or deleting posts, and reporting.
- **Editing a book's checkpoints** after it's saved. Posts are stamped with checkpoints, so this
  needs a migration story.
- **Join requests** (approval before joining a listed club), and search on Explore.
- **Scale:**
  - Discussion is filtered in memory from all of a book's threads, which is fine at book-club
    sizes. Pagination and query-level filtering come later, still via `isVisibleAt`.
  - Rate limits are in memory, so running several instances needs a shared store (for example
    Redis).
- **Further hardening:** two-factor sign-in, an audit log, and a list of active sessions with
  per-device sign-out.
- **Privacy:** a privacy policy and terms, and a data export.
- Notifications, catch-up summaries, search, and reading forecasts.

All demo books and authors are fictional, so the demo discussion can include real spoilers.
