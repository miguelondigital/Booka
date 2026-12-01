<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { GENRES } from '@shared/genres'
import type { ExploreClub } from '@shared/types'
import { api } from '@/data/api'
import { plural } from '@/format'
import BookCover from '@/components/BookCover.vue'

const router = useRouter()

const genre = ref('')
const state = ref<'loading' | 'ready' | 'error'>('loading')
const error = ref<string | null>(null)
const clubs = ref<ExploreClub[]>([])
const joining = ref<string | null>(null)
const joinError = ref<{ clubId: string; message: string } | null>(null)

async function load() {
  state.value = 'loading'
  try {
    clubs.value = await api.explore(genre.value)
    state.value = 'ready'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
    state.value = 'error'
  }
}

async function join(club: ExploreClub) {
  joining.value = club.id
  joinError.value = null
  try {
    const { clubId } = await api.joinListed(club.id)
    await router.push({ name: 'club', params: { clubId } })
  } catch (cause) {
    joinError.value = {
      clubId: club.id,
      message: cause instanceof Error ? cause.message : 'Could not join the club.',
    }
  } finally {
    joining.value = null
  }
}

onMounted(load)
watch(genre, load)
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1 class="page-title">Explore clubs</h1>
        <p class="page-lede">Find a club to read with. You'll start at the first checkpoint.</p>
      </div>
      <div class="field explore__filter">
        <label for="explore-genre">Genre</label>
        <select id="explore-genre" v-model="genre" class="input">
          <option value="">All</option>
          <option v-for="option in GENRES" :key="option" :value="option">{{ option }}</option>
        </select>
      </div>
    </header>

    <div v-if="state === 'loading'" class="state" role="status">
      <span class="spinner" aria-hidden="true"></span>
      Loading clubs…
    </div>

    <div v-else-if="state === 'error'" class="state card state--column" role="alert">
      <h2>We couldn't load clubs</h2>
      <p>{{ error }}</p>
      <button type="button" class="btn btn-primary" @click="load">Try again</button>
    </div>

    <div v-else-if="clubs.length === 0" class="state card state--column">
      <h2>No clubs here yet</h2>
      <p>{{ genre ? 'No listed clubs read this genre yet.' : 'No clubs are listed yet.' }}</p>
    </div>

    <ul v-else class="list-plain explore__grid">
      <li v-for="club in clubs" :key="club.id" class="card explore__card">
        <BookCover
          v-if="club.currentBook"
          :title="club.currentBook.title"
          :cover-id="club.currentBook.coverId"
        />
        <div class="explore__text">
          <h2 class="explore__name">{{ club.name }}</h2>
          <span class="chip">{{ club.genre }}</span>
          <p v-if="club.currentBook" class="muted">
            Reading <cite>{{ club.currentBook.title }}</cite>
          </p>
          <p class="muted">{{ plural(club.memberCount, 'member') }}</p>
          <p v-if="joinError?.clubId === club.id" class="form-error" role="alert">
            {{ joinError.message }}
          </p>
          <RouterLink
            v-if="club.isMember"
            :to="{ name: 'club', params: { clubId: club.id } }"
            class="btn btn-ghost btn-sm"
          >
            Open
          </RouterLink>
          <button
            v-else
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="joining !== null"
            @click="join(club)"
          >
            {{ joining === club.id ? 'Joining…' : 'Join' }}
          </button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.explore__filter {
  min-width: 12rem;
}

.explore__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: 1rem;
}

.explore__card {
  display: flex;
  gap: 1rem;
  padding: 1rem;
}

.explore__text {
  display: grid;
  justify-items: start;
  align-content: start;
  gap: 0.4rem;
  min-width: 0;
}

.explore__name {
  font-size: 1.15rem;
}
</style>
