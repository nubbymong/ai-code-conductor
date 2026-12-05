import { defineConfig, configDefaults } from 'vitest/config'
import { BaseSequencer, type TestSpecification } from 'vitest/node'
import { relative, resolve, sep } from 'path'
import { canvasBridgePlugin } from './scripts/vite-plugin-canvas-bridge.mjs'
import { heavyFirst, pathsOfPart } from './scripts/ci/shard-by-weight.mjs'

/** `--shard=i/n`, which only the Windows CI parts pass (ci.yml): the few files
 *  that start many Windows PowerShell processes are spread across the parts by
 *  weight, and every other file is split as vitest splits it; inside a part
 *  those files start first (scripts/ci/shard-by-weight.mjs). A run that is not
 *  split keeps vitest's own order, untouched. */
export class WeightedShardSequencer extends BaseSequencer {
  private pathOf(spec: TestSpecification): string {
    return relative(this.ctx.config.root, spec.moduleId).split(sep).join('/')
  }

  async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { shard } = this.ctx.config
    if (!shard) return files
    const chosen = new Set(pathsOfPart([...new Set(files.map((f) => this.pathOf(f)))], shard.index, shard.count))
    return files.filter((spec) => chosen.has(this.pathOf(spec)))
  }

  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const sorted = await super.sort(files)
    return this.ctx.config.shard ? heavyFirst(sorted, (f: TestSpecification) => this.pathOf(f)) : sorted
  }
}

export default defineConfig({
  // Tests drive the SAME bundled bridge string the app serves — no second,
  // hand-maintained copy of the in-page script to drift.
  plugins: [canvasBridgePlugin()],
  // vitest's cache in this checkout, not in node_modules (#232). Every run reads
  // back <cacheDir>/vitest/<hash>/results.json to order its files (failed first,
  // then slowest), and worktrees that share one junctioned node_modules shared that
  // file, so one checkout's results ordered another's run. Ignored by .gitignore.
  cacheDir: '.vite-cache',
  esbuild: {
    jsx: 'automatic',
    jsxImportSource: 'react',
  },
  test: {
    globals: true,
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx', 'tests/integration/**/*.test.ts', 'tests/wp1/**/*.test.ts', 'tests/wp1/**/*.test.tsx'],
    // `*.native.test.ts` load better-sqlite3 (built for Electron's ABI) and run
    // under Electron-as-Node via `npm run test:unit:native` — excluded here so
    // this system-Node run never tries to dlopen an Electron-ABI binary.
    exclude: [...configDefaults.exclude, '**/*.native.test.{ts,tsx}'],
    environment: 'node',
    // home-isolation FIRST: tests never act on a real home (tests/helpers/home-isolation.ts).
    setupFiles: ['tests/helpers/home-isolation.ts', 'tests/unit/setup.ts'],
    // Forks, not worker threads: a worker thread keeps its own copy of the environment,
    // so the home redirect above would not reach os.homedir() (home-isolation.ts checks).
    pool: 'forks',
    // How a split run (--shard) divides the files; see WeightedShardSequencer above.
    sequence: { sequencer: WeightedShardSequencer },
    // Sweeps orphaned per-worker temp roots + a stray drive-root \mock (#559).
    globalSetup: ['tests/global-setup.ts'],
    // Integration tests (e.g. hooks synthetic path) spin up a real loopback
    // HTTP server and can take longer than a unit-test budget.
    //
    // 30s, raised from 10s (backlog item 44 — "identify the flaky test").
    //
    // The flake was never one test. A handful of MAIN-PROCESS suites do real
    // filesystem work and shell out to `icacls` to apply and read back Windows
    // DACLs — `harden-dir-acl-windows`, `canvas-plugin`, the `account-profiles`
    // group. Each icacls call is a process spawn, they are serialised by the
    // filesystem, and a single one can take seconds on a machine that is busy.
    // Run alone, `canvas-plugin.test.ts` takes ~41s for eleven tests and passes;
    // run alongside 590 other files on a loaded box, individual cases crossed
    // 10s and were reported as failures.
    //
    // So the symptom was "one full run reported a failure, every run since is
    // green" — an assertion never failed, a stopwatch did. A budget that a real,
    // passing test cannot meet on a busy machine does not measure correctness;
    // it measures how much else was running, and it costs someone an
    // investigation every time it fires. 30s is still far below the point where
    // a genuinely hung test would go unnoticed.
    //
    // Ten times that on Windows on Arm (the windows-11-arm CI runner, from
    // 2.1.3-beta.30, plan step L10.7): there a Windows PowerShell start that
    // runs a cmdlet from a module it loads on first use (Get-Acl, New-Object)
    // costs about 20s, a fixed wait (run 47526288791 timed one start and
    // Get-Acl at 22.5-23s, three times in a row, before and after compiling
    // its assemblies ahead; a start running only .NET calls took under 1s in
    // run 47528301969), and the real-rights tests start many. Run
    // 47523237743: one SDDL read 0.35s on windows-2025 and 18.9s there;
    // owner-only-folders-real.test.ts 88s on x64, with nine cases past 30s
    // on Arm, each under 10s on x64. The tests' own reads load no module
    // now; the product's do. The budget measured the runner, not the code.
    testTimeout: process.platform === 'win32' && process.arch === 'arm64' ? 300_000 : 30_000,
    alias: {
      // Allow renderer store tests to import from src/renderer
      '@renderer': resolve(__dirname, 'src/renderer'),
    },
  },
})
