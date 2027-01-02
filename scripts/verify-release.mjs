// Unified release gate — one command that verifies a build is releasable.
//
//   node scripts/verify-release.mjs            # typecheck, then the unit suite
//
// Two fail-fast phases, non-zero exit on any failure:
//   1. typecheck  (npm run typecheck)
//   2. unit suite (vitest, default config)
//
// A third phase, the live SSH statusline matrix, ran here until 2.1.3-beta.40;
// it went with the old SSH path it drove (its packs, tests/live/ssh-statusline-*,
// were retired earlier). Whether a build works across real machines is checked
// by tests/live/remote-helper-device.live.ts, run on its own, by hand.
//
// vitest is invoked as `node node_modules/vitest/vitest.mjs` — never npx/.cmd —
// so an argument reaches it literally, with no shell mangling.
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const VITEST = join(REPO, 'node_modules', 'vitest', 'vitest.mjs')

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: REPO, stdio: 'inherit', shell: !!opts.shell, env: process.env })
    child.on('close', (code) => resolve({ code: code ?? 1 }))
    child.on('error', (e) => { process.stderr.write(String(e) + '\n'); resolve({ code: 1 }) })
  })
}

function banner(t) { console.log(`\n${'═'.repeat(64)}\n  ${t}\n${'═'.repeat(64)}`) }

async function main() {
  banner('Phase 1 — typecheck')
  const tc = await run('npm', ['run', 'typecheck'], { shell: true })
  if (tc.code !== 0) { console.error('\n❌ typecheck failed — gate stops here.'); process.exit(1) }

  banner('Phase 2 — unit suite')
  const unit = await run(process.execPath, [VITEST, 'run'])
  if (unit.code !== 0) { console.error('\n❌ unit suite failed — gate stops here.'); process.exit(1) }

  console.log('\n✅ typecheck + unit green.')
  process.exit(0)
}

main().catch((e) => { console.error(e); process.exit(1) })
