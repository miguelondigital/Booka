<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import type { Account } from '@shared/types'
import { api } from '@/data/api'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const state = ref<'working' | 'done' | 'error'>('working')
const error = ref<string | null>(null)
const verified = ref<Account | null>(null)

onMounted(async () => {
  const token = typeof route.query.token === 'string' ? route.query.token : ''
  // Keep the secret token out of the address bar and history.
  void router.replace({ name: 'verify-email' })
  if (!token) {
    error.value = 'This page needs the link from your confirmation email.'
    state.value = 'error'
    return
  }
  try {
    verified.value = await api.verifyEmail(token)
    // Update the header if this browser is signed in to that account.
    if (auth.account?.id === verified.value.id) auth.setAccount(verified.value)
    state.value = 'done'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not confirm your email.'
    state.value = 'error'
  }
})
</script>

<template>
  <div class="panel-page">
    <section class="panel card" aria-labelledby="verify-heading" aria-live="polite">
      <h1 id="verify-heading" class="panel__title">Confirm your email</h1>
      <p v-if="state === 'working'" class="muted">Confirming…</p>
      <template v-else-if="state === 'done' && verified">
        <p class="form-success">
          <strong>{{ verified.email }}</strong> is confirmed. You'll use it to sign in.
        </p>
        <RouterLink :to="{ name: auth.account ? 'home' : 'login' }" class="btn btn-primary">
          {{ auth.account ? 'Go to your clubs' : 'Sign in' }}
        </RouterLink>
      </template>
      <template v-else>
        <p class="form-error" role="alert">{{ error }}</p>
        <p class="muted">
          Signed in? You can send a new link from
          <RouterLink :to="{ name: 'account' }" class="link">your account</RouterLink>.
        </p>
      </template>
    </section>
  </div>
</template>
