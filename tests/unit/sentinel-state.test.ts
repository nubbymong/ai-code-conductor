import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'; import * as path from 'path'; import * as os from 'os'
import { SentinelState, UNVERIFIED_VERSIONS_KEPT, isUnlistedLeftover } from '../../src/main/sentinel/sentinel-state'
import { parseAnalysisReply } from '../../src/main/sentinel/sentinel-analysis'
import { findingReachesUser } from '../../src/shared/sentinel-reachability'
import { atomicWriteFileSync } from '../../src/main/atomic-write'

// Every write the state makes goes through here: the real write, counted.
vi.mock('../../src/main/atomic-write', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/main/atomic-write')>()
  return { ...real, atomicWriteFileSync: vi.fn(real.atomicWriteFileSync) }
})

let dir: string
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-sen-')) })
// Only the folder this file made: its own prefix, directly in the temp folder.
afterEach(() => { if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith('ccc-sen-')) fs.rmSync(dir, { recursive: true, force: true }) })

const finding = {
  id: 'obs:model:claude-x-1', kind: 'registry-proposal' as const, severity: 'warn' as const,
  title: 'Unknown model claude-x-1', evidence: 'statusline', status: 'open' as const, createdAt: 1,
}

describe('SentinelState', () => {
  it('persists and reloads findings + lastSeenCcVersion', () => {
    const s = new SentinelState(dir)
    s.upsertFinding(finding)
    s.setLastSeenCcVersion('2.0.13')
    const s2 = new SentinelState(dir)
    expect(s2.snapshot().findings).toHaveLength(1)
    expect(s2.snapshot().lastSeenCcVersion).toBe('2.0.13')
  })
  it('upsert by id is idempotent (dedup) and does not resurrect non-open findings', () => {
    const s = new SentinelState(dir)
    s.upsertFinding(finding); s.upsertFinding(finding)
    expect(s.snapshot().findings).toHaveLength(1)
    s.setStatus(finding.id, 'dismissed')
    s.upsertFinding(finding)                       // re-observation of a dismissed finding
    expect(s.snapshot().findings[0].status).toBe('dismissed')
  })
  it('setStatus transitions and notifies subscribers', () => {
    const s = new SentinelState(dir)
    let pushes = 0; s.subscribe(() => pushes++)
    s.upsertFinding(finding); s.setStatus(finding.id, 'applied')
    expect(s.snapshot().findings[0].status).toBe('applied')
    expect(pushes).toBe(2)
  })
  // Owner findings 2026-10-11: a model notice kept open said "read ... just
  // now" for days. A check's own finding raised again while open takes the
  // evidence of the check in hand, so one stored by 2.1.1-beta.2 loses the
  // stale words at the next check.
  describe('a check finding raised again while open takes fresh evidence', () => {
    const stored = {
      id: 'models:missing:claude-opus-6', kind: 'compat' as const, severity: 'warn' as const,
      title: 'Claude Code offers claude-opus-6, but it is not in the model picker',
      evidence: 'claude-opus-6 is listed by the Claude Code model configuration (read from https://support.example/article just now); resources/model-registry.json has no entry covering it.',
      badgeText: 'New model: claude-opus-6', status: 'open' as const, createdAt: 5,
    }
    const again = {
      ...stored, createdAt: 99, title: 'a different title', badgeText: 'a different badge',
      evidence: 'claude-opus-6 is listed by the Claude Code model configuration (read online from https://support.example/article); resources/model-registry.json has no entry covering it.',
    }

    it('only its evidence changes, saved and pushed once; the same evidence again writes nothing', () => {
      const s = new SentinelState(dir)
      s.upsertFinding(stored)
      let pushes = 0; s.subscribe(() => pushes++)
      s.upsertFinding(again)
      expect(s.snapshot().findings).toEqual([{ ...stored, evidence: again.evidence }])
      expect(new SentinelState(dir).snapshot().findings[0].evidence).toBe(again.evidence)
      expect(pushes).toBe(1)
      s.upsertFinding(again)
      expect(pushes).toBe(1)
    })

    it('one loaded from a file an earlier build wrote is refreshed too', () => {
      fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({ lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings: [stored] }))
      const s = new SentinelState(dir)
      s.upsertFinding(again)
      expect(new SentinelState(dir).snapshot().findings[0].evidence).not.toContain('just now')
    })

    for (const status of ['muted', 'dismissed', 'applied'] as const) {
      it(`a ${status} one keeps its evidence and its status`, () => {
        const s = new SentinelState(dir)
        s.upsertFinding(stored)
        s.setStatus(stored.id, status)
        s.upsertFinding(again)
        expect(s.snapshot().findings).toEqual([{ ...stored, status }])
      })
    }

    it('an analysis finding keeps the quote it was matched by', () => {
      const analysis = {
        id: 'cc:2.1.300:flag-removed', kind: 'compat' as const, severity: 'high' as const, title: 'A flag was removed',
        evidence: '"--legacy-flag was removed from the CLI"', status: 'open' as const, createdAt: 1, ccVersionFrom: '2.1.200', ccVersionTo: '2.1.300',
      }
      const s = new SentinelState(dir)
      s.upsertFinding(analysis)
      s.upsertFinding({ ...analysis, evidence: '"--legacy-flag is gone in this release of the CLI"' })
      expect(s.snapshot().findings).toEqual([analysis])
    })
  })

  it('corrupt state file -> empty state, no throw (fail-open)', () => {
    fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), 'oops')
    expect(new SentinelState(dir).snapshot().findings).toEqual([])
  })
})

