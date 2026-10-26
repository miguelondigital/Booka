<script setup lang="ts">
import { ref } from 'vue'
import type { Account } from '@shared/types'
import { api } from '@/data/api'

/** Reminds signed-in members to confirm their email (needed for password resets). */
defineProps<{ account: Account }>()

const state = ref<'idle' | 'sending' | 'sent' | 'error'>('idle')
const error = ref<string | null>(null)

async function resend() {
  state.value = 'sending'
  try {
    await api.resendVerification()
    state.value = 'sent'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not send the email.'
    state.value = 'error'
  }
}
</script>

<template>
  <div class="verify-banner" role="status">
    <div class="verify-banner__inner">
      <span v-if="state === 'sent'">
        Sent. Check <strong>{{ account.email }}</strong> for the confirmation link.
      </span>
      <span v-else-if="state === 'error'">{{ error }}</span>
      <span v-else>
        Please confirm your email, <strong>{{ account.email }}</strong
        >, so you can reset your password if you forget it.
      </span>
      <button
        v-if="state !== 'sent'"
        type="button"
        class="btn btn-ghost btn-sm"
        :disabled="state === 'sending'"
        @click="resend"
      >
        {{ state === 'sending' ? 'Sending…' : 'Resend link' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.verify-banner {
  background: var(--veil-soft);
  border-bottom: 1px solid var(--veil-line);
  color: var(--ink);
  font-size: 0.875rem;
}

.verify-banner__inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  max-width: 1160px;
  margin: 0 auto;
  padding: 0.55rem 1rem;
}

.verify-banner .btn {
  background: var(--surface);
}
</style>
