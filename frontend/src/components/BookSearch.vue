<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import type { BookSearchResult } from '@shared/types'
import { LIMITS } from '@shared/validation'
import { api } from '@/data/api'
import BookCover from './BookCover.vue'

/** Search Open Library (through the API) and pick a book to fill in its details. */
const emit = defineEmits<{ select: [result: BookSearchResult] }>()
const props = withDefaults(defineProps<{ inputId?: string }>(), { inputId: 'book-search' })

const query = ref('')
const results = ref<BookSearchResult[]>([])
const status = ref<'idle' | 'searching' | 'done' | 'error'>('idle')
const error = ref<string | null>(null)

let timer: ReturnType<typeof setTimeout> | undefined
let latest = 0

watch(query, (value) => {
  clearTimeout(timer)
  const text = value.trim()
  if (text.length < LIMITS.searchMin) {
    latest++
    results.value = []
    status.value = 'idle'
    return
  }
  timer = setTimeout(() => void search(text), 350)
})

onBeforeUnmount(() => clearTimeout(timer))

async function search(text: string) {
  const request = ++latest
  status.value = 'searching'
  error.value = null
  try {
    const found = await api.searchBooks(text)
    // Only the newest request may update the list.
    if (request !== latest) return
    results.value = found
    status.value = 'done'
  } catch (cause) {
    if (request !== latest) return
    error.value = cause instanceof Error ? cause.message : 'Book search failed.'
    status.value = 'error'
  }
}

function pick(result: BookSearchResult) {
  emit('select', result)
  latest++
  query.value = ''
  results.value = []
  status.value = 'idle'
}
</script>

<template>
  <div class="search">
    <label :for="props.inputId">Find the book</label>
    <input
      :id="props.inputId"
      v-model="query"
      class="input"
      type="search"
      autocomplete="off"
      :maxlength="LIMITS.searchMax"
      placeholder="Search by title or author"
      :aria-describedby="`${props.inputId}-status`"
    />
    <p :id="`${props.inputId}-status`" class="search__status muted" aria-live="polite">
      <template v-if="status === 'searching'">Searching…</template>
      <template v-else-if="status === 'done' && !results.length">
        No matches. You can type the details in below.
      </template>
      <template v-else-if="status === 'idle'">
        Optional. Fills in the title, author, cover and page count.
      </template>
    </p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <ul v-if="results.length" class="list-plain search__results">
      <li v-for="(result, index) in results" :key="`${result.title}-${result.coverId}-${index}`">
        <button type="button" class="result" @click="pick(result)">
          <BookCover :title="result.title" :cover-id="result.coverId" size="xs" />
          <span class="result__text">
            <span class="result__title">{{ result.title }}</span>
            <span class="muted">
              {{ result.author || 'Unknown author' }}{{ result.year ? ` · ${result.year}` : ''
              }}{{ result.pageCount ? ` · ${result.pageCount} pages` : '' }}
            </span>
          </span>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.search {
  display: grid;
  gap: 0.35rem;
}

.search > label {
  font-weight: 600;
  font-size: 0.875rem;
  color: var(--ink-2);
}

.search__status {
  font-size: 0.8125rem;
}

.search__results {
  display: grid;
  gap: 0.25rem;
  max-height: 20rem;
  overflow-y: auto;
  padding: 0.25rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

.result {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  width: 100%;
  padding: 0.35rem 0.45rem;
  border: 0;
  border-radius: 6px;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.result:hover,
.result:focus-visible {
  background: var(--surface-2);
}

.result__text {
  display: grid;
  min-width: 0;
  font-size: 0.875rem;
}

.result__title {
  font-weight: 600;
  overflow-wrap: anywhere;
}
</style>
