/**
 * Reading pace against a book's finish-by date, for one member.
 *
 * Progress is measured in checkpoints: being at the last checkpoint means
 * finished, so `done = checkpointIndex / (checkpointCount - 1)`. That is
 * compared with the share of the reading period that has passed. Being within
 * one checkpoint of the expected position counts as on track.
 *
 * Dates are calendar days (YYYY-MM-DD). `today` is the viewer's local date;
 * both are parsed as UTC midnight so day counts don't shift with DST.
 */
export interface PaceInput {
  /** When the club started the book (ISO timestamp). */
  startedAt: string
  /** YYYY-MM-DD */
  targetDate: string
  checkpointIndex: number
  checkpointCount: number
  /** YYYY-MM-DD, local */
  today: string
  pageCount?: number | null
}

export interface Pace {
  status: 'finished' | 'ahead' | 'on-track' | 'behind' | 'overdue'
  daysLeft: number
  checkpointsLeft: number
  /** More than 0 only when behind. */
  checkpointsBehind: number
  /** Pages a day still needed, when the page count is known. */
  pagesPerDay: number | null
}

const DAY = 24 * 60 * 60 * 1000
const dayNumber = (date: string) => Math.floor(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / DAY)

export function readingPace(input: PaceInput): Pace {
  const last = Math.max(input.checkpointCount - 1, 1)
  const index = Math.min(Math.max(input.checkpointIndex, 0), last)
  const start = dayNumber(input.startedAt)
  const target = dayNumber(input.targetDate)
  const today = dayNumber(input.today)

  const done = index / last
  const step = 1 / last
  const totalDays = Math.max(target - start, 1)
  const expected = Math.min(Math.max((today - start) / totalDays, 0), 1)
  const daysLeft = Math.max(target - today, 0)
  const checkpointsLeft = last - index
  const pagesPerDay =
    input.pageCount && checkpointsLeft > 0
      ? Math.ceil((input.pageCount * (1 - done)) / Math.max(daysLeft, 1))
      : null

  const result = (status: Pace['status'], checkpointsBehind = 0): Pace => ({
    status,
    daysLeft,
    checkpointsLeft,
    checkpointsBehind,
    pagesPerDay: status === 'finished' ? null : pagesPerDay,
  })

  // Small epsilon: (expected - done) / step can land a hair under a whole number.
  const epsilon = 1e-9
  if (index === last) return result('finished')
  if (today > target) return result('overdue')
  if (done >= expected + step - epsilon) return result('ahead')
  if (done < expected - step - epsilon) {
    return result('behind', Math.floor((expected - done) / step + epsilon))
  }
  return result('on-track')
}
