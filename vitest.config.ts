import { defineConfig, configDefaults } from 'vitest/config'
import { BaseSequencer, type TestSpecification } from 'vitest/node'
import { relative, resolve, sep } from 'path'
import { readFileSync } from 'fs'
import { canvasBridgePlugin } from './scripts/vite-plugin-canvas-bridge.mjs'
import { heavyFirst, pathsOfPart } from './scripts/ci/shard-by-weight.mjs'
import { quarantineExclude } from './scripts/host-quarantine.mjs'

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

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf-8')) as { build: { productName: string } }

export default defineConfig({
  // The name the app shows, as the build fills it in (src/shared/app-name.ts).
  define: { __APP_NAME__: JSON.stringify(pkg.build.productName) },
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
    // Vitest 5 clears every mock's calls before each test unless told not to;
    // these tests were written for Vitest 4, which kept them, so they still do.
    clearMocks: false,
    globals: true,
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx', 'tests/integration/**/*.test.ts', 'tests/wp1/**/*.test.ts', 'tests/wp1/**/*.test.tsx', 'tests/release/**/*.test.ts'],
    // `*.native.test.ts` load better-sqlite3 (built for Electron's ABI) and run
    // under Electron-as-Node via `npm run test:unit:native` — excluded here so
    // this system-Node run never tries to dlopen an Electron-ABI binary.
    // Files headed HOST QUARANTINE (links, ACLs, registry keys, real processes and
    // installers) run only on CI or a test VM, never on a developer's own machine:
    // scripts/host-quarantine.mjs (#830).
    exclude: [...configDefaults.exclude, '**/*.native.test.{ts,tsx}', ...quarantineExclude(__dirname, process.env)],
    environment: 'node',
    // home-isolation FIRST: tests never act on a real home (tests/helpers/home-isolation.ts).
    // waiting-guard LAST: a file that ends with a moment of a waiting part still registered fails in its own afterAll; a mounted part with no
    // moment left is not counted and cannot fire (tests/helpers/waiting-guard.ts, #836).
    setupFiles: ['tests/helpers/home-isolation.ts', 'tests/unit/setup.ts', 'tests/helpers/waiting-guard.ts'],
    // Forks, not worker threads: a worker thread keeps its own copy of the environment,
    // so the home redirect above would not reach os.homedir() (home-isolation.ts checks).
    pool: 'forks',
    // How a split run (--shard) divides the files; see WeightedShardSequencer above.
    sequence: { sequencer: WeightedShardSequencer },
    // Sweeps orphaned per-worker temp roots, a stray drive-root \mock (#559) and a
    // drive-root res\ask-mod built during the run (beta.34).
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
    // Four times that on Windows on Arm (the windows-11-arm CI runner, from
    // 2.1.3-beta.30, plan step L10.7). There a Windows PowerShell start whose
    // line runs a cmdlet by its bare name (Get-Acl, New-Object) or starts
    // with a word that is no command (secret-ref-shell-parse.test.ts's unsafe
    // lines) took about 20s, three times in a row, before and after compiling
    // its assemblies ahead (run 47526288791); one running .NET calls, or
    // naming the module (the app's Microsoft.PowerShell.Utility\New-Object),
    // under 2s. The real-rights tests' own reads no longer do that (run
    // 47530801883: owner-only-folders-real.test.ts 85s there, was 1173s),
    // but other suites must start such lines, and on Windows on Arm these
    // cases, which set no timeout of their own, took over 30s in run
    // 47531909140 (the lane's tip; times from its parts' logs):
    //   secret-ref-shell-parse.test.ts: "an escaped quote elsewhere on the
    //     line" 31.6s, "a token just outside a closed quote" 30.7s (and "a
    //     single-quoted token" 29.5s); the file 107s, against 22s on
    //     windows-2025;
    //   spawn-claude-launcher-lookup-powershell-2.test.ts: "Windows
    //     PowerShell 5.1, an exact resume, the lookup setting removed: the
    //     system node runs" 30.7s;
    //   spawn-claude-launcher-lookup-powershell-3.test.ts: "Windows
    //     PowerShell 5.1, the resume list with no node.exe found, the lookup
    //     setting removed: the system node runs" 30.7s.
    // Close below 30s there: spawn-claude-launcher-lookup-powershell.test.ts
    // (26.9s) and -4 (24.3s). Slower cases with a timeout of their own do
    // not lean on this budget: spawn-claude-user-args-powershell.test.ts
    // (94.1s; 600s of its own), spawn-claude-picker-node-powershell.test.ts
    // (32.0s; 180s of its own) and spawn-claude-agents-powershell.test.ts
    // (180s of its own). Re-read those before narrowing this budget. It
    // measures the runner, not the code.
    testTimeout: process.platform === 'win32' && process.arch === 'arm64' ? 120_000 : 30_000,
    // A hook has a test's limit (#1021). With the runner's own 10s a machine that
    // stands still for longer lets the test get through and stops its clean-up:
    // a macos-latest job gave no output for 18, 16, 11 and 11 s in one run.
    hookTimeout: process.platform === 'win32' && process.arch === 'arm64' ? 120_000 : 30_000,
    alias: {
      // Allow renderer store tests to import from src/renderer
      '@renderer': resolve(__dirname, 'src/renderer'),
    },
  },
})
