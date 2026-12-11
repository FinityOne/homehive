// Copies MapLibre's web worker into public/ so the browser can fetch it.
//
//   npm run maplibre:worker     (runs automatically before dev and build)
//
// ## Why this exists
//
// MapLibre does its tile parsing in a web worker, and builds that worker's URL
// relative to its own module URL: `new URL('./maplibre-gl-worker.mjs', …)`.
// Under Turbopack the library is bundled into a chunk and that sibling file is
// never emitted, so the URL 404s. The failure is quiet in the worst way — the
// map canvas initialises, `maplibregl.Map` reports no error to the page, the
// style and sprite requests even succeed, and then **not one vector tile is
// ever requested** because nothing is there to parse them. You get a blank
// grey rectangle and a single "Worker failed to load" line in the console.
//
// So the worker is served as a static asset and pointed at with
// `setWorkerUrl` (see `attachBasemap` in src/lib/mapChrome.ts).
//
// ## Why a copy and not a checked-in file
//
// The worker must match the installed maplibre-gl exactly; a stale copy from
// an older version is a subtle, hard-to-attribute breakage. Copying on every
// dev start and every build means it cannot drift, and `public/maplibre/` is
// gitignored so nobody edits it by hand or reviews half a megabyte of minified
// JavaScript in a diff.

import { createRequire } from 'node:module'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)

const pkgPath = require.resolve('maplibre-gl/package.json')
const { version } = JSON.parse(readFileSync(pkgPath, 'utf8'))
const dist = join(dirname(pkgPath), 'dist')

const outDir = join(process.cwd(), 'public', 'maplibre')
mkdirSync(outDir, { recursive: true })

const WORKER = 'maplibre-gl-worker.mjs'
copyFileSync(join(dist, WORKER), join(outDir, WORKER))

// A stamp so a human looking at the folder can tell what produced it, and so
// a mismatched copy is obvious rather than needing a byte comparison.
writeFileSync(
  join(outDir, 'VERSION'),
  `maplibre-gl ${version}\ncopied by scripts/sync-maplibre-worker.mjs — do not edit, do not commit\n`,
)

console.log(`maplibre worker synced (maplibre-gl ${version}) → public/maplibre/${WORKER}`)
