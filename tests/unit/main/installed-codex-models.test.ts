// aicc_planning#362: main reads the installed Codex's own model list and
// hands it to the model registry, so the Codex picker, the Codex launch's
// effort check and Sentinel all offer that list. The accounts service is
// faked: no process starts, no folder is made (the registry's resources
// folder is a path that is never created), no network is touched.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }))

import {
  followInstalledCodexModels, readInstalledCodexModels, installedCodexModelReadsInFlight, type CodexModelListAnswer,
  keepAccountModelList, keptAccountModels, withAccountModelLists, _resetAccountModelListsForTest,
} from '../../../src/main/installed-codex-models'
import { _initRegistryForTest, getRegistry, onRegistryReload, setInstalledCodexModels } from '../../../src/main/model-registry-service'
import { buildModelPickerRows, codexEffortRuns } from '../../../src/shared/model-registry'

const NEVER_MADE = path.join(os.tmpdir(), `ccc-c9-registry-never-made-${process.pid}`)
const tick = async (): Promise<void> => { for (let i = 0; i < 4; i++) await new Promise<void>((r) => setImmediate(r)) }
const codexRows = (): string[] => buildModelPickerRows(getRegistry(), 'codex').map((r) => r.value)

const listed = (version: string, ids: string[]): CodexModelListAnswer => ({
  ok: true,
  catalogue: { ok: true, version, models: ids.map((id) => ({ id, label: id.toUpperCase(), efforts: id === 'gpt-7-nova' ? ['low', 'medium'] : ['low', 'medium', 'high'] })) },
})

/** A fake accounts service: what it found of Codex, and the reads it answered. */
function fakeService(found: Record<string, unknown> | null) {
  const listeners = new Set<() => void>()
  const svc = {
    found,
    answer: listed('0.180.0', ['gpt-7-nova', 'gpt-5.5']) as CodexModelListAnswer,
    hold: null as Promise<void> | null,
    reads: 0,
    snapshot: () => ({ providers: svc.found ? [{ providerId: 'claude', enabled: true, discoveryState: 'found' }, { providerId: 'codex', ...svc.found }] : [] }),
    subscribe: (l: () => void) => { listeners.add(l); return () => listeners.delete(l) },
    readModelCatalogue: async () => { svc.reads++; if (svc.hold) await svc.hold; return svc.answer },
    changed: () => { for (const l of listeners) l() },
  }
  return svc
}
const FOUND = { enabled: true, discoveryState: 'found', version: '0.180.0', compatibility: 'too-new' }

beforeEach(() => {
  _initRegistryForTest(NEVER_MADE)
})

