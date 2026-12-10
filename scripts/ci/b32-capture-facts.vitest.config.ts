import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

// The beta.32 capture run's facts (plan 2.1.3-beta.32 lane L11 step L11.1):
// tests/integration/b32-capture-facts.capture.ts, which reads the frames
// scripts/ci/b32-capture.cjs and the sign-in tab recorded and prints each
// fact. Its own config, so no push or pull request run loads it: the unit
// config (vitest.config.ts) takes *.test.ts only, and only ci.yml's capture
// steps, on a dispatch that sets b32_capture, run it (the driver's facts
// part). The unit config's setup files and environment (the file reads under
// jsdom by its own docblock), one file, no retry.
export default defineConfig({
  root: resolve(__dirname, '..', '..'),
  cacheDir: '.vite-cache',
  test: {
    // Vitest 5 clears every mock's calls before each test unless told not to;
    // these tests were written for Vitest 4, which kept them, so they still do.
    clearMocks: false,
    globals: true,
    include: ['tests/integration/b32-capture-facts.capture.ts'],
    environment: 'node',
    setupFiles: ['tests/helpers/home-isolation.ts', 'tests/unit/setup.ts'],
    globalSetup: ['tests/global-setup.ts'],
    pool: 'forks',
    testTimeout: 300_000,
    fileParallelism: false,
    retry: 0,
  },
})
