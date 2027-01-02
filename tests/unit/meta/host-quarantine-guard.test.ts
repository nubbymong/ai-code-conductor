import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { GATE_LINE, hasHeader, quarantinedFiles, quarantineExclude, quarantineRuns } from '../../../scripts/host-quarantine.mjs'

/**
 * #830: a plain `vitest run` on a developer's own machine ran every suite headed
 * as quarantined: real NSIS installers, junctions, a probe registry key. The
 * header said "never run on the owner's machine" and nothing enforced it. Both
 * vitest configs now leave those files out unless the run is on GitHub Actions
 * or a deliberate test-VM run, and each file's own gate throws before anything
 * in it runs where the configs do not reach. This file only reads files; the
 * gate is evaluated here, never by loading a quarantined file.
 */

const ROOT = resolve(__dirname, '..', '..', '..')
const SELF = 'tests/unit/meta/host-quarantine-guard.test.ts'

describe('which runs may start a quarantined suite', () => {
  it('only GitHub Actions (GITHUB_ACTIONS=true) or a test VM that asks with CCC_HOST_QUARANTINE=run', () => {
    expect(quarantineRuns({ GITHUB_ACTIONS: 'true' })).toBe(true)
    expect(quarantineRuns({ CCC_HOST_QUARANTINE: 'run' })).toBe(true)
  })

  it('never a workstation run: CI=true alone (set to turn watch mode off) and near misses do not count', () => {
    expect(quarantineRuns({})).toBe(false)
    for (const env of [{ CI: 'true' }, { CI: '1' }, { GITHUB_ACTIONS: '1' }, { GITHUB_ACTIONS: 'TRUE' }, { CCC_HOST_QUARANTINE: '1' }, { CCC_HOST_QUARANTINE: 'true' }, { CCC_HOST_QUARANTINE: 'Run' }]) {
      expect(quarantineRuns(env), JSON.stringify(env)).toBe(false)
    }
  })
})

describe('the gate each quarantined file carries', () => {
  // The line is evaluated as written, against a stand-in vi and env: the same switch as quarantineRuns.
  const gate = (env: Record<string, string>): void => {
    const run = new Function('vi', 'process', GATE_LINE)
    run({ hoisted: (f: () => void) => f() }, { env })
  }

  it('throws on a workstation, before anything else in the file runs', () => {
    expect(() => gate({})).toThrow(/runs only on GitHub Actions or a test VM.*Nothing in it was started/)
    expect(() => gate({ CI: 'true' })).toThrow()
  })

  it('lets the file load on GitHub Actions and on a test VM run', () => {
    expect(() => gate({ GITHUB_ACTIONS: 'true' })).not.toThrow()
    expect(() => gate({ CCC_HOST_QUARANTINE: 'run' })).not.toThrow()
  })

  it('is a vi.hoisted call, which vitest lifts above the file\'s imports and any later vi.hoisted', () => {
    // Its place (straight after the header, nothing hoisted before it, vi imported
    // where the file imports from vitest) is held by host-quarantine-headers.test.ts.
    expect(GATE_LINE.startsWith('vi.hoisted(() => {')).toBe(true)
    expect(GATE_LINE.endsWith('})')).toBe(true)
  })
})

describe('the files a workstation run leaves out', () => {
  const files = quarantinedFiles(ROOT)

  it('reads a real tree, across unit, integration and wp1', () => {
    expect(files.length).toBeGreaterThan(150)
    expect(files).toContain('tests/unit/main/installer-nsis-behaviour.test.ts')
    expect(files).toContain('tests/integration/claude-cli-conformance.test.ts')
    expect(files).toContain('tests/wp1/claude-characterization.test.ts')
    expect(files).not.toContain(SELF)
  })

  it('lists only marked files, sorted, as forward-slash paths that vitest matches as themselves', () => {
    for (const p of files) expect(hasHeader(readFileSync(join(ROOT, p), 'utf8')), p).toBe(true)
    expect([...files].sort()).toEqual(files)
    // test.exclude takes glob patterns: a name with a glob character would not match itself.
    expect(files.filter((p) => !/^tests\/[A-Za-z0-9._\-/]+$/.test(p))).toEqual([])
  })
})

describe('what a config adds to test.exclude', () => {
  it('on a workstation: every quarantined file, and one line that says how many are marked and where they run', () => {
    const say = vi.fn()
    const out = quarantineExclude(ROOT, {}, say)
    expect(out).toEqual(quarantinedFiles(ROOT))
    expect(say).toHaveBeenCalledOnce()
    expect(say.mock.calls[0][0]).toContain(`the ${out.length} test files marked with it are left out`)
    expect(say.mock.calls[0][0]).toContain('CCC_HOST_QUARANTINE=run')
  })

  it('on GitHub Actions or a test VM run: nothing, and nothing said', () => {
    for (const env of [{ GITHUB_ACTIONS: 'true' }, { CCC_HOST_QUARANTINE: 'run' }]) {
      const say = vi.fn()
      expect(quarantineExclude(ROOT, env, say)).toEqual([])
      expect(say).not.toHaveBeenCalled()
    }
  })
})

describe('both vitest configs apply it', () => {
  for (const config of ['vitest.config.ts', 'vitest.native.config.ts']) {
    it(`${config} spreads quarantineExclude(__dirname, process.env) into test.exclude`, () => {
      const src = readFileSync(join(ROOT, config), 'utf8')
      expect(src).toMatch(/import \{ quarantineExclude \} from '\.\/scripts\/host-quarantine\.mjs'/)
      expect(src).toMatch(/^\s*exclude: \[\.\.\.configDefaults\.exclude,[^\n]*\.\.\.quarantineExclude\(__dirname, process\.env\)\],\r?$/m)
    })
  }
})
