import { existsSync } from 'node:fs'
import { join } from 'node:path'
import express, { type ErrorRequestHandler, type RequestHandler } from 'express'
import { createGoogleAuth, type GoogleAuth } from './auth/google.js'
import { createSessionStore } from './auth/sessions.js'
import { createEmailTokens } from './auth/tokens.js'
import type { AppConfig } from './config.js'
import { getPrisma } from './db/client.js'
import { createMailer, type Mailer } from './email/mailer.js'
import { HttpError } from './errors.js'
import { logger } from './logger.js'
import { reportError } from './monitoring.js'
import { accountRouter } from './routes/account.js'
import { authRouter } from './routes/auth.js'
import { bookSearchRouter } from './routes/bookSearch.js'
import { booksRouter } from './routes/books.js'
import { clubsRouter } from './routes/clubs.js'
import { healthRouter } from './routes/health.js'
import { suggestionsRouter } from './routes/suggestions.js'
import { rateLimiters, requestLogging, securityHeaders } from './security.js'
import { createAccountService } from './services/accounts.js'
import { createBookSearch, type BookSearch } from './services/bookSearch.js'
import { createBookService } from './services/books.js'
import { createClubService } from './services/clubs.js'
import { createMeetingService } from './services/meetings.js'
import { createReviewService } from './services/reviews.js'
import { createSuggestionService } from './services/suggestions.js'

/**
 * Writes must be JSON. Cross-site HTML forms cannot send application/json
 * without a CORS preflight, so together with SameSite=Lax session cookies
 * this blocks cross-site request forgery.
 */
const requireJsonWrites: RequestHandler = (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.is('application/json')) {
    res.status(415).json({ error: 'Requests must be sent as JSON.' })
    return
  }
  next()
}

/** API responses are personal to the signed-in member: never cache them. */
const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
}

const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message })
    return
  }
  // Malformed JSON bodies from express.json().
  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({ error: 'Request body must be valid JSON.' })
    return
  }
  const requestId = res.locals.requestId as string | undefined
  const path = req.originalUrl.split('?')[0]
  logger.error('unhandled error', { requestId, path, error })
  reportError(error, { ...(requestId ? { requestId } : {}), ...(path ? { path } : {}) })
  res.status(500).json({ error: 'Something went wrong.', requestId })
}

export interface AppDeps {
  /** Override email delivery (tests use an in-memory mailer). */
  mailer?: Mailer
  /** Override the Open Library lookup (tests never hit the network). */
  bookSearch?: BookSearch
  /** Override Google sign-in (tests never hit Google). */
  google?: GoogleAuth
}

export function createApp(config: AppConfig, deps: AppDeps = {}) {
  const prisma = getPrisma(config.databaseUrl)
  const mailer = deps.mailer ?? createMailer(config)
  const sessions = createSessionStore(prisma, config)
  const tokens = createEmailTokens(prisma)
  const accounts = createAccountService(prisma, { tokens, mailer, appUrl: config.appUrl })
  const books = createBookService(prisma)
  const clubs = createClubService(prisma, books)
  const reviews = createReviewService(prisma, books)
  const meetings = createMeetingService(prisma, books, config.appUrl)
  const suggestions = createSuggestionService(prisma)
  const bookSearch = deps.bookSearch ?? createBookSearch(config.appUrl)
  const google =
    deps.google ?? (config.google ? createGoogleAuth(config.google, config.appUrl) : undefined)
  const limits = rateLimiters(config)

  const app = express()
  app.disable('x-powered-by')
  // Render (and most hosts) terminate TLS at a proxy in front of the app.
  app.set('trust proxy', 1)
  app.use(securityHeaders(config))

  app.use('/api', requestLogging, noStore)
  app.use('/api', healthRouter(prisma))
  app.use('/api', limits.api, requireJsonWrites, express.json({ limit: '32kb' }))
  app.use('/api', sessions.authenticate())
  app.use(
    '/api',
    authRouter(accounts, sessions, limits, { google, secureCookies: config.secureCookies }),
  )
  app.use('/api', accountRouter(accounts, sessions, limits))
  app.use('/api', clubsRouter(clubs, limits))
  app.use('/api', booksRouter(books, reviews, meetings))
  app.use('/api', suggestionsRouter(suggestions))
  app.use('/api', bookSearchRouter(bookSearch, limits))
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' })
  })

  // Production: serve the built Vue app; unknown paths fall back to index.html.
  const indexHtml = join(config.clientDist, 'index.html')
  if (existsSync(indexHtml)) {
    // Hashed asset files never change, so browsers may cache them for a year.
    app.use(
      '/assets',
      express.static(join(config.clientDist, 'assets'), { immutable: true, maxAge: '1y' }),
    )
    app.use(express.static(config.clientDist))
    app.get('/{*path}', (_req, res) => res.sendFile(indexHtml))
  }

  app.use(errorHandler)
  return app
}
