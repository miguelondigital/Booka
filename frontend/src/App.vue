<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import AppHeader from './components/AppHeader.vue'
import LandingView from './views/LandingView.vue'
import VerifyEmailBanner from './components/VerifyEmailBanner.vue'
import { useAuthStore } from './stores/auth'
import { useClubStore } from './stores/club'

const auth = useAuthStore()
const clubStore = useClubStore()
const router = useRouter()
const route = useRoute()
const { account } = storeToRefs(auth)

async function logout() {
  await auth.logout()
  clubStore.$reset()
  await router.replace({ name: 'home' })
}
</script>

<template>
  <AppHeader :account="account" @logout="logout" />
  <VerifyEmailBanner
    v-if="account && !account.emailVerified && route.name !== 'verify-email'"
    :key="account.email"
    :account="account"
  />
  <main>
    <!-- Signed-out visitors at / get the landing page instead of Home. -->
    <LandingView v-if="!account && route.name === 'home'" />
    <RouterView v-else />
  </main>
</template>
