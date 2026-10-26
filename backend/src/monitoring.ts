import * as Sentry from '@sentry/node'
import { logger } from './logger.js'

let enabled = false

/**
 * Error tracking with Sentry, active only when SENTRY_DSN is set. Only
 * unexpected (500) errors are reported, without cookies, IPs or bodies.
 */
export function initMonitoring(dsn: string | undefined, environment: string) {
  if (!dsn) return
  Sentry.init({
    dsn,
    environment,
    // Render exposes the deployed commit; it groups errors by release.
    ...(process.env.RENDER_GIT_COMMIT ? { release: process.env.RENDER_GIT_COMMIT } : {}),
    // Collect nothing about the request beyond the error itself: cookies carry
    // sessions, bodies carry passwords, URLs can carry reset tokens.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    tracesSampleRate: 0,
  })
  enabled = true
  logger.info('error tracking enabled (Sentry)')
}

export function reportError(error: unknown, context: { requestId?: string; path?: string } = {}) {
  if (!enabled) return
  Sentry.captureException(error, {
    tags: { ...(context.requestId ? { requestId: context.requestId } : {}) },
    ...(context.path ? { extra: { path: context.path } } : {}),
  })
}

export async function flushMonitoring() {
  if (enabled) await Sentry.close(2000)
}