// P3.9: the Codex version the last check saw persists; whose update was being
// analysed does not survive a restart (nothing is analysing at load).
describe('SentinelState for Codex (P3.9)', () => {
  it('persists and reloads lastSeenCodexVersion; a state file from before has none', () => {
    const s = new SentinelState(dir)
    expect(s.snapshot().lastSeenCodexVersion).toBeNull()
    s.setLastSeenCodexVersion('0.155.1')
    expect(new SentinelState(dir).snapshot()).toMatchObject({ lastSeenCodexVersion: '0.155.1', lastSeenCcVersion: null })
  })
  // Fixer 11 (ADR-009 R2-1): a recorded version that is not a string (a
  // damaged or hand-edited file) loads as none, so the next start takes the
  // installed version as its baseline again instead of failing for good.
  for (const [what, bad] of [['a number', 155], ['an object', { v: '0.155.1' }]] as const) {
    it(`a recorded version that is ${what} loads as none, for both providers`, () => {
      fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({
        lastSeenCcVersion: bad, lastSeenCodexVersion: bad, highestCheckedCcVersion: bad, highestCheckedCodexVersion: bad,
        analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings: [],
      }))
      const s = new SentinelState(dir)
      expect(s.snapshot()).toMatchObject({ lastSeenCcVersion: null, lastSeenCodexVersion: null, highestCheckedCcVersion: null, highestCheckedCodexVersion: null })
      expect([s.highestChecked('claude'), s.highestChecked('codex')]).toEqual([null, null])
    })
  }

  // Fixer 11 (gate 3 F10, ADR-009 D1 round 2): the highest version checked,
  // which the start-up rule and the cap go by, is kept apart from the version
  // the panel names (lastSeen*). A check of a lower version (a downgrade seen
  // at start, a start-up analysis) moves only the one shown; fixer 12: only a
  // Re-run's record, the user's own act, sets it to its version (below).
  // Fixer 13 (gate 3 F17): the name says what this case covers.
  it('the highest version checked follows a higher version and goes down for no start or start-up analysis; the version shown follows each check', () => {
    const s = new SentinelState(dir)
    expect([s.highestChecked('claude'), s.highestChecked('codex')]).toEqual([null, null])
    s.setLastSeenCodexVersion('0.156.0')
    s.setLastSeenCcVersion('2.1.300')
    s.setLastSeenCodexVersion('0.155.1')
    s.setLastSeenCcVersion('2.1.299')
    expect(s.snapshot()).toMatchObject({ lastSeenCodexVersion: '0.155.1', highestCheckedCodexVersion: '0.156.0', lastSeenCcVersion: '2.1.299', highestCheckedCcVersion: '2.1.300' })
    expect([s.highestChecked('claude'), s.highestChecked('codex')]).toEqual(['2.1.300', '0.156.0'])
    s.setLastSeenCodexVersion('0.157.0')
    expect(s.highestChecked('codex')).toBe('0.157.0')
    expect(new SentinelState(dir).snapshot()).toMatchObject({ lastSeenCodexVersion: '0.157.0', highestCheckedCodexVersion: '0.157.0', lastSeenCcVersion: '2.1.299', highestCheckedCcVersion: '2.1.300' })
  })

  // Fixer 12 (ADR-009 R3-1): a highest version stuck far ahead (a hand-edited
  // file, a prerelease once installed) would block every real update at
  // start; a Re-run's record sets it to the version the Re-run checked.
  it('a Re-run\'s record sets the highest version checked to its version, down as well as up, for both providers', () => {
    const s = new SentinelState(dir)
    s.setLastSeenCodexVersion('9999.0.0')
    s.setLastSeenCcVersion('2.9.0-alpha.1')
    s.setLastSeenCodexVersion('0.156.0', { rerun: true })
    s.setLastSeenCcVersion('2.1.300', { rerun: true })
    expect([s.highestChecked('claude'), s.highestChecked('codex')]).toEqual(['2.1.300', '0.156.0'])
    s.setLastSeenCodexVersion('0.157.0', { rerun: true })
    expect(new SentinelState(dir).snapshot()).toMatchObject({ lastSeenCodexVersion: '0.157.0', highestCheckedCodexVersion: '0.157.0', highestCheckedCcVersion: '2.1.300' })
  })

  it('a state file from before fixer 11 (no highest version checked) takes its recorded version as the highest checked', () => {
    fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.155.1', analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings: [] }))
    const s = new SentinelState(dir)
    expect([s.highestChecked('claude'), s.highestChecked('codex')]).toEqual(['2.1.300', '0.155.1'])
    expect(s.snapshot()).toMatchObject({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.155.1' })
    // A file whose shown version is above its highest (edited by hand): the higher one counts.
    fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({ lastSeenCodexVersion: '0.157.0', highestCheckedCodexVersion: '0.156.0', lastSeenCcVersion: null, analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings: [] }))
    expect(new SentinelState(dir).highestChecked('codex')).toBe('0.157.0')
  })

  it('setAnalyzing names whose update runs, and clears it when it stops; a reload never starts analysing', () => {
    const s = new SentinelState(dir)
    s.setAnalyzing(true, null, 'codex')
    expect(s.snapshot()).toMatchObject({ analyzing: true, analyzingProvider: 'codex' })
    expect(new SentinelState(dir).snapshot()).toMatchObject({ analyzing: false, analyzingProvider: null })
    s.setAnalyzing(false)
    expect(s.snapshot()).toMatchObject({ analyzing: false, analyzingProvider: null })
  })
  it('a note beside a completed analysis is kept (and reloaded) until the next one starts (round 1)', () => {
    const s = new SentinelState(dir)
    s.setAnalyzing(false, null, null, 'Some notes were cut.')
    expect(s.snapshot()).toMatchObject({ analyzing: false, lastAnalysisError: null, lastAnalysisNote: 'Some notes were cut.' })
    expect(new SentinelState(dir).snapshot().lastAnalysisNote).toBe('Some notes were cut.')
    s.setAnalyzing(true, null, 'codex', 'ignored while running')
    expect(s.snapshot().lastAnalysisNote).toBeNull()
    s.setAnalyzing(false)
    expect(s.snapshot().lastAnalysisNote).toBeNull()
  })
  it('a failed analysis is marked as such (and reloaded) until the next one starts; any other message is not (owner answers review) [host]', () => {
    const s = new SentinelState(dir)
    s.setAnalyzing(false, 'AI analysis could not complete: Overloaded.', null, null, true)
    expect(s.snapshot()).toMatchObject({ lastAnalysisError: 'AI analysis could not complete: Overloaded.', lastAnalysisFailed: true })
    expect(new SentinelState(dir).snapshot().lastAnalysisFailed).toBe(true)
    s.setAnalyzing(true, null, 'claude')
    expect(s.snapshot().lastAnalysisFailed).toBe(false)
    s.setAnalyzing(false, 'Claude Code is off. Turn it on in Settings, Accounts.')
    expect(s.snapshot().lastAnalysisFailed).toBe(false)
  })
})

// P3.9 round 2: an analysis finding is known by its version and its quote.
// One kept before (under an older id, or worded differently) stands for a
// later one with the same quote, so a dismissal stays; another quote, or
// another version, is a finding of its own.
describe('SentinelState: analysis findings by version and quote (round 2)', () => {
  const QUOTE = '- Hooks now require matcher-wrapped arrays in settings.'
  const cc = (id: string, evidence = QUOTE, title = 'Hooks schema changed') => ({ id, kind: 'compat' as const, severity: 'high' as const, title, evidence, status: 'open' as const, createdAt: 1 })
  it('a finding dismissed under the older id keeps its dismissal when the same quote comes back under the new one', () => {
    const s = new SentinelState(dir)
    s.upsertFinding(cc('cc:2.1.0:0'))
    s.setStatus('cc:2.1.0:0', 'dismissed')
    s.upsertFinding(cc('cc:2.1.0:0123456789ab', '"' + QUOTE + '"', 'Worded otherwise'))
    expect(s.snapshot().findings.map((f) => [f.id, f.status])).toEqual([['cc:2.1.0:0', 'dismissed']])
    s.upsertFinding(cc('codex-update:0.155.1:0123456789ab'))
    s.upsertFinding(cc('cc:2.1.1:0123456789ab'))
    s.upsertFinding(cc('cc:2.1.0:ba9876543210', '- Another line of the changelog entirely.'))
    expect(s.snapshot().findings.map((f) => f.id)).toEqual(['cc:2.1.0:0', 'codex-update:0.155.1:0123456789ab', 'cc:2.1.1:0123456789ab', 'cc:2.1.0:ba9876543210'])
    // Only analysis findings are matched this way.
    s.upsertFinding({ ...finding, id: 'obs:model:claude-x-2', evidence: QUOTE })
    expect(s.snapshot().findings.some((f) => f.id === 'obs:model:claude-x-2')).toBe(true)
  })
})