describe('the installed Codex\'s model list reaches the registry (aicc_planning#362)', () => {
  it('Codex found: one read, and the picker offers its list, a model the registry lacks with its own levels', async () => {
    const before = codexRows()
    expect(before).not.toContain('gpt-7-nova')
    const svc = fakeService(FOUND)
    followInstalledCodexModels(svc as never)
    await tick()
    expect(svc.reads).toBe(1)
    expect(codexRows()).toEqual(['gpt-7-nova', 'gpt-5.5'])
    expect(getRegistry().installedCodex).toEqual({ version: '0.180.0' })
    expect(codexEffortRuns(getRegistry(), 'gpt-7-nova', 'medium')).toBe(true)
    expect(codexEffortRuns(getRegistry(), 'gpt-7-nova', 'high')).toBe(false)
    // Another change that leaves Codex as it was reads nothing again.
    svc.changed()
    await tick()
    expect(svc.reads).toBe(1)
  })

  it('a read that fails, Codex off, or Codex not found: the registry alone', async () => {
    const failing = fakeService(FOUND)
    failing.answer = { ok: true, catalogue: { ok: false, code: 'unreadable', detail: 'x' } }
    const before = codexRows()
    followInstalledCodexModels(failing as never)
    await tick()
    expect(failing.reads).toBe(1)
    expect(codexRows()).toEqual(before)
    expect(getRegistry().installedCodex).toBeUndefined()
    for (const codex of [{ ...FOUND, enabled: false }, { enabled: true, discoveryState: 'missing', compatibility: 'unknown' }, null]) {
      _initRegistryForTest(NEVER_MADE)
      const svc = fakeService(codex)
      followInstalledCodexModels(svc as never)
      await tick()
      expect(svc.reads, JSON.stringify(codex)).toBe(0)
      expect(codexRows()).toEqual(before)
    }
  })

  it('a list read earlier goes when Codex is switched off, and comes back when it is on again', async () => {
    const svc = fakeService(FOUND)
    const before = codexRows()
    followInstalledCodexModels(svc as never)
    await tick()
    expect(codexRows()).toEqual(['gpt-7-nova', 'gpt-5.5'])
    svc.found = { ...FOUND, enabled: false }
    svc.changed()
    await tick()
    expect(codexRows()).toEqual(before)
    svc.found = FOUND
    svc.changed()
    await tick()
    expect(svc.reads).toBe(2)
    expect(codexRows()).toEqual(['gpt-7-nova', 'gpt-5.5'])
  })

  it('another version found is read again; a read that a switch-off overtook is not used', async () => {
    const svc = fakeService(FOUND)
    followInstalledCodexModels(svc as never)
    await tick()
    let release!: () => void
    svc.hold = new Promise<void>((r) => { release = r })
    svc.answer = listed('0.181.0', ['gpt-7-terra'])
    svc.found = { ...FOUND, version: '0.181.0' }
    svc.changed()
    await tick()
    expect(svc.reads).toBe(2)
    // Switched off while that read runs: its answer is dropped.
    svc.found = { ...FOUND, version: '0.181.0', enabled: false }
    svc.changed()
    await tick()
    release()
    await tick()
    expect(codexRows()).not.toContain('gpt-7-terra')
    expect(getRegistry().installedCodex).toBeUndefined()
  })

  it('a read counts as Codex in use from its start to its end', async () => {
    const svc = fakeService(FOUND)
    let release!: () => void
    svc.hold = new Promise<void>((r) => { release = r })
    const done = readInstalledCodexModels(svc as never, { fresh: true })
    expect(installedCodexModelReadsInFlight()).toBe(1)
    release()
    await done
    expect(installedCodexModelReadsInFlight()).toBe(0)
  })

  it('Sentinel\'s start-up read joins the one in flight, then takes its answer: one run of Codex for a start', async () => {
    const svc = fakeService(FOUND)
    let release!: () => void
    svc.hold = new Promise<void>((r) => { release = r })
    followInstalledCodexModels(svc as never)
    await tick()
    const joined = readInstalledCodexModels(svc as never, { fresh: false })
    release()
    expect(await joined).toEqual(svc.answer)
    expect(await readInstalledCodexModels(svc as never, { fresh: false })).toEqual(svc.answer)
    expect(svc.reads).toBe(1)
    // A Re-run reads again.
    await readInstalledCodexModels(svc as never, { fresh: true })
    expect(svc.reads).toBe(2)
  })

  it("a start-up read that began before Codex was found is the picker's list: still one run of Codex", async () => {
    const svc = fakeService({ enabled: true, discoveryState: 'unchecked', compatibility: 'unknown' })
    followInstalledCodexModels(svc as never)
    await tick()
    let release!: () => void
    svc.hold = new Promise<void>((r) => { release = r })
    const asked = readInstalledCodexModels(svc as never, { fresh: false })
    svc.found = FOUND
    svc.changed()
    await tick()
    release()
    expect(await asked).toEqual(svc.answer)
    await tick()
    expect(svc.reads).toBe(1)
    expect(codexRows()).toEqual(['gpt-7-nova', 'gpt-5.5'])
    expect(await readInstalledCodexModels(svc as never, { fresh: false })).toEqual(svc.answer)
    expect(svc.reads).toBe(1)
  })

  it('a read in flight that answers for another version than the one now found is read again', async () => {
    const svc = fakeService({ enabled: true, discoveryState: 'unchecked', compatibility: 'unknown' })
    // Each read's answer is fixed when it starts: the first is another version's.
    const answers: CodexModelListAnswer[] = [listed('0.179.0', ['gpt-7-terra']), listed('0.180.0', ['gpt-7-nova', 'gpt-5.5'])]
    svc.readModelCatalogue = async () => { const a = answers[svc.reads++]; if (svc.hold) await svc.hold; return a }
    followInstalledCodexModels(svc as never)
    await tick()
    let release!: () => void
    svc.hold = new Promise<void>((r) => { release = r })
    const asked = readInstalledCodexModels(svc as never, { fresh: false })
    svc.found = FOUND
    svc.changed()
    await tick()
    release()
    expect(await asked).toEqual(answers[0])
    await tick()
    expect(svc.reads).toBe(2)
    expect(codexRows()).toEqual(['gpt-7-nova', 'gpt-5.5'])
    expect(codexRows()).not.toContain('gpt-7-terra')
  })

  it('a read taken for a found Codex is dropped when Codex is no longer found before it answers', async () => {
    const svc = fakeService({ enabled: true, discoveryState: 'unchecked', compatibility: 'unknown' })
    const before = codexRows()
    followInstalledCodexModels(svc as never)
    await tick()
    let release!: () => void
    svc.hold = new Promise<void>((r) => { release = r })
    const asked = readInstalledCodexModels(svc as never, { fresh: false })
    svc.found = FOUND
    svc.changed()
    await tick()
    // Check again no longer finds Codex while that read still runs.
    svc.found = { enabled: true, discoveryState: 'missing', compatibility: 'unknown' }
    svc.changed()
    await tick()
    release()
    expect(await asked).toEqual(svc.answer)
    await tick()
    expect(svc.reads).toBe(1)
    expect(codexRows()).toEqual(before)
    expect(getRegistry().installedCodex).toBeUndefined()
  })

  it('the registry is reloaded (and pushed) only when the list changes', () => {
    const pushed: number[] = []
    const off = onRegistryReload(() => pushed.push(1))
    try {
      const l = { version: '0.180.0', models: [{ id: 'gpt-7-nova', label: 'GPT-7-Nova', efforts: ['low'] }] }
      expect(setInstalledCodexModels(l)).toBe(true)
      expect(setInstalledCodexModels({ ...l, models: [...l.models] })).toBe(false)
      expect(setInstalledCodexModels(null)).toBe(true)
      expect(setInstalledCodexModels(null)).toBe(false)
      expect(pushed).toHaveLength(2)
    } finally {
      off()
    }
  })
})

