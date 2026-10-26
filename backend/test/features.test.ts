import { describe, expect, it } from 'vitest'
import { suggestCheckpointsByPages } from '../../shared/checkpoints.js'
import { readingPace } from '../../shared/pace.js'
import { isReaction } from '../../shared/reactions.js'
import {
  LIMITS,
  validateMeetingInput,
  validateReviewInput,
  validateTargetDate,
} from '../../shared/validation.js'
import { buildIcs, escapeText, foldLine, icsDate } from '../src/calendar.js'

describe('readingPace', () => {
  // A 30-day window and 6 checkpoints (each one is a fifth of the book).
  const base = {
    startedAt: '2026-10-01T18:00:00.000Z',
    targetDate: '2026-10-31',
    checkpointCount: 6,
  }

  it('is on track within one checkpoint of the expected position', () => {
    const pace = readingPace({ ...base, checkpointIndex: 2, today: '2026-10-16' })
    expect(pace).toMatchObject({ status: 'on-track', daysLeft: 15, checkpointsLeft: 3 })
  })

  it('is ahead a checkpoint or more past the expected position', () => {
    expect(readingPace({ ...base, checkpointIndex: 4, today: '2026-10-16' }).status).toBe('ahead')
  })

  it('counts whole checkpoints behind', () => {
    const pace = readingPace({ ...base, checkpointIndex: 0, today: '2026-10-16' })
    expect(pace).toMatchObject({ status: 'behind', checkpointsBehind: 2 })
  })

  it('is finished at the last checkpoint, even after the date', () => {
    expect(readingPace({ ...base, checkpointIndex: 5, today: '2026-11-05' })).toMatchObject({
      status: 'finished',
      pagesPerDay: null,
    })
  })

  it('is overdue after the finish date', () => {
    expect(readingPace({ ...base, checkpointIndex: 3, today: '2026-11-02' })).toMatchObject({
      status: 'overdue',
      daysLeft: 0,
    })
  })

  it('is on track on the first day and one checkpoint short on the last day', () => {
    expect(readingPace({ ...base, checkpointIndex: 0, today: '2026-10-01' }).status).toBe(
      'on-track',
    )
    expect(readingPace({ ...base, checkpointIndex: 4, today: '2026-10-31' })).toMatchObject({
      status: 'on-track',
      daysLeft: 0,
    })
  })

  it('handles a two-checkpoint book', () => {
    const pace = readingPace({
      ...base,
      checkpointCount: 2,
      checkpointIndex: 0,
      today: '2026-10-16',
    })
    expect(pace).toMatchObject({ status: 'on-track', checkpointsLeft: 1 })
  })

  it('works out pages per day when the page count is known', () => {
    const pace = readingPace({ ...base, checkpointIndex: 2, today: '2026-10-16', pageCount: 300 })
    // 60% of 300 pages left over 15 days.
    expect(pace.pagesPerDay).toBe(12)
    expect(readingPace({ ...base, checkpointIndex: 2, today: '2026-10-16' }).pagesPerDay).toBeNull()
  })
})

describe('suggestCheckpointsByPages', () => {
  it('splits pages into ranges, then Ending', () => {
    expect(suggestCheckpointsByPages(120, 50)).toEqual([
      'Pages 1-50',
      'Pages 51-100',
      'Pages 101-120',
      'Ending',
    ])
    expect(suggestCheckpointsByPages(51, 50)).toEqual(['Pages 1-50', 'Page 51', 'Ending'])
  })

  it('grows the step to stay within the checkpoint limit', () => {
    const labels = suggestCheckpointsByPages(5000, 25)
    expect(labels.length).toBeLessThanOrEqual(LIMITS.checkpointsMax)
    expect(labels.at(-1)).toBe('Ending')
    expect(labels.at(-2)).toMatch(/-5000$/)
  })
})

describe('validation for new features', () => {
  it('accepts real finish dates in range only', () => {
    expect(validateTargetDate('2026-11-30', '2026-10-01')).toBeNull()
    expect(validateTargetDate('2026-02-30', '2026-01-01')).not.toBeNull()
    expect(validateTargetDate('30/11/2026', '2026-10-01')).not.toBeNull()
    expect(validateTargetDate('2026-09-30', '2026-10-01')).not.toBeNull()
    expect(validateTargetDate('2029-01-01', '2026-10-01')).not.toBeNull()
  })

  it('checks reviews', () => {
    expect(validateReviewInput({ rating: 5, body: '' })).toBeNull()
    expect(validateReviewInput({ rating: 0, body: '' })).not.toBeNull()
    expect(validateReviewInput({ rating: 4.5, body: '' })).not.toBeNull()
    expect(
      validateReviewInput({ rating: 3, body: 'x'.repeat(LIMITS.reviewMax + 1) }),
    ).not.toBeNull()
  })

  it('checks meetings', () => {
    const now = new Date('2026-10-20T12:00:00Z')
    const valid = {
      startsAt: '2026-10-25T18:00:00.000Z',
      durationMinutes: 60,
      location: '',
      checkpointIndex: null,
    }
    expect(validateMeetingInput(valid, 4, now)).toBeNull()
    expect(
      validateMeetingInput({ ...valid, startsAt: '2026-10-19T12:00:00Z' }, 4, now),
    ).not.toBeNull()
    expect(validateMeetingInput({ ...valid, startsAt: 'soon' }, 4, now)).not.toBeNull()
    expect(validateMeetingInput({ ...valid, durationMinutes: 45 }, 4, now)).not.toBeNull()
    expect(validateMeetingInput({ ...valid, checkpointIndex: 4 }, 4, now)).not.toBeNull()
    expect(validateMeetingInput({ ...valid, checkpointIndex: 3 }, 4, now)).toBeNull()
  })

  it('only allows the fixed reaction set', () => {
    expect(isReaction('👍')).toBe(true)
    expect(isReaction('🍕')).toBe(false)
    expect(isReaction(1)).toBe(false)
  })
})

describe('calendar files', () => {
  it('formats UTC times', () => {
    expect(icsDate(new Date('2026-10-30T18:05:09.123Z'))).toBe('20261030T180509Z')
  })

  it('escapes text values', () => {
    expect(escapeText('Café, Main St; back\\room\nring twice')).toBe(
      'Café\\, Main St\\; back\\\\room\\nring twice',
    )
  })

  it('folds long lines at 75 octets without splitting characters', () => {
    const line = `DESCRIPTION:${'é'.repeat(100)}`
    const folded = foldLine(line)
    const encoder = new TextEncoder()
    for (const part of folded.split('\r\n'))
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75)
    expect(folded.replace(/\r\n /g, '')).toBe(line)
  })

  it('builds one event with CRLF line endings', () => {
    const ics = buildIcs({
      uid: 'meeting-1@booka',
      start: new Date('2026-10-30T18:00:00Z'),
      durationMinutes: 90,
      summary: 'Readers: The Book',
      description: 'Discussing up to Part 2.\nhttps://booka.test/clubs/1',
      location: 'Online',
      now: new Date('2026-10-20T00:00:00Z'),
    })
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true)
    expect(ics).toContain('\r\nDTSTART:20261030T180000Z\r\n')
    expect(ics).toContain('\r\nDTEND:20261030T193000Z\r\n')
    expect(ics).toContain('\r\nLOCATION:Online\r\n')
    expect(ics).toContain('DESCRIPTION:Discussing up to Part 2.\\nhttps://booka.test/clubs/1')
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
  })
})