// P3.9 round 3 (R3D1): a finding dismissed before its quote was stored
// redacted keeps its dismissal when the same passage comes back redacted.
describe('SentinelState: a dismissal made before quotes were redacted (round 3)', () => {
  it('the new, redacted finding of the same passage stays out', async () => {
    const { parseAnalysisOutput } = await import('../../src/main/sentinel/sentinel-analysis')
    const line = '- Fixed a bug where the token sk-ant-api03-FAKEFAKEFAKEFAKEFAKEFAKE0000 refresh failed on Windows'
    const s = new SentinelState(dir)
    s.upsertFinding({ id: 'cc:2.1.0:0', kind: 'compat', severity: 'high', title: 'old', evidence: line, status: 'open', createdAt: 1 })
    s.setStatus('cc:2.1.0:0', 'dismissed')
    const fresh = parseAnalysisOutput(JSON.stringify({ breakingChanges: [{ title: 'Token refresh', evidence: line, surface: 4, whatBreaks: 'Accounts break.' }] }), '2.0.0', '2.1.0', 'claude', '## 2.1.0\n' + line)!
    expect(fresh).toHaveLength(1)
    expect(fresh[0].evidence).not.toContain('FAKEFAKE')
    s.upsertFinding(fresh[0])
    expect(s.snapshot().findings.map((f) => [f.id, f.status])).toEqual([['cc:2.1.0:0', 'dismissed']])
  })
})

// P3.9 round 4: the counts of analyses whose findings could not be matched,
// per provider and version. Fixer 10 (the cap for versions installed in
// turn): counting one version drops no other version's count (bar the file's
// bound), and recording a version drops that provider's counts at or below it
// (a start no longer analyses those), keeping a higher version's.
describe('SentinelState: unmatched-analysis counts (round 4, fixer 10)', () => {
  it('counts per version, keeps every other version\'s count, and recording a version forgets that provider\'s counts at or below it', () => {
    const s = new SentinelState(dir)
    expect(s.countUnverified('codex:0.155.1')).toBe(1)
    expect(s.countUnverified('codex:0.155.1')).toBe(2)
    expect(s.countUnverified('claude:2.1.300')).toBe(1)
    expect(s.countUnverified('codex:0.156.0')).toBe(1)
    expect(s.snapshot().unverifiedTries).toEqual({ 'codex:0.155.1': 2, 'claude:2.1.300': 1, 'codex:0.156.0': 1 })
    expect(new SentinelState(dir).snapshot().unverifiedTries).toEqual({ 'codex:0.155.1': 2, 'claude:2.1.300': 1, 'codex:0.156.0': 1 })
    s.clearUnverified('codex:0.157.0')
    expect(s.snapshot().unverifiedTries).toEqual({ 'claude:2.1.300': 1 })
    expect(new SentinelState(dir).snapshot().unverifiedTries).toEqual({ 'claude:2.1.300': 1 })
  })

  // Two versions taken in turn (two installs, or two machines sharing one
  // resources folder) never reset each other: each reaches the cap.
  it('two versions taken in turn: each keeps its count and reaches three', () => {
    const s = new SentinelState(dir)
    expect(s.countUnverified('codex:0.156.0')).toBe(1)
    expect(s.countUnverified('codex:0.155.1')).toBe(1)
    expect(s.countUnverified('codex:0.156.0')).toBe(2)
    expect(s.countUnverified('codex:0.155.1')).toBe(2)
    expect(s.snapshot().unverifiedTries).toEqual({ 'codex:0.156.0': 2, 'codex:0.155.1': 2 })
    expect(s.countUnverified('codex:0.155.1')).toBe(3)
    expect(s.countUnverified('codex:0.156.0')).toBe(3)
  })

  it('recording a version keeps a higher version\'s count (it may still be installed in turn) and drops a lower one\'s', () => {
    const s = new SentinelState(dir)
    s.countUnverified('codex:0.155.0')
    s.countUnverified('codex:0.155.1')
    s.countUnverified('codex:0.155.1')
    s.countUnverified('codex:0.156.0')
    s.countUnverified('codex:0.156.0')
    s.countUnverified('claude:2.1.299')
    s.clearUnverified('codex:0.155.1')
    expect(s.snapshot().unverifiedTries).toEqual({ 'codex:0.156.0': 2, 'claude:2.1.299': 1 })
    expect(s.countUnverified('codex:0.156.0')).toBe(3)
    // Another provider's count is never touched by this one's record.
    s.clearUnverified('claude:2.1.298')
    expect(s.snapshot().unverifiedTries).toEqual({ 'codex:0.156.0': 3, 'claude:2.1.299': 1 })
  })

  // Fixer 11 (gate 3 F13): what the code keeps, said exactly: the count made
  // now and the provider's other counts of its highest versions, at most
  // UNVERIFIED_VERSIONS_KEPT in all.
  it(`the file keeps a provider's count made now and the counts of its ${UNVERIFIED_VERSIONS_KEPT - 1} highest other versions`, () => {
    const s = new SentinelState(dir)
    s.countUnverified('claude:2.1.300')
    const versions = Array.from({ length: UNVERIFIED_VERSIONS_KEPT + 2 }, (_, i) => `0.${150 + i}.0`)
    for (const v of versions) s.countUnverified(`codex:${v}`)
    const codexKeys = () => Object.keys(s.snapshot().unverifiedTries ?? {}).filter((k) => k.startsWith('codex:')).sort()
    expect(codexKeys()).toEqual(versions.slice(2).map((v) => `codex:${v}`).sort())
    expect(s.snapshot().unverifiedTries?.['claude:2.1.300']).toBe(1)
    // A lower version counted now is kept; the lowest of the others goes.
    expect(s.countUnverified('codex:0.140.0')).toBe(1)
    expect(codexKeys()).toEqual(['codex:0.140.0', ...versions.slice(3).map((v) => `codex:${v}`)].sort())
  })
})

