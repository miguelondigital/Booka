<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import type {
  BookSearchResult,
  ClubDetail,
  NewSuggestionInput,
  SuggestionItem,
} from '@shared/types'
import { LIMITS, validateSuggestionInput } from '@shared/validation'
import { api } from '@/data/api'
import { plural } from '@/format'
import BookCover from '@/components/BookCover.vue'
import BookSearch from '@/components/BookSearch.vue'

/** "Up next": books members suggest for the club's next read, with votes. */
const props = defineProps<{ clubId: string }>()

const detail = ref<ClubDetail | null>(null)
const suggestions = ref<SuggestionItem[]>([])
const loadError = ref<string | null>(null)
const busy = ref<string | null>(null)
const listError = ref<string | null>(null)

const emptyForm = (): NewSuggestionInput => ({
  title: '',
  author: '',
  coverId: null,
  pageCount: null,
  note: '',
})
const form = reactive<NewSuggestionInput>(emptyForm())
const formError = ref<string | null>(null)

const message = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback

onMounted(async () => {
  try {
    const [loaded, list] = await Promise.all([
      api.clubDetail(props.clubId),
      api.suggestions(props.clubId),
    ])
    detail.value = loaded
    suggestions.value = list
    document.title = `Up next · ${loaded.club.name} · Booka`
  } catch (cause) {
    loadError.value = message(cause, 'Could not load the list.')
  }
})

/** Votes first, then oldest first, matching the server's order. */
function sortList() {
  suggestions.value.sort(
    (a, b) => b.voteCount - a.voteCount || a.createdAt.localeCompare(b.createdAt),
  )
}

async function toggleVote(item: SuggestionItem) {
  busy.value = item.id
  listError.value = null
  try {
    const updated = await api.vote(props.clubId, item.id, !item.votedByMe)
    suggestions.value = suggestions.value.map((candidate) =>
      candidate.id === updated.id ? updated : candidate,
    )
    sortList()
  } catch (cause) {
    listError.value = message(cause, 'Could not save your vote.')
  } finally {
    busy.value = null
  }
}

async function remove(item: SuggestionItem) {
  if (!confirm(`Remove "${item.title}" from the list?`)) return
  busy.value = item.id
  listError.value = null
  try {
    await api.deleteSuggestion(props.clubId, item.id)
    suggestions.value = suggestions.value.filter((candidate) => candidate.id !== item.id)
  } catch (cause) {
    listError.value = message(cause, 'Could not remove it.')
  } finally {
    busy.value = null
  }
}

function pick(result: BookSearchResult) {
  Object.assign(form, {
    title: result.title,
    author: result.author,
    coverId: result.coverId,
    pageCount: result.pageCount,
  })
}

