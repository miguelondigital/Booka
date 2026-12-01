<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import type { ClubCard } from '@shared/types'
import { describePace, formatMeeting, plural } from '@/format'
import BookCover from './BookCover.vue'
import ProgressTrack from './ProgressTrack.vue'

/** A homepage card: one club, its current book, and where everyone is. */
const props = defineProps<{ club: ClubCard; meId: string }>()

const book = computed(() => props.club.currentBook)
const myLabel = computed(() =>
  book.value && props.club.myCheckpointIndex !== null
    ? book.value.checkpointLabels[props.club.myCheckpointIndex]
    : undefined,
)
const pace = computed(() =>
  book.value
    ? describePace(book.value, props.club.myCheckpointIndex ?? 0, book.value.checkpointCount)
    : null,
)
const others = computed(() => props.club.members.filter((member) => member.id !== props.meId))
const ahead = computed(
  () =>
    others.value.filter((member) => member.checkpointIndex > (props.club.myCheckpointIndex ?? 0))
      .length,
)
</script>

<template>
  <article class="tile card">
    <header class="tile__header">
      <h2 class="tile__name">
        <RouterLink :to="{ name: 'club', params: { clubId: club.id } }" class="tile__link">
          {{ club.name }}
        </RouterLink>
      </h2>
      <span class="tile__badges">
        <span v-if="club.newPostCount" class="badge badge--accent">
          {{ club.newPostCount }} new
        </span>
        <span v-if="club.isOwner" class="badge">Owner</span>
      </span>
    </header>

    <template v-if="book">
      <div class="tile__book">
        <BookCover :title="book.title" :cover-id="book.coverId" />
        <div>
          <p class="tile__title">{{ book.title }}</p>
          <p class="muted">{{ book.author }}</p>
        </div>
      </div>

      <p class="tile__me">
        You're at <strong>{{ myLabel ?? 'the start' }}</strong>
        <span class="muted">
          · {{ (club.myCheckpointIndex ?? 0) + 1 }} of {{ book.checkpointCount }}
        </span>
      </p>
      <ProgressTrack :labels="book.checkpointLabels" :members="club.members" :me-id="meId" />
      <p v-if="pace" class="tile__pace">
        <strong :class="`tone--${pace.tone}`">{{ pace.status }}</strong>
        <span class="muted"> · {{ pace.detail }}</span>
      </p>
      <p v-if="club.nextMeeting" class="tile__meeting">
        <span aria-hidden="true">📅</span>
        Next meeting: <strong>{{ formatMeeting(club.nextMeeting.startsAt) }}</strong>
        <span v-if="club.nextMeeting.location" class="muted">
          · {{ club.nextMeeting.location }}</span
        >
      </p>
      <p class="muted">
        {{ plural(club.memberCount, 'member') }}
        <template v-if="others.length">
          ·
          {{
            ahead === 0
              ? 'nobody is ahead of you'
              : `${ahead} ${ahead === 1 ? 'is' : 'are'} further along`
          }}
        </template>
      </p>
    </template>
    <p v-else class="muted">No book yet.</p>
  </article>
</template>

<style scoped>
.tile {
  position: relative;
  display: grid;
  gap: 0.75rem;
  padding: 1.25rem 1.35rem 1.1rem;
  transition:
    border-color 0.15s ease,
    transform 0.15s ease;
}

.tile:hover {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
}

.tile__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.tile__name {
  font-size: 1.5rem;
  min-width: 0;
}

.tile__link {
  color: inherit;
  text-decoration: none;
}

/* The whole card is clickable through the title link. */
.tile__link::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: var(--radius);
}

.tile__link:focus-visible {
  outline: none;
}

.tile:has(.tile__link:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.tile__book {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.tile__badges {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  justify-content: flex-end;
}

.tile__pace,
.tile__meeting {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}

.tile__title {
  font-family: var(--font-serif);
  /* Titles of books are set in italic, as in print. */
  font-style: italic;
  font-weight: 600;
}

.tile__me {
  font-size: 0.9375rem;
}
</style>
