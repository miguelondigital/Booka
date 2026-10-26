<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { Checkpoint, MeetingItem, NewMeetingInput } from '@shared/types'
import { LIMITS, MEETING_DURATIONS, validateMeetingInput } from '@shared/validation'
import { formatMeeting } from '@/format'

/** Club meetings about this book: the next one first, an .ics link, owner scheduling. */
const props = defineProps<{
  meetings: MeetingItem[]
  checkpoints: Checkpoint[]
  isOwner: boolean
  calendarUrl: (meetingId: string) => string
  schedule: (input: NewMeetingInput) => Promise<unknown>
  cancel: (meetingId: string) => Promise<unknown>
}>()

const ended = (meeting: MeetingItem) =>
  new Date(meeting.startsAt).getTime() + meeting.durationMinutes * 60 * 1000 < Date.now()
const upcoming = computed(() => props.meetings.filter((meeting) => !ended(meeting)))
const past = computed(() => props.meetings.filter(ended).reverse())
const next = computed(() => upcoming.value[0] ?? null)
const later = computed(() => upcoming.value.slice(1))

const formOpen = ref(false)
const form = reactive({ startsAt: '', durationMinutes: 60, location: '', checkpoint: '' })
const busy = ref(false)
const error = ref<string | null>(null)

async function run(action: () => Promise<unknown>, fallback: string) {
  busy.value = true
  error.value = null
  try {
    await action()
    return true
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : fallback
    return false
  } finally {
    busy.value = false
  }
}

async function submit() {
  // datetime-local is in the viewer's time zone; the API stores UTC.
  const startsAt = form.startsAt ? new Date(form.startsAt).toISOString() : ''
  const input: NewMeetingInput = {
    startsAt,
    durationMinutes: form.durationMinutes,
    location: form.location,
    checkpointIndex: form.checkpoint === '' ? null : Number(form.checkpoint),
  }
  error.value = validateMeetingInput(input, props.checkpoints.length)
  if (error.value) return
  if (await run(() => props.schedule(input), 'Could not schedule the meeting.')) {
    Object.assign(form, { startsAt: '', durationMinutes: 60, location: '', checkpoint: '' })
    formOpen.value = false
  }
}

function confirmCancel(meeting: MeetingItem) {
  if (!confirm(`Cancel the meeting on ${formatMeeting(meeting.startsAt)}?`)) return
  void run(() => props.cancel(meeting.id), 'Could not cancel the meeting.')
}
</script>

<template>
  <section class="meetings card" aria-labelledby="meetings-heading">
    <h3 id="meetings-heading" class="meetings__title">Meetings</h3>

    <div v-if="next" class="meeting">
      <p class="meeting__when">{{ formatMeeting(next.startsAt) }}</p>
      <p v-if="next.location" class="meeting__where">{{ next.location }}</p>
      <p v-if="next.checkpointLabel" class="muted meeting__what">
        Discussing up to {{ next.checkpointLabel }}
      </p>
      <div class="meeting__actions">
        <a :href="calendarUrl(next.id)" download class="btn btn-ghost btn-sm">Add to calendar</a>
        <button
          v-if="isOwner"
          type="button"
          class="btn btn-quiet btn-sm btn-danger-text"
          :disabled="busy"
          @click="confirmCancel(next)"
        >
          Cancel meeting
        </button>
      </div>
    </div>
    <p v-else class="muted meetings__empty">No meeting scheduled.</p>

    <ul v-if="later.length || past.length" class="list-plain meetings__list">
      <li
        v-for="meeting in [...later, ...past]"
        :key="meeting.id"
        class="meeting-row"
        :class="{ 'meeting-row--past': ended(meeting) }"
      >
        <span>
          {{ formatMeeting(meeting.startsAt) }}
          <span v-if="meeting.checkpointLabel" class="muted">· {{ meeting.checkpointLabel }}</span>
        </span>
        <span class="meeting-row__actions">
          <a
            v-if="!ended(meeting)"
            :href="calendarUrl(meeting.id)"
            download
            class="link"
            :aria-label="`Add the ${formatMeeting(meeting.startsAt)} meeting to your calendar`"
            >.ics</a
          >
          <button
            v-if="isOwner"
            type="button"
            class="btn btn-quiet btn-sm btn-danger-text"
            :aria-label="`Delete the ${formatMeeting(meeting.startsAt)} meeting`"
            :disabled="busy"
            @click="confirmCancel(meeting)"
          >
            ×
          </button>
        </span>
      </li>
    </ul>

    <template v-if="isOwner">
      <button
        v-if="!formOpen"
        type="button"
        class="btn btn-ghost btn-sm meetings__open"
        @click="formOpen = true"
      >
        Schedule a meeting
      </button>
      <form v-else class="meeting-form" novalidate @submit.prevent="submit">
        <div class="field">
          <label for="meeting-starts">Date and time</label>
          <input id="meeting-starts" v-model="form.startsAt" class="input" type="datetime-local" />
        </div>
        <div class="form-row">
          <div class="field">
            <label for="meeting-length">Length</label>
            <select id="meeting-length" v-model.number="form.durationMinutes" class="input">
              <option v-for="minutes in MEETING_DURATIONS" :key="minutes" :value="minutes">
                {{ minutes < 60 ? `${minutes} min` : `${minutes / 60} h` }}
              </option>
            </select>
          </div>
          <div class="field">
            <label for="meeting-checkpoint">Discuss up to</label>
            <select id="meeting-checkpoint" v-model="form.checkpoint" class="input">
              <option value="">—</option>
              <option
                v-for="checkpoint in checkpoints"
                :key="checkpoint.id"
                :value="String(checkpoint.index)"
              >
                {{ checkpoint.label }}
              </option>
            </select>
          </div>
        </div>
        <div class="field">
          <label for="meeting-location">Where (optional)</label>
          <input
            id="meeting-location"
            v-model="form.location"
            class="input"
            :maxlength="LIMITS.locationMax"
            placeholder="An address or a video link"
          />
        </div>
        <div class="meeting__actions">
          <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Save</button>
          <button type="button" class="btn btn-quiet btn-sm" @click="formOpen = false">
            Cancel
          </button>
        </div>
      </form>
    </template>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.meetings {
  display: grid;
  gap: 0.75rem;
  padding: 1rem 1.1rem;
}

.meetings__title {
  font-size: 1rem;
}

.meetings__empty {
  font-size: 0.875rem;
}

.meeting {
  display: grid;
  gap: 0.2rem;
}

.meeting__when {
  font-weight: 700;
}

.meeting__where,
.meeting__what {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}

.meeting__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  margin-top: 0.3rem;
}

.meetings__list {
  display: grid;
  gap: 0.3rem;
  font-size: 0.875rem;
}

.meeting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.meeting-row--past {
  opacity: 0.6;
}

.meeting-row__actions {
  display: flex;
  align-items: center;
  gap: 0.3rem;
}

.meetings__open {
  justify-self: start;
}

.meeting-form {
  display: grid;
  gap: 0.6rem;
}
</style>
