// Checks a build made with BASE_PATH: the page links, the worker and the manifest must point under it.
// Usage: node scripts/check-base-path.ts <dist folder> <base path>
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const [dist, base] = process.argv.slice(2)
if (!dist || !base) throw new Error('Usage: check-base-path.ts <dist> <base>')
const html = readFileSync(path.join(dist, 'index.html'), 'utf8')
const problems: string[] = []
for (const href of ['manifest.webmanifest', 'icons/apple-touch-icon.png']) {
  if (!html.includes(`href="${base}${href}"`)) problems.push(`index.html does not link ${base}${href}`)
}
for (const file of ['sw.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png']) {
  if (!existsSync(path.join(dist, file))) problems.push(`${file} is missing from the build`)
}
const entry = html.match(/assets\/([^"]+\.js)/)?.[1]
if (!entry) throw new Error('index.html does not load an app bundle')
const main = readFileSync(path.join(dist, 'assets', entry), 'utf8')
if (!main.includes('sw.js')) problems.push('the app bundle does not register sw.js')
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('Base path build looks right.')
