import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
import { setUnauthorizedHandler } from './data/http'
import { useAuthStore } from './stores/auth'
import { useClubStore } from './stores/club'
import '@fontsource-variable/eb-garamond'
import '@fontsource-variable/eb-garamond/wght-italic.css'
import '@fontsource-variable/source-sans-3'
import './assets/main.css'

const app = createApp(App)

app.use(createPinia())
app.use(router)

// Session expired or ended elsewhere: clear local state and ask to sign in again.
setUnauthorizedHandler(() => {
  useAuthStore().sessionEnded()
  useClubStore().$reset()
  const current = router.currentRoute.value
  if (current.meta.requiresAuth) {
    void router.replace({ name: 'login', query: { redirect: current.fullPath } })
  }
})

// Optional error tracking. Loaded only when a DSN was set at build time, so
// the Sentry SDK isn't downloaded otherwise. Sends no user data or URLs' query strings.
const sentryDsn = import.meta.env.VITE_SENTRY_DSN
if (sentryDsn) {
  void import('@sentry/vue').then((Sentry) =>
    Sentry.init({
      app,
      dsn: sentryDsn,
      environment: import.meta.env.MODE,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        urlQueryParams: false,
      },
      tracesSampleRate: 0,
    }),
  )
}

app.mount('#app')
