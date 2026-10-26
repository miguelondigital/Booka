<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { LIMITS, validateEmail } from '@shared/validation'
import { api } from '@/data/api'

const email = ref('')
const error = ref<string | null>(null)
const sent = ref(false)
const submitting = ref(false)

async function onSubmit() {
  error.value = validateEmail(email.value)
  if (error.value) return
  submitting.value = true
  try {
    await api.forgotPassword(email.value)
    sent.value = true
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Something went wrong. Try again.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="panel-page">
    <section class="panel card" aria-labelledby="forgot-heading">
      <h1 id="forgot-heading" class="panel__title">Reset your password</h1>
      <template v-if="sent">
        <p class="form-success" role="status">
          If an account uses <strong>{{ email.trim() }}</strong
          >, we've sent it a link to choose a new password. The link works once and expires in an
          hour.
        </p>
        <p class="muted">No email? Check your spam folder, or try again in a few minutes.</p>
        <RouterLink :to="{ name: 'login' }" class="link">Back to sign in</RouterLink>
      </template>
      <form v-else class="stack" novalidate @submit.prevent="onSubmit">
        <p class="page-lede">Enter the email you sign in with and we'll send you a reset link.</p>
        <div class="field">
          <label for="forgot-email">Email</label>
          <input
            id="forgot-email"
            v-model="email"
            class="input"
            type="email"
            autocomplete="email"
            inputmode="email"
            :maxlength="LIMITS.emailMax"
            required
          />
        </div>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <button type="submit" class="btn btn-primary" :disabled="submitting">
          {{ submitting ? 'Sending…' : 'Send reset link' }}
        </button>
        <RouterLink :to="{ name: 'login' }" class="link">Back to sign in</RouterLink>
      </form>
    </section>
  </div>
</template>