// CXF38 (2.1.3-beta.38, ADR-052): the lists read from the closed accounts are
// kept (models, the version that printed them, the read time; never an
// account) for seven days and laid over the bundled list: union by id, the
// account list's name and levels winning. A failed or unreadable account read
// changes nothing; with no bundled list (Codex off or not found) no kept list
// is offered.
describe('the accounts\' own lists over the bundled one (ADR-052)', () => {
  const DAY = 24 * 60 * 60_000
  const LIVE = { ok: true as const, version: '0.180.0', models: [{ id: 'gpt-7-live', label: 'GPT-7 Live', efforts: ['low', 'high'] }, { id: 'gpt-5.5', label: 'GPT-5.5 Live' }] }
  /** A fake accounts service that also takes the keeper of the lists. */
  function keeping(found: Record<string, unknown> | null) {
    const svc = fakeService(found)
    let keep: ((list: typeof LIVE) => void) | null = null
    return Object.assign(svc, {
      onAccountModelList: (_p: string, fn: (list: typeof LIVE) => void) => { keep = fn; return () => { keep = null } },
      give: (list: typeof LIVE) => keep?.(list),
      kept: () => keep !== null,
    })
  }
  const labelOf = (id: string) => getRegistry().models.find((m) => m.id === id)?.label

  beforeEach(() => { _resetAccountModelListsForTest() })

  it('an account\'s list is laid over the bundled one: its models first, with its own names and levels, then the bundled ones it lacks', async () => {
    const svc = keeping(FOUND)
    const stop = followInstalledCodexModels(svc as never)
    await tick()
    expect(svc.kept()).toBe(true)
    expect(codexRows()).toEqual(['gpt-7-nova', 'gpt-5.5'])
    svc.give(LIVE)
    expect(codexRows()).toEqual(['gpt-7-live', 'gpt-5.5', 'gpt-7-nova'])
    expect(labelOf('gpt-5.5')).toBe('GPT-5.5 Live')
    expect(codexEffortRuns(getRegistry(), 'gpt-7-live', 'high')).toBe(true)
    expect(codexEffortRuns(getRegistry(), 'gpt-7-live', 'medium')).toBe(false)
    // gpt-5.5 lists no levels of its own in the account list: the bundled ones stay.
    expect(codexEffortRuns(getRegistry(), 'gpt-5.5', 'medium')).toBe(true)
    stop()
    expect(svc.kept()).toBe(false)
  })

  // M11: a failed or unreadable account read never clears or changes the list.
  it('an account read that gives no list changes nothing', async () => {
    const svc = keeping(FOUND)
    followInstalledCodexModels(svc as never)
    await tick()
    svc.give(LIVE)
    const before = codexRows()
    for (const bad of [null, undefined, { ok: true, version: '0.180.0', models: [] }, { ok: true, version: 7, models: LIVE.models }, { ok: true, version: '0.180.0', models: [{ id: '-bad', label: 'x' }] }]) {
      keepAccountModelList(bad as never)
      expect(codexRows(), JSON.stringify(bad)).toEqual(before)
    }
    expect(labelOf('gpt-5.5')).toBe('GPT-5.5 Live')
  })

  it('Codex off or not found: no kept list is offered; found again, it is', async () => {
    const svc = keeping(FOUND)
    followInstalledCodexModels(svc as never)
    await tick()
    svc.give(LIVE)
    svc.found = { ...FOUND, enabled: false }
    svc.changed()
    await tick()
    expect(codexRows()).not.toContain('gpt-7-live')
    svc.give(LIVE)
    expect(codexRows()).not.toContain('gpt-7-live')
    svc.found = FOUND
    svc.changed()
    await tick()
    expect(codexRows()).toContain('gpt-7-live')
  })

  it('seven days: an older kept model no longer counts; the newest read wins an id', () => {
    const now = Date.parse('2026-12-14T08:00:00Z')
    const bundled = { version: '0.180.0', models: [{ id: 'gpt-5.5', label: 'GPT-5.5' }] }
    const old = { id: 'gpt-7-old', label: 'Old', cliVersion: '0.180.0', readAt: now - 8 * DAY }
    const a = { id: 'gpt-7-live', label: 'Newer', cliVersion: '0.180.0', readAt: now - DAY }
    const b = { id: 'gpt-7-live', label: 'Older', cliVersion: '0.180.0', readAt: now - 2 * DAY }
    expect(withAccountModelLists(bundled, [a, b, old], now)).toEqual({ version: '0.180.0', models: [{ id: 'gpt-7-live', label: 'Newer' }, { id: 'gpt-5.5', label: 'GPT-5.5' }], accountReadAt: now - DAY })
    expect(withAccountModelLists(bundled, [old], now)).toEqual({ ...bundled, accountReadAt: null })
    expect(withAccountModelLists(null, [a], now)).toBeNull()
    // A kept list that only repeats the bundled one adds nothing to name.
    expect(withAccountModelLists(bundled, [{ id: 'gpt-5.5', label: 'GPT-5.5', cliVersion: '0.180.0', readAt: now }], now)?.accountReadAt).toBeNull()
  })

  // CXF38 merge (recheck, NIT): PRIVACY.md says each kept model is dropped
  // seven days after its read. It leaves the FILE too, not only memory: at
  // the next start (whose first look reads the file) and, while the app
  // runs, the next time the kept models are used. A file that is not one is
  // left as it is.
  it('a kept model past its seven days leaves the file too, at the next start and while the app runs', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-cxf38-expire-'))
    try {
      const config = path.join(dir, 'CONFIG')
      fs.mkdirSync(config)
      _initRegistryForTest(dir, () => config)
      const file = path.join(config, 'codex-account-models.json')
      const onDisk = () => (JSON.parse(fs.readFileSync(file, 'utf-8')) as { models: Array<Record<string, unknown>> }).models
      const now = Date.parse('2026-12-14T08:00:00Z')
      const fresh = { id: 'gpt-7-fresh', label: 'Fresh', cliVersion: '0.180.0', readAt: now - DAY }
      fs.writeFileSync(file, JSON.stringify({ format: 1, models: [fresh, { id: 'gpt-7-old', label: 'Old', cliVersion: '0.180.0', readAt: now - 8 * DAY }] }))
      expect(keptAccountModels(now).map((m) => m.id)).toEqual(['gpt-7-fresh'])
      expect(onDisk()).toEqual([fresh])
      // While the app runs, the fresh one passes its seven days too.
      expect(keptAccountModels(now + 7 * DAY)).toEqual([])
      expect(onDisk()).toEqual([])
      fs.writeFileSync(file, 'not json')
      _resetAccountModelListsForTest()
      expect(keptAccountModels(now)).toEqual([])
      expect(fs.readFileSync(file, 'utf-8')).toBe('not json')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('kept in the CONFIG folder (models, the version, the read time; nothing else), and read back at the next start; a file that is not one is not used', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-cxf38-kept-'))
    try {
      const config = path.join(dir, 'CONFIG')
      fs.mkdirSync(config)
      _initRegistryForTest(dir, () => config)
      const svc = keeping(FOUND)
      followInstalledCodexModels(svc as never)
      await tick()
      svc.give(LIVE)
      const file = path.join(config, 'codex-account-models.json')
      const doc = JSON.parse(fs.readFileSync(file, 'utf-8')) as { format: number; models: Array<Record<string, unknown>> }
      expect(Object.keys(doc).sort()).toEqual(['format', 'models'])
      for (const m of doc.models) for (const k of Object.keys(m)) expect(['id', 'label', 'efforts', 'cliVersion', 'readAt']).toContain(k)
      expect(doc.models.map((m) => m.id)).toEqual(['gpt-7-live', 'gpt-5.5'])
      // The next start: nothing in memory, the file read back.
      _resetAccountModelListsForTest()
      _initRegistryForTest(dir, () => config)
      const again = keeping(FOUND)
      followInstalledCodexModels(again as never)
      await tick()
      expect(codexRows()).toEqual(['gpt-7-live', 'gpt-5.5', 'gpt-7-nova'])
      // A file that is not one, or a model in it that is not one, is not used.
      fs.writeFileSync(file, JSON.stringify({ format: 1, models: [{ id: 'gpt-7-bad', label: 'Bad' + String.fromCharCode(0x202e), cliVersion: '0.180.0', readAt: Date.now() }, { id: 'gpt-7-ok', label: 'OK', cliVersion: '0.180.0', readAt: Date.now(), account: 'someone' }] }))
      _resetAccountModelListsForTest()
      expect(keptAccountModels().map((m) => m.id)).toEqual(['gpt-7-ok'])
      expect(Object.keys(keptAccountModels()[0])).not.toContain('account')
      fs.writeFileSync(file, 'not json')
      _resetAccountModelListsForTest()
      expect(keptAccountModels()).toEqual([])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