async function submit() {
  formError.value = validateSuggestionInput(form)
  if (formError.value) return
  busy.value = 'suggest'
  try {
    const created = await api.suggest(props.clubId, { ...form })
    suggestions.value.push(created)
    sortList()
    Object.assign(form, emptyForm())
  } catch (cause) {
    formError.value = message(cause, 'Could not add the suggestion.')
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <div class="page page--narrow">
    <RouterLink :to="{ name: 'club', params: { clubId } }" class="back-link"
      >← Back to club</RouterLink
    >

    <div v-if="loadError" class="state card state--column" role="alert">
      <h2>We couldn't load this list</h2>
      <p>{{ loadError }}</p>
      <RouterLink :to="{ name: 'home' }" class="btn btn-ghost">Your clubs</RouterLink>
    </div>

    <div v-else-if="!detail" class="state" role="status">
      <span class="spinner" aria-hidden="true"></span>
      Loading…
    </div>

    <template v-else>
      <header class="page-header">
        <div>
          <h1 class="page-title">Up next</h1>
          <p class="page-lede">
            Suggest what {{ detail.club.name }} reads next and vote for as many as you like.
            <template v-if="detail.isOwner">Start the winner when the club is ready.</template>
          </p>
        </div>
      </header>

      <div class="stack">
        <section class="section card" aria-labelledby="list-heading">
          <h2 id="list-heading" class="section__title">Suggestions ({{ suggestions.length }})</h2>
          <p v-if="listError" class="form-error" role="alert">{{ listError }}</p>
          <p v-if="!suggestions.length" class="section__hint">
            Nothing suggested yet. Add the first one below.
          </p>
          <ul v-else class="list-plain suggestions">
            <li v-for="item in suggestions" :key="item.id" class="suggestion">
              <BookCover :title="item.title" :cover-id="item.coverId" />
              <div class="suggestion__text">
                <p class="suggestion__title">{{ item.title }}</p>
                <p class="muted">
                  {{ item.author }}{{ item.pageCount ? ` · ${item.pageCount} pages` : '' }}
                </p>
                <p v-if="item.note" class="suggestion__note">{{ item.note }}</p>
                <p class="muted suggestion__by">
                  Suggested by {{ item.suggestedBy?.name ?? 'Former member' }}
                </p>
                <div class="suggestion__actions">
                  <RouterLink
                    v-if="detail.isOwner"
                    :to="{
                      name: 'new-book',
                      params: { clubId },
                      query: { suggestion: item.id },
                    }"
                    class="btn btn-primary btn-sm"
                  >
                    Start this book
                  </RouterLink>
                  <button
                    v-if="item.canDelete"
                    type="button"
                    class="btn btn-quiet btn-sm btn-danger-text"
                    :disabled="busy !== null"
                    @click="remove(item)"
                  >
                    Remove
                  </button>
                </div>
              </div>
              <button
                type="button"
                class="vote"
                :class="{ 'vote--on': item.votedByMe }"
                :aria-pressed="item.votedByMe"
                :aria-label="`Vote for ${item.title}: ${plural(item.voteCount, 'vote')}`"
                :disabled="busy !== null"
                @click="toggleVote(item)"
              >
                <span aria-hidden="true">▲</span>
                <span class="vote__count">{{ item.voteCount }}</span>
              </button>
            </li>
          </ul>
        </section>

        <form class="section card" novalidate @submit.prevent="submit">
          <h2 class="section__title">Suggest a book</h2>
          <BookSearch input-id="suggest-search" @select="pick" />
          <div v-if="form.coverId" class="chosen-cover">
            <BookCover :title="form.title" :cover-id="form.coverId" />
            <button type="button" class="btn btn-quiet btn-sm" @click="form.coverId = null">
              Remove cover
            </button>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="suggest-title">Title</label>
              <input
                id="suggest-title"
                v-model="form.title"
                class="input"
                :maxlength="LIMITS.bookTitleMax"
                autocomplete="off"
              />
            </div>
            <div class="field">
              <label for="suggest-author">Author</label>
              <input
                id="suggest-author"
                v-model="form.author"
                class="input"
                :maxlength="LIMITS.authorMax"
                autocomplete="off"
              />
            </div>
          </div>
          <div class="field">
            <label for="suggest-note">Why this one? (optional)</label>
            <input
              id="suggest-note"
              v-model="form.note"
              class="input"
              :maxlength="LIMITS.suggestionNoteMax"
            />
          </div>
          <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
          <div>
            <button type="submit" class="btn btn-primary" :disabled="busy !== null">
              Add suggestion
            </button>
          </div>
        </form>
      </div>
    </template>
  </div>
</template>

<style scoped>
.suggestions {
  display: grid;
  gap: 0.9rem;
}

.suggestion {
  display: flex;
  align-items: flex-start;
  gap: 0.8rem;
}

.suggestion__text {
  display: grid;
  flex: 1;
  gap: 0.15rem;
  min-width: 0;
}

.suggestion__title {
  font-family: var(--font-serif);
  /* Titles of books are set in italic, as in print. */
  font-style: italic;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.suggestion__note {
  font-size: 0.9375rem;
  overflow-wrap: anywhere;
}

.suggestion__by {
  font-size: 0.8125rem;
}

.suggestion__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  margin-top: 0.3rem;
}

.suggestion__actions:empty {
  display: none;
}

.vote {
  flex: none;
  display: grid;
  justify-items: center;
  min-width: 3rem;
  padding: 0.35rem 0.5rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--ink-2);
  font: inherit;
  font-size: 0.8125rem;
  cursor: pointer;
}

.vote--on {
  border-color: transparent;
  background: var(--accent-soft);
  color: var(--accent);
}

.vote__count {
  font-size: 1rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.chosen-cover {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
</style>
