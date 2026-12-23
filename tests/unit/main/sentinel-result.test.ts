/**
 * 2.1.3-beta.36 (lane SVS): Sentinel's result rules, row by row against the
 * approved Services and Sentinel v4 (canvas 2db7e0ab91292cecba6c3577, its
 * script's result(), drawPart() and drawMarks()): an assistant's result, the
 * Sentinel part's dot and tip, and an assistant's mark. Info raises no mark
 * and keeps the dot green; a muted finding is listed and not counted.
 */
import { describe, it, expect } from 'vitest'
import {
  harnessResult, sentinelDot, harnessMark, harnessFindings, versionStateOf, modelsWord, modelsTone, failWords, isAccountFailure, findingHarness,
} from '../../../src/shared/sentinel-result'
import { SENTINEL_PROVIDERS, emptyHarnessRecord, type SentinelFinding, type SentinelHarnessRecord, type SentinelProvider, type SentinelStateSnapshot } from '../../../src/shared/sentinel-types'

const [CC, OTHER] = SENTINEL_PROVIDERS as [SentinelProvider, SentinelProvider]
const BOTH = [CC, OTHER]

let n = 0
function finding(severity: SentinelFinding['severity'], extra: Partial<SentinelFinding> = {}): SentinelFinding {
  n++
  return { id: `cc:2.1.142:${n}`, kind: 'compat', severity, title: `Finding ${n}`, evidence: 'quoted line', status: 'open', createdAt: n, surface: 1, ...extra }
}
function rec(extra: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord {
  return { ...emptyHarnessRecord(), installed: '2.1.142', tested: '2.1.142', versionState: 'in range', modelsFound: 4, modelsKnown: 4, checkedAt: 1000, ...extra }
}
function snap(findings: SentinelFinding[], harnesses: Partial<Record<SentinelProvider, SentinelHarnessRecord>> = { [CC]: rec(), [OTHER]: rec({ installed: '0.41.0', tested: '0.41.2' }) }): SentinelStateSnapshot {
  return { lastSeenCcVersion: '2.1.142', analyzing: false, lastAnalysisAt: 1000, lastAnalysisError: null, findings, harnesses }
}

describe('an assistant\'s result (design result())', () => {
  it('reads each rule in its order', () => {
    // checking, only while its check runs, before everything
    expect(harnessResult(snap([finding('high')], { [CC]: rec({ running: true }) }), CC)).toMatchObject({ state: 'busy', word: 'checking' })
    // N breaking and N warning(s) come before not checked: a row that counts one says it (UX review, 12 Dec)
    expect(harnessResult(snap([finding('high')], { [CC]: rec({ failed: 'limit' }) }), CC)).toMatchObject({ state: 'high', word: '1 breaking' })
    expect(harnessResult(snap([finding('warn')], { [CC]: rec({ failed: 'limit' }) }), CC)).toMatchObject({ state: 'warn', word: '1 warning' })
    // not checked: its check could not run and it counts neither of those
    expect(harnessResult(snap([], { [CC]: rec({ failed: 'limit' }) }), CC)).toMatchObject({ state: 'void', word: 'not checked' })
    expect(harnessResult(snap([finding('info')], { [CC]: rec({ failed: 'limit', versionState: 'untested' }) }), CC)).toMatchObject({ state: 'void', word: 'not checked' })
    // no record yet (a file written before this beta) reads as not checked
    expect(harnessResult(snap([], {}), CC)).toMatchObject({ state: 'void', word: 'not checked' })
    // N breaking
    expect(harnessResult(snap([finding('high'), finding('warn')]), CC)).toMatchObject({ state: 'high', word: '1 breaking', high: 1, warn: 1 })
    // N warning(s)
    expect(harnessResult(snap([finding('warn')]), CC)).toMatchObject({ state: 'warn', word: '1 warning' })
    expect(harnessResult(snap([finding('warn'), finding('warn')]), CC)).toMatchObject({ state: 'warn', word: '2 warnings' })
    // a warning outranks untested
    expect(harnessResult(snap([finding('warn')], { [CC]: rec({ versionState: 'untested' }) }), CC).word).toBe('1 warning')
    // untested, before info
    expect(harnessResult(snap([finding('info')], { [CC]: rec({ versionState: 'untested' }) }), CC)).toMatchObject({ state: 'warn', word: 'untested' })
    // N info
    expect(harnessResult(snap([finding('info'), finding('info')]), CC)).toMatchObject({ state: 'info', word: '2 info' })
    // no issues
    expect(harnessResult(snap([]), CC)).toMatchObject({ state: 'ok', word: 'no issues' })
    // newer (its changes were analysed) is not untested
    expect(harnessResult(snap([], { [CC]: rec({ versionState: 'newer' }) }), CC).word).toBe('no issues')
  })

  it('counts each assistant\'s own findings; one with no provider is the legacy assistant\'s', () => {
    const s = snap([finding('high'), finding('warn', { provider: OTHER })])
    expect(findingHarness({})).toBe(CC)
    expect(harnessResult(s, CC).word).toBe('1 breaking')
    expect(harnessResult(s, OTHER).word).toBe('1 warning')
  })

  it('a muted finding is listed, dimmed, and not counted', () => {
    const muted = finding('high', { status: 'muted' })
    const s = snap([muted])
    expect(harnessResult(s, CC).word).toBe('no issues')
    expect(harnessFindings(s, CC).map((f) => f.id)).toEqual([muted.id])
  })

  it('a finding that does not reach this install is neither listed nor counted; dismissed and applied ones are gone', () => {
    const managed = finding('high', { title: 'enforceAvailableModels now applies' })
    const gone = [finding('high', { status: 'dismissed' }), finding('warn', { status: 'applied' })]
    const proposal = finding('info', { kind: 'registry-proposal' })
    const s = snap([managed, ...gone, proposal])
    expect(harnessResult(s, CC).word).toBe('no issues')
    expect(harnessFindings(s, CC)).toEqual([])
  })

  it('lists breaking first, then warnings, then info', () => {
    const a = finding('info'), b = finding('warn'), c = finding('high'), d = finding('warn')
    expect(harnessFindings(snap([a, b, c, d]), CC).map((f) => f.id)).toEqual([c.id, b.id, d.id, a.id])
  })
})

describe('the Sentinel part\'s dot and tip (design drawPart())', () => {
  it('reads each rule in its order', () => {
    expect(sentinelDot(snap([finding('high')], { [CC]: rec(), [OTHER]: rec({ running: true }) }), BOTH)).toEqual({ state: 'wait', tip: 'Sentinel: checking' })
    // breaking outranks a harness that was not checked
    expect(sentinelDot(snap([finding('high')], { [CC]: rec(), [OTHER]: rec({ failed: 'limit', installed: '0.41.0' }) }), BOTH)).toEqual({ state: 'down', tip: 'Sentinel: 1 breaking' })
    // one whose row says not checked (it counts no breaking or warning) outranks a warning
    expect(sentinelDot(snap([finding('warn', { provider: OTHER })], { [CC]: rec({ failed: 'signed-out' }), [OTHER]: rec() }), BOTH)).toEqual({ state: 'void', tip: 'Sentinel: Claude Code 2.1.142 not checked' })
    // a failed check that counts a warning is that row's warning, not a not checked: the dot never names a state no row shows
    expect(sentinelDot(snap([finding('warn')], { [CC]: rec({ failed: 'signed-out' }), [OTHER]: rec() }), BOTH)).toEqual({ state: 'warn', tip: 'Sentinel: 1 warning' })
    expect(sentinelDot(snap([finding('warn'), finding('warn')]), BOTH)).toEqual({ state: 'warn', tip: 'Sentinel: 2 warnings' })
    expect(sentinelDot(snap([finding('info')], { [CC]: rec({ versionState: 'untested' }), [OTHER]: rec() }), BOTH)).toEqual({ state: 'warn', tip: 'Sentinel: Claude Code 2.1.142 untested' })
    // info alone: the dot stays green and the tip names what the panel lists
    expect(sentinelDot(snap([finding('info')]), BOTH)).toEqual({ state: 'ok', tip: 'Sentinel: 1 info' })
    expect(sentinelDot(snap([]), BOTH)).toEqual({ state: 'ok', tip: 'Sentinel: no issues' })
  })

  it('reads only the assistants in use', () => {
    const s = snap([finding('high', { provider: OTHER })], { [CC]: rec() })
    expect(sentinelDot(s, [CC])).toEqual({ state: 'ok', tip: 'Sentinel: no issues' })
  })

  it('a muted finding is not counted', () => {
    expect(sentinelDot(snap([finding('high', { status: 'muted' })]), BOTH).state).toBe('ok')
  })
})

describe('an assistant\'s mark (design drawMarks())', () => {
  it('red with the breaking count, amber with the warnings, none for info or nothing', () => {
    expect(harnessMark(snap([finding('high'), finding('high'), finding('warn')]), CC)).toEqual({ tone: 'down', count: 2, tip: 'Claude Code 2.1.142 · 2 breaking' })
    expect(harnessMark(snap([finding('warn')]), CC)).toEqual({ tone: 'warn', count: 1, tip: 'Claude Code 2.1.142 · 1 warning' })
    expect(harnessMark(snap([finding('info'), finding('info')]), CC)).toBeNull()
    expect(harnessMark(snap([]), CC)).toBeNull()
    // untested and not checked raise no mark either (nothing counted)
    expect(harnessMark(snap([], { [CC]: rec({ versionState: 'untested' }) }), CC)).toBeNull()
    expect(harnessMark(snap([], { [CC]: rec({ failed: 'limit' }) }), CC)).toBeNull()
  })
  it('a muted finding raises none', () => {
    expect(harnessMark(snap([finding('high', { status: 'muted' })]), CC)).toBeNull()
  })
})

describe('an assistant whose check could not run', () => {
  // Kept from before the design (owner answers review): a finding that
  // reaches the setup still raises its colour; the design's shown() hid it.
  // The UX review of the shots (12 Dec) found a row that said not checked
  // beside a red mark and a live list of findings: the row, the dot and the
  // mark are one reading, the failed check said inside the row.
  it('keeps its findings listed, counted and marked; its row, its mark and the dot all say breaking', () => {
    const high = finding('high')
    const s = snap([high], { [CC]: rec({ failed: 'limit' }), [OTHER]: rec() })
    expect(harnessFindings(s, CC)).toEqual([high])
    expect(harnessResult(s, CC)).toMatchObject({ state: 'high', word: '1 breaking', high: 1 })
    expect(harnessMark(s, CC)).toMatchObject({ tone: 'down', count: 1 })
    expect(sentinelDot(s, BOTH)).toEqual({ state: 'down', tip: 'Sentinel: 1 breaking' })
  })

  it('a warning is the same: the row says it, the mark says it, and the dot never says not checked for a row that does not', () => {
    const warn = snap([finding('warn')], { [CC]: rec({ failed: 'unreachable' }), [OTHER]: rec() })
    expect(harnessResult(warn, CC)).toMatchObject({ state: 'warn', word: '1 warning', warn: 1 })
    expect(harnessMark(warn, CC)).toMatchObject({ tone: 'warn', count: 1 })
    expect(sentinelDot(warn, BOTH)).toEqual({ state: 'warn', tip: 'Sentinel: 1 warning' })
  })

  it('the row says not checked only when it counts neither, and so does the dot', () => {
    const none = snap([], { [CC]: rec({ failed: 'unreachable' }), [OTHER]: rec() })
    expect(harnessResult(none, CC)).toMatchObject({ state: 'void', word: 'not checked' })
    expect(harnessMark(none, CC)).toBeNull()
    expect(sentinelDot(none, BOTH)).toEqual({ state: 'void', tip: 'Sentinel: Claude Code 2.1.142 not checked' })
    // A muted breaking finding is not counted: the row has nothing to name.
    const muted = snap([finding('high', { status: 'muted' })], { [CC]: rec({ failed: 'limit' }), [OTHER]: rec() })
    expect(harnessResult(muted, CC)).toMatchObject({ state: 'void', word: 'not checked' })
  })
})

describe('the checks\' words', () => {
  it('Version: in range, newer, untested', () => {
    expect(versionStateOf('0.41.0', '0.41.2', false)).toBe('in range')
    expect(versionStateOf('0.41.2', '0.41.2', false)).toBe('in range')
    expect(versionStateOf('0.42.0', '0.41.2', true)).toBe('newer')
    expect(versionStateOf('0.42.0', '0.41.2', false)).toBe('untested')
    expect(versionStateOf(null, '0.41.2', true)).toBeNull()
    expect(versionStateOf('0.42.0', null, true)).toBeNull()
  })
  it('Models: covered, N new', () => {
    expect(modelsWord(4, 4)).toEqual({ word: 'covered', ok: true })
    expect(modelsWord(5, 3)).toEqual({ word: '2 new', ok: false })
    expect(modelsWord(null, 3)).toBeNull()
  })
  it('Models: a list that could not be read says so, whatever figures are held', () => {
    expect(modelsWord(null, null, true)).toEqual({ word: 'could not be read', ok: false, unread: true })
    expect(modelsWord(4, 4, true)).toEqual({ word: 'could not be read', ok: false, unread: true })
    expect(modelsWord(4, 4, false)).toEqual({ word: 'covered', ok: true })
  })
  it('Models, when a model is new: the tone of the model findings it comes with, breaking over a warning, amber with none', () => {
    const model = (severity: SentinelFinding['severity'], id = 'models:missing:opus-9') => finding(severity, { id })
    expect(modelsTone([model('high')])).toBe('high')
    expect(modelsTone([model('warn'), model('high', 'models:retired:old')])).toBe('high')
    expect(modelsTone([model('warn')])).toBe('warn')
    expect(modelsTone([model('info', 'models:fixture-stale:2026-01-01')])).toBe('warn')
    expect(modelsTone([])).toBe('warn')
    // A breaking finding of another kind does not colour it.
    expect(modelsTone([finding('high')])).toBe('warn')
  })
  it('Models, when a model is new: a muted breaking model finding is dimmed and not counted, so it does not colour it', () => {
    const model = (severity: SentinelFinding['severity'], status: SentinelFinding['status'], id = 'models:missing:opus-9') => finding(severity, { id, status })
    expect(modelsTone([model('high', 'muted')])).toBe('warn')
    // Only the open one speaks: a muted breaking one beside an open warning is amber; an open breaking one still reads red.
    expect(modelsTone([model('high', 'muted', 'models:retired:old'), model('warn', 'open')])).toBe('warn')
    expect(modelsTone([model('high', 'muted', 'models:retired:old'), model('high', 'open')])).toBe('high')
  })
  it('a failure in a few words, and which are the account\'s', () => {
    expect(failWords('limit')).toBe('Limit reached')
    expect(failWords('signed-out')).toBe('Signed out')
    expect(failWords('unreachable')).toBe('Unreachable')
    // A Re-run the launch rule refused because main could not read whether the assistant is on.
    expect(failWords('unreadable')).toBe('Setting unread')
    expect(failWords(null)).toBeNull()
    expect(['limit', 'signed-out', 'inactive'].every((c) => isAccountFailure(c as never))).toBe(true)
    expect(['unreachable', 'notes', 'failed', 'unreadable'].some((c) => isAccountFailure(c as never))).toBe(false)
  })
})

// 2.1.3-beta.42 (#845): a mild finding (a deprecation that still works: info, from the analysis, with a surface).
describe('a mild finding of the analysis raises no mark (#845)', () => {
  it('the row reads 1 info, there is no mark and the dot stays green', () => {
    // (This file names no assistant: the other one's finding, as every case here takes it.)
    const mild = finding('info', { provider: OTHER, title: 'Deprecated, still works: a launch key' })
    const s = snap([mild])
    expect(harnessResult(s, OTHER)).toMatchObject({ state: 'info', word: '1 info', high: 0, warn: 0 })
    expect(harnessMark(s, OTHER)).toBeNull()
    expect(sentinelDot(s, BOTH)).toEqual({ state: 'ok', tip: 'Sentinel: 1 info' })
    expect(harnessFindings(s, OTHER).map((f) => f.id)).toEqual([mild.id])
  })
})
