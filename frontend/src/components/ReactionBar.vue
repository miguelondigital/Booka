<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ReactionSummary } from '@shared/types'
import { REACTIONS } from '@shared/reactions'

/** Emoji reactions on a thread or reply: existing ones as toggles, plus a picker. */
const props = defineProps<{
  reactions: ReactionSummary[]
  label: string
  react: (emoji: string, active: boolean) => Promise<unknown>
}>()

const picking = ref(false)
const pending = ref(false)
const error = ref<string | null>(null)

const mine = computed(
  () => new Set(props.reactions.filter((item) => item.mine).map((item) => item.emoji)),
)

async function toggle(emoji: string) {
  if (pending.value) return
  pending.value = true
  error.value = null
  try {
    await props.react(emoji, !mine.value.has(emoji))
    picking.value = false
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not react.'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="reactions" role="group" :aria-label="`Reactions to ${label}`">
    <button
      v-for="item in reactions"
      :key="item.emoji"
      type="button"
      class="reaction"
      :class="{ 'reaction--mine': item.mine }"
      :aria-pressed="item.mine"
      :aria-label="`${item.emoji} ${item.count}${item.mine ? ', including you' : ''}`"
      :disabled="pending"
      @click="toggle(item.emoji)"
    >
      <span aria-hidden="true">{{ item.emoji }}</span>
      <span class="reaction__count">{{ item.count }}</span>
    </button>

    <button
      type="button"
      class="reaction reaction--add"
      :aria-expanded="picking"
      aria-label="Add a reaction"
      title="Add a reaction"
      :disabled="pending"
      @click="picking = !picking"
    >
      <span aria-hidden="true">{{ picking ? '×' : '☺︎+' }}</span>
    </button>

    <span v-if="picking" class="picker">
      <button
        v-for="emoji in REACTIONS"
        :key="emoji"
        type="button"
        class="reaction reaction--pick"
        :class="{ 'reaction--mine': mine.has(emoji) }"
        :aria-pressed="mine.has(emoji)"
        :aria-label="`React with ${emoji}`"
        :disabled="pending"
        @click="toggle(emoji)"
      >
        {{ emoji }}
      </button>
    </span>

    <span v-if="error" class="form-error reactions__error" role="alert">{{ error }}</span>
  </div>
</template>

<style scoped>
.reactions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
}

.reaction {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  min-height: 28px;
  padding: 0.1rem 0.5rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-2);
  font: inherit;
  font-size: 0.8125rem;
  line-height: 1;
  cursor: pointer;
}

.reaction:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
}

.reaction:disabled {
  cursor: progress;
  opacity: 0.7;
}

.reaction--mine {
  border-color: transparent;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.reaction--add {
  color: var(--ink-3);
}

.reaction__count {
  font-variant-numeric: tabular-nums;
}

.picker {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 0.2rem;
  padding: 0.15rem;
  border-radius: 999px;
  background: var(--surface-2);
}

.reaction--pick {
  font-size: 1rem;
  padding-inline: 0.4rem;
}

.reactions__error {
  flex-basis: 100%;
  font-size: 0.8125rem;
}
</style>
