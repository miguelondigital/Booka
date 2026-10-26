import { Router } from 'express'
import type { PrismaClient } from '../generated/prisma/client.js'
import { logger } from '../logger.js'

export function healthRouter(prisma: PrismaClient): Router {
  const router = Router()

  // Is the server running?
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) })
  })

  // Can Prisma reach PostgreSQL?
  router.get('/health/db', async (_req, res) => {
    try {
      const started = performance.now()
      // Fail fast so uptime monitors see an outage instead of a hung request.
      await Promise.race([
        prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Database check timed out')), 3000).unref(),
        ),
      ])
      res.json({
        status: 'ok',
        database: 'connected',
        latencyMs: Math.round(performance.now() - started),
      })
    } catch (error) {
      logger.error('database health check failed', { error })
      res.status(503).json({
        status: 'error',
        database: 'unreachable',
        message: 'Could not connect to PostgreSQL.',
      })
    }
  })

  return router
}
