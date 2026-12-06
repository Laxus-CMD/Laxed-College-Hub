/** The routes of the Vercel deployment, as a plain function so a test can read them without a build. */
export type Route = { src?: string; headers?: Record<string, string>; dest?: string; continue?: boolean; handle?: string }

export function siteRoutes(headers: Record<string, string>): Route[] {
  return [
    {
      // The API sets its own, stricter headers.
      src: '^/(?!api(?:/|$)).*$',
      headers,
      continue: true,
    },
    { src: '^/assets/(.*)$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
    // The worker and the manifest are checked for changes on every load, so a new version is found at once.
    { src: '^/sw[.]js$', headers: { 'Cache-Control': 'no-cache', 'Content-Type': 'text/javascript; charset=utf-8' }, continue: true },
    { src: '^/manifest[.]webmanifest$', headers: { 'Cache-Control': 'no-cache', 'Content-Type': 'application/manifest+json' }, continue: true },
    { src: '^/api(?:/.*)?$', dest: '/api' },
    { handle: 'filesystem' },
  ]
}
