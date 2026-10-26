<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { BookReviews, Member, ReviewInput } from '@shared/types'
import { LIMITS, validateReviewInput } from '@shared/validation'
import { formatDay, plural } from '@/format'

/**
 * Ratings for a book. Members who reach the last checkpoint can rate it and
 * read everyone's reviews; others see only the average (the server enforces this).
 */
const props = defineProps<{
  reviews: BookReviews
  memberById: (memberId: string) => Member | undefined
  save: (input: ReviewInput) => Promise<unknown>
  remove: () => Promise<unknown>
}>()

const editing = ref(false)
const rating = ref(0)
const body = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

const showForm = computed(() => props.reviews.canReview && (editing.value || !props.reviews.mine))
const stars = (count: number) => '★'.repeat(count) + '☆'.repeat(5 - count)

function startEditing() {
  rating.value = props.reviews.mine?.rating ?? 0
  body.value = props.reviews.mine?.body ?? ''
  editing.value = true
}

// Reset the form whenever your own review changes (saved, deleted, other book).
watch(
  () => props.reviews.mine,
  (mine) => {
    rating.value = mine?.rating ?? 0
    body.value = mine?.body ?? ''
  },
  { immediate: true },
)

async function run(action: () => Promise<unknown>, fallback: string) {
  busy.value = true
  error.value = null
  try {
    await action()
    editing.value = false
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : fallback
  } finally {
    busy.value = false
  }
}

function submit() {
  const input = { rating: rating.value, body: body.value }
  error.value = validateReviewInput(input)
  if (error.value) return
  void run(() => props.save(input), 'Could not save your review.')
}

function removeReview() {
  if (!confirm('Delete your review?')) return
  void run(props.remove, 'Could not delete your review.')
}
</script>

<template>
  <section class="reviews card" aria-labelledby="reviews-heading">
    <header class="reviews__header">
      <h3 id="reviews-heading" class="reviews__title">Reviews</h3>
      <p v-if="reviews.average !== null" class="reviews__summary">
        <span class="stars" aria-hidden="true">★</span>
        <strong>{{ reviews.average.toFixed(1) }}</strong>
        <span class="muted"> · {{ plural(reviews.count, 'review') }}</span>
      </p>
      <p v-else class="muted reviews__summary">No reviews yet</p>
    </header>

    <p v-if="!reviews.canReview" class="muted reviews__hint">
      Finish the book to rate it and read the reviews.
    </p>

    <article v-if="reviews.mine && !editing" class="review review--mine">
      <p class="review__meta">
        <span class="stars" :aria-label="`${reviews.mine.rating} out of 5 stars`">{{
          stars(reviews.mine.rating)
        }}</span>
        <span class="muted">Your review</span>
      </p>
      <p v-if="reviews.mine.body" class="review__body">{{ reviews.mine.body }}</p>
      <div class="review__actions">
        <button
          v-if="reviews.canReview"
          type="button"
          class="btn btn-quiet btn-sm"
          :disabled="busy"
          @click="startEditing"
        >
          Edit
        </button>
        <button
          type="button"
          class="btn btn-quiet btn-sm btn-danger-text"
          :disabled="busy"
          @click="removeReview"
        >
          Delete
        </button>
      </div>
    </article>

    <form v-if="showForm" class="review-form" novalidate @submit.prevent="submit">
      <fieldset class="star-picker">
        <legend class="review-form__legend">
          {{ reviews.mine ? 'Edit your rating' : 'You finished! Rate it' }}
        </legend>
        <label
          v-for="value in 5"
          :key="value"
          class="star-picker__star"
          :class="{ 'star-picker__star--on': value <= rating }"
        >
          <input v-model="rating" class="sr-only" type="radio" name="rating" :value="value" />
          <span aria-hidden="true">★</span>
          <span class="sr-only">{{ plural(value, 'star') }}</span>
        </label>
      </fieldset>
      <label class="sr-only" for="review-body">Review (optional)</label>
      <textarea
        id="review-body"
        v-model="body"
        class="input"
        rows="3"
        :maxlength="LIMITS.reviewMax"
        placeholder="A few words for those who finished (optional)"
      ></textarea>
      <div class="review__actions">
        <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Save</button>
        <button
          v-if="editing"
          type="button"
          class="btn btn-quiet btn-sm"
          :disabled="busy"
          @click="editing = false"
        >
          Cancel
        </button>
      </div>
    </form>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <ul v-if="reviews.others.length" class="list-plain reviews__list">
      <li v-for="item in reviews.others" :key="item.memberId" class="review">
        <p class="review__meta">
          <strong>{{ memberById(item.memberId)?.name ?? 'Former member' }}</strong>
          <span class="stars" :aria-label="`${item.rating} out of 5 stars`">{{
            stars(item.rating)
          }}</span>
          <time class="muted" :datetime="item.updatedAt">{{ formatDay(item.updatedAt) }}</time>
        </p>
        <p v-if="item.body" class="review__body">{{ item.body }}</p>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.reviews {
  display: grid;
  gap: 0.75rem;
  padding: 1rem 1.1rem;
}

.reviews__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.reviews__title {
  font-size: 1rem;
}

.reviews__summary,
.reviews__hint {
  font-size: 0.875rem;
}

.stars {
  color: var(--veil);
  letter-spacing: 0.05em;
}

.reviews__list {
  display: grid;
  gap: 0.6rem;
}

.review {
  display: grid;
  gap: 0.25rem;
  padding: 0.6rem 0.75rem;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
}

.review__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.2rem 0.5rem;
  font-size: 0.875rem;
}

.review__body {
  font-size: 0.9375rem;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.review__actions {
  display: flex;
  gap: 0.4rem;
}

.review-form {
  display: grid;
  gap: 0.5rem;
}

.star-picker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.1rem;
  margin: 0;
  padding: 0;
  border: 0;
}

.review-form__legend {
  width: 100%;
  margin-bottom: 0.2rem;
  font-weight: 600;
  font-size: 0.875rem;
  color: var(--ink-2);
}

.star-picker__star {
  display: grid;
  place-items: center;
  width: 2.1rem;
  height: 2.1rem;
  border-radius: 6px;
  color: var(--line);
  font-size: 1.5rem;
  cursor: pointer;
}

.star-picker__star--on {
  color: var(--veil);
}

.star-picker__star:has(input:focus-visible) {
  outline: 2px solid var(--focus);
}
</style>