// O8: a finding whose cause a later check found gone is closed (dropped), so
// a stale model notice no longer keeps the chip amber. One the user muted,
// dismissed or applied is kept, so the user's choice holds.
describe('SentinelState.retireOpen (O8)', () => {
  type Status = 'open' | 'muted' | 'dismissed' | 'applied'
  const f = (id: string, status: Status = 'open', createdAt = 1) => ({
    id, kind: 'compat' as const, severity: 'warn' as const, title: id, evidence: 'e', status, createdAt,
  })
  const file = () => path.join(dir, 'sentinel', 'sentinel-state.json')

  it('drops only the listed open findings; muted, dismissed, applied and unlisted ones are kept, and a reload agrees', () => {
    const s = new SentinelState(dir)
    for (const x of [f('models:missing:a'), f('models:missing:b', 'muted'), f('models:missing:c', 'dismissed'), f('models:missing:d', 'applied'), f('models:missing:e')]) s.upsertFinding(x)
    s.retireOpen(['models:missing:a', 'models:missing:b', 'models:missing:c', 'models:missing:d'])
    const kept = [['models:missing:b', 'muted'], ['models:missing:c', 'dismissed'], ['models:missing:d', 'applied'], ['models:missing:e', 'open']]
    expect(s.snapshot().findings.map((x) => [x.id, x.status])).toEqual(kept)
    expect(new SentinelState(dir).snapshot().findings.map((x) => [x.id, x.status])).toEqual(kept)
  })

  it('writes nothing and tells no one when nothing it names is open', () => {
    const s = new SentinelState(dir)
    s.upsertFinding(f('models:missing:a', 'muted'))
    s.upsertFinding(f('models:missing:b'))
    const before = fs.readFileSync(file(), 'utf-8')
    let pushes = 0
    s.subscribe(() => pushes++)
    s.retireOpen([])
    s.retireOpen(['models:missing:zzz'])
    s.retireOpen(['models:missing:a'])
    expect(pushes).toBe(0)
    expect(fs.readFileSync(file(), 'utf-8')).toBe(before)
    expect(s.snapshot().findings.map((x) => x.id)).toEqual(['models:missing:a', 'models:missing:b'])
  })

  it('tells subscribers once when it drops something', () => {
    const s = new SentinelState(dir)
    s.upsertFinding(f('models:missing:a'))
    s.upsertFinding(f('models:missing:b'))
    let pushes = 0
    s.subscribe(() => pushes++)
    s.retireOpen(['models:missing:a', 'models:missing:b'])
    expect(pushes).toBe(1)
    expect(s.snapshot().findings).toEqual([])
  })

  it('the same cause arising again after a close is raised afresh', () => {
    const s = new SentinelState(dir)
    s.upsertFinding(f('models:missing:a', 'open', 1))
    s.retireOpen(['models:missing:a'])
    s.upsertFinding(f('models:missing:a', 'open', 2))
    expect(s.snapshot().findings.map((x) => [x.id, x.status, x.createdAt])).toEqual([['models:missing:a', 'open', 2]])
  })
})

