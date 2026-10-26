/**
 * Minimal structured logger. In production (or LOG_FORMAT=json) every line is
 * one JSON object, which Render's log stream and most log tools can search;
 * in development it prints readable lines instead.
 *
 * Never log secrets: passwords, session or email tokens, cookies, full
 * request bodies.
 */
type Level = 'debug' | 'info' | 'warn' | 'error'
type Fields = Record<string, unknown>

const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 }

const json = process.env.LOG_FORMAT
  ? process.env.LOG_FORMAT === 'json'
  : process.env.NODE_ENV === 'production'
const minimum = LEVELS[(process.env.LOG_LEVEL as Level | undefined) ?? 'info'] ?? LEVELS.info

/** Drop empty fields; errors don't serialise to JSON on their own. */
function serialise(fields: Fields): Fields {
  const out: Fields = {}
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue
    out[key] =
      value instanceof Error
        ? { name: value.name, message: value.message, stack: value.stack }
        : value
  }
  return out
}

function write(level: Level, message: string, fields: Fields = {}) {
  if (LEVELS[level] < minimum || process.env.LOG_LEVEL === 'silent') return
  const stream = level === 'error' || level === 'warn' ? process.stderr : process.stdout
  if (json) {
    stream.write(
      `${JSON.stringify({ time: new Date().toISOString(), level, msg: message, ...serialise(fields) })}\n`,
    )
    return
  }
  const extras = Object.entries(serialise(fields))
    .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join(' ')
  stream.write(`${level.toUpperCase().padEnd(5)} ${message}${extras ? ` ${extras}` : ''}\n`)
}

export const logger = {
  debug: (message: string, fields?: Fields) => write('debug', message, fields),
  info: (message: string, fields?: Fields) => write('info', message, fields),
  warn: (message: string, fields?: Fields) => write('warn', message, fields),
  error: (message: string, fields?: Fields) => write('error', message, fields),
}
