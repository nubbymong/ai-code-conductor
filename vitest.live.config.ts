import { defineConfig } from 'vitest/config'

// LIVE test packs (tests/live/): each drives real machines named in
// tests/live/hosts.local.json (gitignored — see hosts.example.json) over real
// ssh. Run one on demand, by file, e.g.
//   npx vitest run --config vitest.live.config.ts tests/live/remote-helper-device.live.ts --retry=0
// never part of CI (`vitest.config.ts` includes only tests/unit +
// tests/integration, and CI has no LAN). The old per-host statusline matrix and
// its `npm run test:live:ssh` went in 2.1.3-beta.40 with the old SSH path.
//
// Files run in parallel, one worker each (CCC_LIVE_WORKERS caps the count for
// small FROM boxes); tests inside a file stay ordered (maxConcurrency 1),
// because they share the remote state of the host they drive.
// Deliberately NOT under the home guard (tests/helpers/home-isolation.ts): these packs drive real ssh with the user's real keys.
export default defineConfig({
  test: {
    // Vitest 5 clears every mock's calls before each test unless told not to;
    // these tests were written for Vitest 4, which kept them, so they still do.
    clearMocks: false,
    include: ['tests/live/**/*.live.ts'],
    testTimeout: 240_000,
    hookTimeout: 60_000,
    pool: 'forks',
    maxConcurrency: 1,
    fileParallelism: true,
    ...(process.env.CCC_LIVE_WORKERS ? { maxWorkers: Number(process.env.CCC_LIVE_WORKERS) } : {}),
  },
})