// 2.1.3-beta.34 (TK, B1): the analysis before the July 2026 rebuild graded
// harmless notes info and tagged a page (affectedFeature); the rebuild hid them
// from the panel and the title-bar dot but nothing ever closed them, so one lit
// the Tokenomics header for months. At load, every open cc:* or codex-update:*
// finding the panel does not list, of those two shapes, is DISMISSED (never
// dropped: a kept finding stands for a later one with the same quote). The
// fixture has the shape of a real state file that held them: 16 such findings
// (14 info; 2 warn the reachability gate hides, a managed-only one and a
// model-redirect env one), beside a reachable breaking change, a Codex update
// finding and model notices that must not move.
describe('SentinelState: leftover findings closed at load (TK, B1)', () => {
  const stateFile = () => path.join(dir, 'sentinel', 'sentinel-state.json')
  const JUNE = Date.parse('2026-06-13T10:00:00Z')
  const FEATURE: Record<string, string> = { 'cc:2.1.177:4': 'tokenomics', 'cc:2.1.195:2': 'logs', 'cc:2.1.187:3': 'mcp' }
  const leftoverIds = [
    ...[0, 1, 2, 3, 4].map((n) => `cc:2.1.177:${n}`),
    ...[0, 1, 2, 3, 4, 5, 6].map((n) => `cc:2.1.187:${n}`),
    ...[0, 1, 2, 3].map((n) => `cc:2.1.195:${n}`),
  ]
  const leftover = (id: string) => {
    const base = {
      id, kind: 'compat' as const, severity: 'info' as const, title: `Reviewed change ${id}`,
      evidence: `- A changelog line for ${id}`, affectedFeature: FEATURE[id] ?? 'sessions',
      badgeText: `One user-facing sentence about ${id}, from the analysis before the rebuild.`,
      status: 'open' as const, createdAt: JUNE, ccVersionFrom: '2.1.173', ccVersionTo: id.split(':')[1],
    }
    if (id === 'cc:2.1.177:0') return { ...base, severity: 'warn' as const, title: 'enforceAvailableModels in managed settings now also limits the picker' }
    if (id === 'cc:2.1.177:1') return { ...base, severity: 'warn' as const, title: 'ANTHROPIC_DEFAULT_OPUS_MODEL now accepts a full model id' }
    return base
  }
  const breaking = {
    id: 'cc:2.1.251:0a1b2c3d4e5f', kind: 'compat' as const, severity: 'high' as const, title: 'The --resume flag was renamed',
    evidence: '- Renamed --resume to --continue-session', badgeText: 'Conductor sessions will not resume.', surface: 1,
    status: 'open' as const, createdAt: JUNE + 1, ccVersionFrom: '2.1.250', ccVersionTo: '2.1.251',
  }
  const codexUpdate = {
    id: 'codex-update:0.160.0:abcdefabcdef', kind: 'compat' as const, severity: 'high' as const, title: 'Rollout files moved',
    evidence: '- Session files now live under an archive folder', badgeText: 'Usage readouts die.', surface: 3, provider: 'codex' as const,
    status: 'open' as const, createdAt: JUNE + 2, ccVersionFrom: '0.159.0', ccVersionTo: '0.160.0',
  }
  const models = [
    { id: 'models:missing:claude-opus-9', kind: 'compat' as const, severity: 'warn' as const, title: 'Not in the model picker', evidence: 'article', affectedFeature: 'sessions', status: 'open' as const, createdAt: JUNE + 3 },
    // A model notice of a leftover's own shape: its id is not an analysis id.
    { id: 'models:fixture-stale:1', kind: 'compat' as const, severity: 'info' as const, title: 'Model data is old', evidence: 'fixture', affectedFeature: 'tokenomics', status: 'open' as const, createdAt: JUNE + 4 },
  ]
  // The user's own choices on leftover-shaped findings stand, and a page-tagged
  // finding of the old analysis that the panel DOES list (warn, reaching this
  // install) stays open: the panel's own gate decides.
  const chosen = [
    { ...leftover('cc:2.1.160:0'), status: 'muted' as const },
    { ...leftover('cc:2.1.160:1'), status: 'dismissed' as const },
    { ...leftover('cc:2.1.160:2'), severity: 'warn' as const, title: 'Hook matchers must now be arrays', affectedFeature: 'hooks' },
  ]
  const fileOf = (over: Record<string, unknown> = {}) => ({
    lastSeenCcVersion: '2.1.251', lastSeenCodexVersion: '0.160.0', highestCheckedCcVersion: '2.1.251', highestCheckedCodexVersion: '0.160.0',
    analyzing: false, analyzingProvider: null, lastAnalysisAt: JUNE + 5, lastAnalysisError: null, lastAnalysisFailed: false, lastAnalysisNote: null,
    unverifiedTries: { 'claude:2.1.250': 1 },
    findings: [...leftoverIds.map(leftover), breaking, codexUpdate, ...models, ...chosen],
    ...over,
  })
  const write = (data: unknown) => {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify(data, null, 2))
  }

  it('dismisses the 16 the panel does not list, keeps everything else as it was, and a second load closes and writes nothing', () => {
    const data = fileOf()
    write(data)
    const first = new SentinelState(dir)
    expect(first.closedAtLoad).toBe(16)
    const byId = new Map(first.snapshot().findings.map((f) => [f.id, f]))
    for (const id of leftoverIds) expect(byId.get(id)?.status, id).toBe('dismissed')
    // Only the status changed: every other field of every finding, and every
    // other field of the state, is as the file had it.
    // (SENT39: the two analysis findings of severity high, the stored breaking ones, load as warnings.)
    const expected = { ...data, findings: data.findings.map((f) => (leftoverIds.includes(f.id) ? { ...f, status: 'dismissed' } : f.id === breaking.id || f.id === codexUpdate.id ? { ...f, severity: 'warn' } : f)) }
    expect(first.snapshot()).toEqual(expected)
    // Written, and the file agrees.
    const written = fs.readFileSync(stateFile(), 'utf-8')
    expect(JSON.parse(written)).toEqual(expected)
    // Idempotent: the second load finds none, writes nothing and changes nothing.
    const mtime = fs.statSync(stateFile()).mtimeMs
    const second = new SentinelState(dir)
    expect(second.closedAtLoad).toBe(0)
    expect(second.snapshot()).toEqual(expected)
    expect(fs.readFileSync(stateFile(), 'utf-8')).toBe(written)
    expect(fs.statSync(stateFile()).mtimeMs).toBe(mtime)
  })

  it('a reachable breaking change, an update of the other assistant, model notices and the user\'s own choices stay as they were', () => {
    write(fileOf())
    const s = new SentinelState(dir)
    const status = (id: string) => s.snapshot().findings.find((f) => f.id === id)?.status
    expect(status(breaking.id)).toBe('open')
    expect(status(codexUpdate.id)).toBe('open')
    for (const m of models) expect(status(m.id), m.id).toBe('open')
    expect(status('cc:2.1.160:0')).toBe('muted')
    expect(status('cc:2.1.160:1')).toBe('dismissed')
    expect(status('cc:2.1.160:2')).toBe('open')
    // The three that lit a page badge are among those closed.
    for (const id of Object.keys(FEATURE)) expect(status(id), id).toBe('dismissed')
  })

  it('a closed leftover still stands for the same quote: the analysis raising it again adds nothing', () => {
    write(fileOf())
    const s = new SentinelState(dir)
    const again = { ...leftover('cc:2.1.177:4'), id: 'cc:2.1.177:0123456789ab', severity: 'high' as const, surface: 3, affectedFeature: undefined }
    s.upsertFinding(again)
    expect(s.snapshot().findings.some((f) => f.id === again.id)).toBe(false)
    expect(s.snapshot().findings.find((f) => f.id === 'cc:2.1.177:4')?.status).toBe('dismissed')
    // 2.1.3-beta.42 (#845): nor does a warning, of its quote or of its id: only a mild note gives way to one.
    s.upsertFinding({ ...again, severity: 'warn' as const })
    s.upsertFinding({ ...again, id: 'cc:2.1.177:4', severity: 'warn' as const })
    expect(s.snapshot().findings.some((f) => f.id === again.id)).toBe(false)
    expect(s.snapshot().findings.find((f) => f.id === 'cc:2.1.177:4')).toMatchObject({ status: 'dismissed', severity: 'info' })
  })

  it('an open info finding of a later update is closed too, and so is one in a stable install\'s file (no Codex fields, no highest version checked)', () => {
    write({
      lastSeenCcVersion: '2.1.177', analyzing: false, lastAnalysisAt: JUNE, lastAnalysisError: null,
      findings: [leftover('cc:2.1.177:4'), { ...leftover('codex-update:0.150.0:0'), affectedFeature: undefined }, breaking],
    })
    const s = new SentinelState(dir)
    expect(s.closedAtLoad).toBe(2)
    expect(s.snapshot().findings.map((f) => [f.id, f.status])).toEqual([['cc:2.1.177:4', 'dismissed'], ['codex-update:0.150.0:0', 'dismissed'], [breaking.id, 'open']])
    // The load's own reading of a file from before is unchanged.
    expect(s.snapshot().highestCheckedCcVersion).toBe('2.1.177')
    expect(s.snapshot().lastSeenCodexVersion).toBeNull()
  })

  // The sweep runs at every load and keeps no marker: it is safe because no
  // finding the analysis makes today has a leftover's shape (severity info, or
  // a page tag with no surface). The two changes below are ones the panel and
  // the dot hide for their text alone (managed settings, a model-redirect
  // variable): they are not leftovers, and a load never closes them.
  it('no finding today\'s analysis returns, for either assistant, is one of these: a load closes none of them, whatever its text says', () => {
    const reply = JSON.stringify({ breakingChanges: [
      { title: 'The resume flag was renamed', evidence: '- Renamed --resume to --continue-session', surface: 1, whatBreaks: 'Sessions will not resume.' },
      { title: 'The footer moved', evidence: '- The footer now draws on two lines', surface: 2, whatBreaks: 'The status reading stops.' },
      { title: 'Managed settings limit the picker', evidence: '- enforceAvailableModels in managed settings now also limits the picker', surface: 3, whatBreaks: 'The picker lists fewer models.' },
      { title: 'A model variable takes a full id', evidence: '- ANTHROPIC_DEFAULT_OPUS_MODEL now accepts a full model id', surface: 4, whatBreaks: 'The model variable changes.' },
    ], deprecations: [
      // 2.1.3-beta.42 (#845): a mild one is info with a surface, so it is not a leftover either.
      { title: 'A flag is deprecated', evidence: '- The --ask-for-approval flag is deprecated and still works', surface: 1 },
      { title: 'A managed setting is deprecated', evidence: '- A managed setting is deprecated and still works', surface: 4 },
    ] })
    const all = (['claude', 'codex'] as const).flatMap((subject) => parseAnalysisReply(reply, '2.1.250', '2.1.251', subject)!.findings)
    expect(all).toHaveLength(12)
    expect(all.map((f) => f.severity).filter((s) => s === 'info')).toHaveLength(4)
    // The premise: the text of two warnings of each assistant is one the panel's own gate hides (a mild one raises no alarm at all).
    expect(all.filter((f) => f.severity === 'warn' && !findingReachesUser(f))).toHaveLength(4)
    for (const f of all) {
      expect(['warn', 'info'], f.id).toContain(f.severity)
      expect(f.surface, f.id).toBeGreaterThanOrEqual(1)
      expect(f.affectedFeature, f.id).toBeUndefined()
      expect(isUnlistedLeftover(f), f.id).toBe(false)
    }
    write(fileOf({ findings: all }))
    const s = new SentinelState(dir)
    expect(s.closedAtLoad).toBe(0)
    expect(s.snapshot().findings.map((f) => f.status)).toEqual(all.map(() => 'open'))
  })

  it('a file with nothing to close, a missing file and a corrupt one are left alone', () => {
    // (SENT39: an analysis finding already a warning; one stored as breaking is regraded, and written.)
    write(fileOf({ findings: [{ ...breaking, severity: 'warn' }, ...models] }))
    const before = fs.readFileSync(stateFile(), 'utf-8')
    expect(new SentinelState(dir).closedAtLoad).toBe(0)
    expect(fs.readFileSync(stateFile(), 'utf-8')).toBe(before)
    fs.writeFileSync(stateFile(), '{ not json')
    expect(new SentinelState(dir).closedAtLoad).toBe(0)
    expect(fs.readFileSync(stateFile(), 'utf-8')).toBe('{ not json')
    fs.rmSync(stateFile())
    expect(new SentinelState(dir).closedAtLoad).toBe(0)
    expect(fs.existsSync(stateFile())).toBe(false)
  })
})

