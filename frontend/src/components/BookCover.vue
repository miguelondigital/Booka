<script setup lang="ts">
import { ref, watch } from 'vue'
import { coverUrl } from '@shared/books'

/** A book's Open Library cover, or a drawn placeholder with the title. */
const props = withDefaults(
  defineProps<{ title: string; coverId: number | null; size?: 'xs' | 'sm' | 'md' }>(),
  { size: 'sm' },
)

const failed = ref(false)
watch(
  () => props.coverId,
  () => (failed.value = false),
)
</script>

<template>
  <div class="cover" :class="`cover--${size}`" aria-hidden="true">
    <img
      v-if="coverId && !failed"
      class="cover__image"
      :src="coverUrl(coverId, size === 'md' ? 'M' : 'S')"
      alt=""
      loading="lazy"
      @error="failed = true"
    />
    <span v-else>{{ title }}</span>
  </div>
</template>

<style scoped>
.cover {
  flex: none;
  display: grid;
  place-items: end start;
  overflow: hidden;
  background:
    linear-gradient(90deg, rgb(0 0 0 / 18%) 0 3px, transparent 3px),
    linear-gradient(160deg, #3b6f60, #1f3d35);
  color: #f3ead8;
  font-family: var(--font-serif);
  font-weight: 700;
  line-height: 1.1;
}

.cover__image {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cover:has(.cover__image) {
  padding: 0;
  background: var(--surface-2);
}

.cover--xs {
  width: 2rem;
  height: 2.9rem;
  padding: 0.2rem;
  border-radius: 2px 4px 4px 2px;
  font-size: 0.35rem;
}

.cover--sm {
  width: 2.6rem;
  height: 3.7rem;
  padding: 0.3rem;
  border-radius: 3px 6px 6px 3px;
  font-size: 0.45rem;
}

.cover--md {
  width: 3.6rem;
  height: 5.1rem;
  padding: 0.4rem;
  border-radius: 4px 8px 8px 4px;
  font-size: 0.55rem;
  line-height: 1.15;
  box-shadow: 0 6px 14px rgb(31 61 53 / 30%);
}
</style>
