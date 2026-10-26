/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Sentry DSN for browser error reporting; optional, read at build time. */
  readonly VITE_SENTRY_DSN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