// 2.1.3-beta.39 (SENT39): an open analysis finding of a change the app is
// proven to handle (sentinel-handled.ts) is closed at load: dismissed, never
// dropped, with the entry's id as closedBy, so a later run never raises it
// again. A muted one stays the user's choice; dismissed and applied ones are
// untouched; another assistant's finding with the same text, a check's own
// finding and an unrelated finding stay as they were. One repair for a beta's
// file and a stable upgrader's alike (the same file), written once.
describe('SentinelState: findings of a change the app handles are closed at load (SENT39)', () => {
  const stateFile = () => path.join(dir, 'sentinel', 'sentinel-state.json')
  const HIGHLIGHT = 'Deprecated `-c` and `--config` and restricted them to legacy configuration keys. Use dedicated flags or `config.toml` for other settings. (#65357)'
  const ENTRY = 'config-overrides-legacy-keys'
  const base = {
    kind: 'compat' as const, severity: 'high' as const, title: 'CLI configuration overrides restrict the keys', evidence: `- ${HIGHLIGHT}`,
    badgeText: 'Launches stop applying the Conductor settings.', surface: 1, status: 'open' as const, createdAt: 1_000,
  }
  const codexOpen = { ...base, id: 'codex-update:0.177.4:aaaaaaaaaaaa', provider: 'codex' as const, ccVersionFrom: '0.177.1', ccVersionTo: '0.177.4' }
  const codexMuted = { ...codexOpen, id: 'codex-update:0.175.0:bbbbbbbbbbbb', status: 'muted' as const, ccVersionTo: '0.175.0' }
  const codexDismissed = { ...codexOpen, id: 'codex-update:0.176.0:cccccccccccc', status: 'dismissed' as const, ccVersionTo: '0.176.0' }
  const codexApplied = { ...codexOpen, id: 'codex-update:0.177.0:dddddddddddd', status: 'applied' as const, ccVersionTo: '0.177.0' }
  const claudeSame = { ...base, id: 'cc:2.1.251:eeeeeeeeeeee', ccVersionFrom: '2.1.250', ccVersionTo: '2.1.251' }
  const unrelated = { ...codexOpen, id: 'codex-update:0.177.4:ffffffffffff', title: 'The plan command was renamed', evidence: '- Renamed the `/plan` command to `/plan-mode`.', surface: 2 }
  const check = { ...codexOpen, id: 'codex-version:too-old:0.150.0', title: 'Codex 0.150.0 is older than the app supports', surface: undefined }
  const fileOf = (findings: unknown[]) => ({
    lastSeenCcVersion: '2.1.251', lastSeenCodexVersion: '0.177.4', highestCheckedCcVersion: '2.1.251', highestCheckedCodexVersion: '0.177.4',
    analyzing: false, analyzingProvider: null, lastAnalysisAt: 2_000, lastAnalysisError: null, lastAnalysisFailed: false, lastAnalysisNote: null, findings,
  })
  const write = (data: unknown) => {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify(data, null, 2))
  }
  const byId = (s: SentinelState) => new Map(s.snapshot().findings.map((f) => [f.id, f]))

  it('an open finding that quotes the line loads dismissed with the entry id as closedBy; handledAtLoad counts it', () => {
    write(fileOf([codexOpen]))
    const s = new SentinelState(dir)
    expect(s.handledAtLoad).toBe(1)
    expect(s.handledIdsAtLoad).toEqual([ENTRY])
    expect(s.closedAtLoad).toBe(0)
    expect(byId(s).get(codexOpen.id)).toMatchObject({ status: 'dismissed', closedBy: ENTRY })
    // Dismissed, never dropped: only its status, closedBy and severity changed. A closed analysis finding
    // is a warning like every other analysis finding in the file (it was stored breaking), so no analysis
    // finding is left in the file as breaking.
    expect(byId(s).get(codexOpen.id)).toEqual({ ...codexOpen, status: 'dismissed', closedBy: ENTRY, severity: 'warn' })
    expect(JSON.parse(fs.readFileSync(stateFile(), 'utf-8')).findings[0]).toMatchObject({ status: 'dismissed', closedBy: ENTRY, severity: 'warn' })
  })

  it('the file is written once, by the same means as the leftovers; a second load closes nothing, writes nothing and counts 0', () => {
    write(fileOf([codexOpen, unrelated]))
    vi.mocked(atomicWriteFileSync).mockClear()
    const first = new SentinelState(dir)
    expect(vi.mocked(atomicWriteFileSync)).toHaveBeenCalledTimes(1)
    const written = fs.readFileSync(stateFile(), 'utf-8')
    const mtime = fs.statSync(stateFile()).mtimeMs
    vi.mocked(atomicWriteFileSync).mockClear()
    const second = new SentinelState(dir)
    expect(second.handledAtLoad).toBe(0)
    expect(second.handledIdsAtLoad).toEqual([])
    expect(vi.mocked(atomicWriteFileSync)).not.toHaveBeenCalled()
    expect(fs.readFileSync(stateFile(), 'utf-8')).toBe(written)
    expect(fs.statSync(stateFile()).mtimeMs).toBe(mtime)
    expect(second.snapshot()).toEqual(first.snapshot())
  })

  it('a muted one stays muted, with no closedBy (its severity is the regrade\'s, below); a dismissed and an applied one are untouched', () => {
    write(fileOf([codexMuted, codexDismissed, codexApplied]))
    const s = new SentinelState(dir)
    expect(s.handledAtLoad).toBe(0)
    expect(byId(s).get(codexMuted.id)?.status).toBe('muted')
    expect(byId(s).get(codexMuted.id)?.closedBy).toBeUndefined()
    expect(byId(s).get(codexDismissed.id)).toEqual(codexDismissed)
    expect(byId(s).get(codexApplied.id)).toEqual(codexApplied)
  })

  it('a file with only dismissed and applied findings of the change is not written at all', () => {
    write(fileOf([codexDismissed, codexApplied]))
    vi.mocked(atomicWriteFileSync).mockClear()
    const s = new SentinelState(dir)
    expect(s.handledAtLoad).toBe(0)
    expect(vi.mocked(atomicWriteFileSync)).not.toHaveBeenCalled()
  })

  it('the other assistant\'s finding with the same text, a check\'s own finding and an unrelated finding stay open', () => {
    write(fileOf([codexOpen, claudeSame, unrelated, check]))
    const s = new SentinelState(dir)
    expect(s.handledAtLoad).toBe(1)
    expect(byId(s).get(claudeSame.id)?.status).toBe('open')
    expect(byId(s).get(unrelated.id)?.status).toBe('open')
    expect(byId(s).get(check.id)?.status).toBe('open')
    for (const id of [claudeSame.id, unrelated.id, check.id]) expect(byId(s).get(id)?.closedBy, id).toBeUndefined()
  })

  it('a stable install\'s file (no Codex fields, no highest version checked) closes the open one too', () => {
    write({ lastSeenCcVersion: '2.1.251', analyzing: false, lastAnalysisAt: 2_000, lastAnalysisError: null, findings: [codexOpen, claudeSame] })
    const s = new SentinelState(dir)
    expect(s.handledAtLoad).toBe(1)
    expect(s.snapshot().findings.map((f) => [f.id, f.status])).toEqual([[codexOpen.id, 'dismissed'], [claudeSame.id, 'open']])
    // The load's own reading of a file from before is unchanged.
    expect(s.snapshot().highestCheckedCcVersion).toBe('2.1.251')
    expect(s.snapshot().lastSeenCodexVersion).toBeNull()
  })

  it('the closed one still stands for its quote: a finding of the same version and quote adds nothing', () => {
    write(fileOf([codexOpen]))
    const s = new SentinelState(dir)
    const again = { ...codexOpen, id: 'codex-update:0.177.4:0123456789ab', title: 'Worded differently' }
    s.upsertFinding(again)
    expect(s.snapshot().findings.map((f) => f.id)).toEqual([codexOpen.id])
    expect(byId(s).get(codexOpen.id)?.status).toBe('dismissed')
  })

  it('closes with the leftovers in one pass and one write', () => {
    const leftover = { ...base, id: 'cc:2.1.177:4', severity: 'info' as const, evidence: '- A changelog line for cc:2.1.177:4', affectedFeature: 'tokenomics', surface: undefined, ccVersionTo: '2.1.177' }
    write(fileOf([leftover, codexOpen]))
    vi.mocked(atomicWriteFileSync).mockClear()
    const s = new SentinelState(dir)
    expect(s.closedAtLoad).toBe(1)
    expect(s.handledAtLoad).toBe(1)
    expect(vi.mocked(atomicWriteFileSync)).toHaveBeenCalledTimes(1)
    expect(s.snapshot().findings.map((f) => f.status)).toEqual(['dismissed', 'dismissed'])
    expect(byId(s).get(leftover.id)?.closedBy).toBeUndefined()
  })
})

