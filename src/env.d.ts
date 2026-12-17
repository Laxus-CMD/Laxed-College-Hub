interface ImportMetaEnv {
  /** Public Google OAuth client id for Sign in with Google. */
  readonly VITE_GOOGLE_CLIENT_ID?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** The app's version, set by the build. */
declare const __APP_VERSION__: string
