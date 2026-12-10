import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

// The beta.32 capture run's sign-in tab (fact F11, plan 2.1.3-beta.32 lane
// L11 step L11.1): tests/integration/b32-capture-sign-in.capture.ts, which
// drives real ssh against the CI runner's own sshd with the run's own key.
// Its own config, with the live files' settings (vitest.live.config.ts): no
// home guard, one file at a time, no retry. Neither vitest.config.ts (which
// takes *.test.ts only) nor the live config picks the file up, so only
// ci.yml's capture step, on a dispatch that sets b32_capture, runs it.
export default defineConfig({
  root: resolve(__dirname, '..', '..'),
  test: {
    // Vitest 5 clears every mock's calls before each test unless told not to;
    // these tests were written for Vitest 4, which kept them, so they still do.
    clearMocks: false,
    include: ['tests/integration/b32-capture-sign-in.capture.ts'],
    testTimeout: 240_000,
    hookTimeout: 120_000,
    pool: 'forks',
    maxConcurrency: 1,
    fileParallelism: false,
    retry: 0,
  },
})