// 2.1.3-beta.39 (SENT39): the analysis reads release notes alone and cannot
// see what the app depends on, so every analysis finding is a warning; breaking
// is kept for what the app checks itself. A beta's file holds analysis findings
// stored as severity high: an open or muted one loads as a warning, its status
// kept, in the same pass and write as the other repairs. A check's own high
// (a Codex older than the app supports, a Claude Code below a manifest minimum)
// is never touched.
describe('SentinelState: the stored analysis findings of severity high load as warnings (SENT39)', () => {
  const stateFile = () => path.join(dir, 'sentinel', 'sentinel-state.json')
  const high = (id: string, over: Record<string, unknown> = {}) => ({
    id, kind: 'compat' as const, severity: 'high' as const, title: `Change ${id}`, evidence: `- A release note line for ${id}`,
    badgeText: 'Something stops working.', surface: 1, status: 'open' as const, createdAt: 1_000, ...over,
  })
  const claudeOpen = high('cc:2.1.251:111111111111', { ccVersionFrom: '2.1.250', ccVersionTo: '2.1.251' })
  const codexOpen = high('codex-update:0.160.0:222222222222', { provider: 'codex', ccVersionTo: '0.160.0' })
  const claudeMuted = high('cc:2.1.250:333333333333', { status: 'muted' })
  const codexMuted = high('codex-update:0.159.0:444444444444', { provider: 'codex', status: 'muted' })
  const claudeDismissed = high('cc:2.1.249:555555555555', { status: 'dismissed' })
  const codexApplied = high('codex-update:0.158.0:666666666666', { provider: 'codex', status: 'applied' })
  const tooOld = high('codex-version:too-old:0.150.0', { provider: 'codex', title: 'Codex 0.150.0 is older than the app supports', surface: undefined })
  const minimum = high('minver:cc-floor', { title: 'Claude Code is below the minimum', surface: undefined })
  const fileOf = (findings: unknown[]) => ({
    lastSeenCcVersion: '2.1.251', lastSeenCodexVersion: '0.160.0', highestCheckedCcVersion: '2.1.251', highestCheckedCodexVersion: '0.160.0',
    analyzing: false, analyzingProvider: null, lastAnalysisAt: 2_000, lastAnalysisError: null, lastAnalysisFailed: false, lastAnalysisNote: null, findings,
  })
  const write = (data: unknown) => {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify(data, null, 2))
  }
  const byId = (s: SentinelState) => new Map(s.snapshot().findings.map((f) => [f.id, f]))

  it('a stored open and a stored muted analysis finding of severity high load as warn, their status kept', () => {
    write(fileOf([claudeOpen, codexOpen, claudeMuted, codexMuted]))
    const s = new SentinelState(dir)
    for (const f of [claudeOpen, codexOpen, claudeMuted, codexMuted]) expect(byId(s).get(f.id), f.id).toEqual({ ...f, severity: 'warn' })
    expect(JSON.parse(fs.readFileSync(stateFile(), 'utf-8')).findings.map((f: { severity: string }) => f.severity)).toEqual(['warn', 'warn', 'warn', 'warn'])
  })

  it('a check\'s own high is never touched: a Codex older than supported and a Claude Code below a manifest minimum stay breaking', () => {
    write(fileOf([tooOld, minimum, claudeOpen]))
    const s = new SentinelState(dir)
    expect(byId(s).get(tooOld.id)).toEqual(tooOld)
    expect(byId(s).get(minimum.id)).toEqual(minimum)
    expect(byId(s).get(claudeOpen.id)?.severity).toBe('warn')
  })

  it('a dismissed or applied analysis finding is left as stored', () => {
    write(fileOf([claudeDismissed, codexApplied]))
    vi.mocked(atomicWriteFileSync).mockClear()
    const s = new SentinelState(dir)
    expect(byId(s).get(claudeDismissed.id)).toEqual(claudeDismissed)
    expect(byId(s).get(codexApplied.id)).toEqual(codexApplied)
    expect(vi.mocked(atomicWriteFileSync)).not.toHaveBeenCalled()
  })

  it('the regrade is in the load\'s one write, with the other repairs; a second load writes nothing and changes nothing', () => {
    const quoting = { ...codexOpen, id: 'codex-update:0.177.4:777777777777', evidence: '- Deprecated `-c` and `--config` and restricted them to legacy configuration keys. Use dedicated flags or `config.toml` for other settings. (#65357)', ccVersionTo: '0.177.4' }
    write(fileOf([claudeOpen, codexMuted, quoting]))
    vi.mocked(atomicWriteFileSync).mockClear()
    const first = new SentinelState(dir)
    expect(vi.mocked(atomicWriteFileSync)).toHaveBeenCalledTimes(1)
    expect(first.handledAtLoad).toBe(1)
    expect(byId(first).get(claudeOpen.id)?.severity).toBe('warn')
    expect(byId(first).get(codexMuted.id)).toMatchObject({ severity: 'warn', status: 'muted' })
    expect(byId(first).get(quoting.id)).toMatchObject({ status: 'dismissed', closedBy: 'config-overrides-legacy-keys' })
    const written = fs.readFileSync(stateFile(), 'utf-8')
    const mtime = fs.statSync(stateFile()).mtimeMs
    vi.mocked(atomicWriteFileSync).mockClear()
    const second = new SentinelState(dir)
    expect(vi.mocked(atomicWriteFileSync)).not.toHaveBeenCalled()
    expect(fs.readFileSync(stateFile(), 'utf-8')).toBe(written)
    expect(fs.statSync(stateFile()).mtimeMs).toBe(mtime)
    expect(second.snapshot()).toEqual(first.snapshot())
  })

  it('a finding that is not high is left alone: a warn analysis finding and a model notice', () => {
    const warn = high('cc:2.1.247:999999999999', { severity: 'warn' })
    const model = high('models:missing:x-1', { severity: 'warn', evidence: 'article' })
    write(fileOf([warn, model]))
    vi.mocked(atomicWriteFileSync).mockClear()
    const s = new SentinelState(dir)
    expect(s.snapshot().findings).toEqual([warn, model])
    expect(vi.mocked(atomicWriteFileSync)).not.toHaveBeenCalled()
  })
})

