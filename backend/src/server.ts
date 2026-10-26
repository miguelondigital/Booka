import './env.js'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { disconnectPrisma } from './db/client.js'
import { logger } from './logger.js'
import { flushMonitoring, initMonitoring } from './monitoring.js'

const config = loadConfig()
initMonitoring(config.sentryDsn, config.isProduction ? 'production' : 'development')
const app = createApp(config)

const server = app.listen(config.port, () => {
  logger.info('Booka listening', {
    url: `http://localhost:${config.port}`,
    appUrl: config.appUrl,
    email: config.email.provider,
  })
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info('shutting down', { signal })
    server.close(() => {
      void Promise.allSettled([disconnectPrisma(), flushMonitoring()]).finally(() =>
        process.exit(0),
      )
    })
  })
}

process.on('unhandledRejection', (reason) => {
  logger.error('unhandled promise rejection', { error: reason })
})
