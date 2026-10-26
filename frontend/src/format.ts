import { readingPace } from '@shared/pace'

const dayFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const fullFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

export function formatDay(iso: string): string {
  return dayFormat.format(new Date(iso))
}

export function formatFull(iso: string): string {
  return fullFormat.format(new Date(iso))
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`
}

const meetingFormat = new Intl.DateTimeFormat('en', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

/** "Thu, Oct 30, 7:00 PM" in the viewer's time zone. */
export function formatMeeting(iso: string): string {
  return meetingFormat.format(new Date(iso))
}

/** "Nov 30" for a YYYY-MM-DD calendar day (no time-zone shift). */
export function formatCalendarDay(day: string): string {
  return dayFormat.format(new Date(`${day}T12:00:00`))
}

/** Today's date in the viewer's time zone, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * One member's pace against a book's finish-by date, in words, or null when
 * the book has no date. `tone` picks the colour.
 */
export function describePace(
  book: { startedAt: string; targetDate: string | null; pageCount: number | null },
  checkpointIndex: number,
  checkpointCount: number,
): { status: string; detail: string; tone: 'good' | 'warn' } | null {
  if (!book.targetDate) return null
  const pace = readingPace({
    startedAt: book.startedAt,
    targetDate: book.targetDate,
    checkpointIndex,
    checkpointCount,
    today: localToday(),
    pageCount: book.pageCount,
  })
  const status = {
    finished: 'Finished 🎉',
    ahead: 'Ahead of schedule',
    'on-track': 'On track',
    behind: `About ${plural(pace.checkpointsBehind, 'checkpoint')} behind`,
    overdue: 'Past the finish date',
  }[pace.status]
  const parts = [`Finish by ${formatCalendarDay(book.targetDate)}`]
  if (pace.status !== 'finished' && pace.status !== 'overdue') {
    parts.push(pace.daysLeft === 0 ? 'last day' : `${plural(pace.daysLeft, 'day')} left`)
  }
  if (pace.pagesPerDay && pace.status !== 'overdue') parts.push(`≈ ${pace.pagesPerDay} pages a day`)
  return {
    status,
    detail: parts.join(' · '),
    tone: pace.status === 'behind' || pace.status === 'overdue' ? 'warn' : 'good',
  }
}