// 2.1.3-beta.42 (#845): the analysis also lists a deprecation that still works, as a mild finding (info, with a
// surface). It stays open across a load, is not silenced by the list of handled changes, and gives way to a warning
// of the same passage: the user dismissed or muted a note, not a break. A mild one never lowers a stored warning,
// and takes the place of one only when the app itself closed it.
describe('SentinelState: a mild note of a deprecation and the warning that takes its place (#845)', () => {
  const stateFile = () => path.join(dir, 'sentinel', 'sentinel-state.json')
  const HANDLED_LINE = 'Deprecated `-c` and `--config` and restricted them to legacy configuration keys. Use dedicated flags or `config.toml` for other settings. (#65357)'
  const EVIDENCE = '- The key is deprecated and still works in this release'
  const mild = (over: Record<string, unknown> = {}) => ({
    id: 'codex-update:0.179.0:aaaaaaaaaaaa', kind: 'compat' as const, severity: 'info' as const, title: 'Deprecated, still works: a launch key',
    evidence: EVIDENCE, badgeText: 'The release notes call this a deprecation that still works.', surface: 1, provider: 'codex' as const, status: 'open' as const, createdAt: 1, ...over,
  })
  const warning = (over: Record<string, unknown> = {}) => ({
    ...mild(), severity: 'warn' as const, title: 'The key was dropped', badgeText: 'Sessions will not start.', createdAt: 2, ...over,
  })
  const write = (findings: unknown[]) => {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify({ lastSeenCcVersion: null, analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings }, null, 2))
  }

  it('an open mild finding is still open after a load, quoting a handled line or not, and nothing is written', () => {
    write([mild(), mild({ id: 'codex-update:0.179.0:bbbbbbbbbbbb', evidence: `- ${HANDLED_LINE}` })])
    const before = fs.readFileSync(stateFile(), 'utf-8')
    const s = new SentinelState(dir)
    expect(s.closedAtLoad).toBe(0)
    expect(s.handledAtLoad).toBe(0)
    expect(s.snapshot().findings.map((f) => [f.status, f.severity])).toEqual([['open', 'info'], ['open', 'info']])
    expect(fs.readFileSync(stateFile(), 'utf-8')).toBe(before)
  })

  it('the surface is what makes it a mild one: an info finding with no surface is a leftover and closes, as before', () => {
    write([mild({ surface: undefined }), mild({ id: 'codex-update:0.179.0:bbbbbbbbbbbb', evidence: '- another line of the notes entirely' })])
    const s = new SentinelState(dir)
    expect(s.closedAtLoad).toBe(1)
    expect(s.snapshot().findings.map((f) => f.status)).toEqual(['dismissed', 'open'])
    expect(isUnlistedLeftover(mild())).toBe(false)
    expect(isUnlistedLeftover(mild({ surface: undefined }))).toBe(true)
  })

  it('a dismissed mild finding stays dismissed when it is raised again as mild', () => {
    const s = new SentinelState(dir)
    s.upsertFinding(mild())
    s.setStatus(mild().id, 'dismissed')
    vi.mocked(atomicWriteFileSync).mockClear()
    s.upsertFinding(mild({ createdAt: 9 }))
    expect(s.snapshot().findings).toEqual([mild({ status: 'dismissed' })])
    expect(atomicWriteFileSync).not.toHaveBeenCalled()
  })

  for (const [was, becomes] of [['open', 'open'], ['dismissed', 'open'], ['muted', 'muted']] as const) {
    it(`a warning takes the place of a ${was} mild finding of its id: title, note and severity are the warning's, the status is ${becomes}, written once`, () => {
      const s = new SentinelState(dir)
      s.upsertFinding(mild({ status: was }))
      vi.mocked(atomicWriteFileSync).mockClear()
      let pushes = 0; s.subscribe(() => pushes++)
      s.upsertFinding(warning())
      expect(s.snapshot().findings).toEqual([{ ...warning(), status: becomes }])
      expect(atomicWriteFileSync).toHaveBeenCalledTimes(1)
      expect(pushes).toBe(1)
      expect(new SentinelState(dir).snapshot().findings).toEqual([{ ...warning(), status: becomes }])
    })
  }

  it('a warning takes the place of a dismissed mild finding of its quote under another id, keeping that id and the list order', () => {
    const s = new SentinelState(dir)
    const other = mild({ id: 'codex-update:0.179.0:other', evidence: '- an unrelated line of the notes' })
    s.upsertFinding(other)
    s.upsertFinding(mild({ id: 'codex-update:0.179.0:older-id', status: 'dismissed' }))
    s.upsertFinding(warning())
    expect(s.snapshot().findings).toEqual([other, { ...warning(), id: 'codex-update:0.179.0:older-id', status: 'open' }])
  })

  // The app's own closing is not the user's choice. An earlier check can have stored the 0.179.0 line as a warning:
  // the load closes it as handled, and the note of the same passage is then listed in its place.
  const NOTICE = '- #68347 Warn once per TUI launch about deprecated `-c` overrides'
  for (const [how, stored] of [['its id', 'codex-update:0.179.0:aaaaaaaaaaaa'], ['its quote under another id', 'codex-update:0.179.0:older-id']] as const) {
    it(`a mild finding takes the place of a warning the app closed as handled, met by ${how}: the stored id kept, open, written once`, () => {
      write([warning({ id: stored, evidence: NOTICE })])
      const s = new SentinelState(dir)
      expect(s.snapshot().findings[0]).toMatchObject({ status: 'dismissed', closedBy: 'startup-notice-on-config-overrides' })
      vi.mocked(atomicWriteFileSync).mockClear()
      s.upsertFinding(mild({ evidence: NOTICE }))
      const listed = [mild({ id: stored, evidence: NOTICE })]
      expect(s.snapshot().findings).toEqual(listed)
      expect(atomicWriteFileSync).toHaveBeenCalledTimes(1)
      expect(new SentinelState(dir).snapshot().findings).toEqual(listed)
    })
  }

  for (const status of ['open', 'dismissed', 'muted'] as const) {
    it(`a mild finding never takes the place of a warning that is ${status} by no act of the app: nothing changes and nothing is written`, () => {
      const s = new SentinelState(dir)
      s.upsertFinding(warning({ status }))
      vi.mocked(atomicWriteFileSync).mockClear()
      s.upsertFinding(mild())
      s.upsertFinding(mild({ id: 'codex-update:0.179.0:another-id' }))
      expect(s.snapshot().findings).toEqual([warning({ status })])
      expect(atomicWriteFileSync).not.toHaveBeenCalled()
    })
  }
})
