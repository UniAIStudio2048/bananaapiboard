// node scripts/importFrameMedia.mjs /path/to/delivery [--apply]
// Run in a clean, isolated checkout. Revert the resulting content commit to roll back.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import copy from '../src/frameTango/copy.json' with { type: 'json' }

const [, , source, mode] = process.argv
if (!source || source.startsWith('-') || (mode && mode !== '--apply')) throw new Error('Expected delivery directory and optional --apply')
const output = fileURLToPath(new URL('../src/frameTango/media/', import.meta.url))
const plan = []
function include(file, name) {
  const bytes = readFileSync(resolve(source, file))
  const dest = resolve(output, name)
  if (existsSync(dest)) {
    if (!readFileSync(dest).equals(bytes)) throw new Error('Refusing to overwrite ' + dest)
    return
  }
  plan.push({ dest, bytes })
}
for (const key of Object.keys(copy.en.templates)) include('art/template-' + key + '.webp', 'template-' + key + '.webp')
for (const key of ['amber', 'train', 'paper']) include('art/hero-' + key + '.webp', 'hero-' + key + '-still.webp')
for (const key of ['hero-amber', 'hero-amber-mobile', 'paper-valley', 'orbital-station']) {
  for (const ext of ['webp', 'mp4']) include('motion/public/' + key + '.' + ext, key + '.' + ext)
}
console.log(mode || 'dry run', plan.map(p => p.dest))
if (mode === '--apply') {
  mkdirSync(output, { recursive: true })
  for (const { dest, bytes } of plan) writeFileSync(dest, bytes, { flag: 'wx' })
}
