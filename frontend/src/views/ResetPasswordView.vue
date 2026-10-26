<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { LIMITS, validateNewPassword } from '@shared/validation'
import { api } from '@/data/api'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const token = ref('')
const password = ref('')
const confirmation = ref('')
const error = ref<string | null>(null)
const submitting = ref(false)

onMounted(() => {
  token.value = typeof route.query.token === 'string' ? route.query.token : ''
  // Keep the secret token out of the address bar and history.
  if (token.value) void router.replace({ name: 'reset-password' })
})

async function onSubmit() {
  error.value =
    validateNewPassword(password.value) ??
    (password.value === confirmation.value ? null : "The two passwords don't match.")
  if (error.value) return
  submitting.value = true
  try {
    auth.setAccount(await api.resetPassword(token.value, password.value))
    await router.replace({ name: 'home' })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not reset your password.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="panel-page">
    <section class="panel card" aria-labelledby="reset-heading">
      <h1 id="reset-heading" class="panel__title">Choose a new password</h1>
      <template v-if="!token">
        <p class="form-error" role="alert">
          This page needs the link from your reset email. Request a new one if it expired.
        </p>
        <RouterLink :to="{ name: 'forgot-password' }" class="link">Request a reset link</RouterLink>
      </template>
      <form v-else class="stack" novalidate @submit.prevent="onSubmit">
        <p class="page-lede">You'll be signed out everywhere else once it's changed.</p>
        <div class="field">
          <label for="reset-password">New password</label>
          <input
            id="reset-password"
            v-model="password"
            class="input"
            type="password"
            autocomplete="new-password"
            :minlength="LIMITS.passwordMin"
            :maxlength="LIMITS.passwordMax"
            required
          />
          <p class="muted">At least {{ LIMITS.passwordMin }} characters.</p>
        </div>
        <div class="field">
          <label for="reset-confirm">Repeat new password</label>
          <input
            id="reset-confirm"
            v-model="confirmation"
            class="input"
            type="password"
            autocomplete="new-password"
            :maxlength="LIMITS.passwordMax"
            required
          />
        </div>
        <p v-if="error" class="form-error" role="alert">
          {{ error }}
          <RouterLink
            v-if="/expired|invalid/i.test(error)"
            :to="{ name: 'forgot-password' }"
            class="link"
          >
            Request a new link
          </RouterLink>
        </p>
        <button type="submit" class="btn btn-primary" :disabled="submitting">
          {{ submitting ? 'Saving…' : 'Save new password' }}
        </button>
      </form>
    </section>
  </div>
</template>
