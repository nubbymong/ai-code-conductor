// The Sentinel part's dot in the title bar (2.1.3-beta.36, lane SVS; the
// approved Services and Sentinel v4, canvas 2db7e0ab91292cecba6c3577): the
// worst result of the assistants in use, with its hover, read by
// sentinel/SentinelDot.tsx from shared/sentinel-result.ts sentinelDot. It
// replaces the dot's own states (hidden, analyzing, reviewed, incomplete,
// findings, high): the reachability calibration and the failed-check rule
// these tests held are kept, in the new words.
import { describe, it, expect } from 'vitest'
import { sentinelDot } from '../../src/shared/sentinel-result'
import { emptyHarnessRecord, SENTINEL_LEGACY_PROVIDER, SENTINEL_PROVIDERS, type SentinelHarnessRecord, type SentinelStateSnapshot } from '../../src/shared/sentinel-types'

const H = SENTINEL_LEGACY_PROVIDER
const record = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => ({ ...emptyHarnessRecord(), installed: '2.1.300', tested: '2.1.300', versionState: 'in range', checkedAt: 1, ...over })
const base = (over: Partial<SentinelStateSnapshot> = {}): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings: [], harnesses: { [H]: record() }, ...over,
})
const f = (over: object) => ({ id: 'x', kind: 'compat', severity: 'warn', title: 't', evidence: 'e', status: 'open', createdAt: 1, ...over }) as never
const dot = (snap: SentinelStateSnapshot | null) => sentinelDot(snap, [H])

describe('the dot: the worst result of the assistants in use', () => {
  it('no record yet: a ring, not checked', () => expect(dot(base({ harnesses: {} }))).toEqual({ state: 'void', tip: 'Sentinel: Claude Code not checked' }))
  it('clear: green, no issues', () => expect(dot(base())).toEqual({ state: 'ok', tip: 'Sentinel: no issues' }))
  it('checking wins', () => expect(dot(base({ harnesses: { [H]: record({ running: true }) }, findings: [f({ severity: 'high' })] })).state).toBe('wait'))
  it('an open breaking finding that reaches the setup: red', () =>
    expect(dot(base({ findings: [f({ severity: 'high' })] }))).toEqual({ state: 'down', tip: 'Sentinel: 1 breaking' }))
  it('an open warning that reaches the setup: amber', () =>
    expect(dot(base({ findings: [f({})] }))).toEqual({ state: 'warn', tip: 'Sentinel: 1 warning' }))
  it('muted, dismissed and applied findings do not count', () =>
    expect(dot(base({ findings: [f({ status: 'muted', severity: 'high' }), f({ id: 'y', status: 'dismissed' }), f({ id: 'z', status: 'applied' })] })).state).toBe('ok'))

  // ── Reachability calibration: amber and red mean "this reaches YOUR setup" ──
  it('managed-only and unused-env warnings stay green (inert for a non-managed account)', () =>
    expect(dot(base({
      findings: [
        f({ id: 'm', title: 'enforceAvailableModels', evidence: 'Added enforceAvailableModels managed setting' }),
        f({ id: 'e', title: 'env', evidence: 'redirected via ANTHROPIC_DEFAULT_*_MODEL environment variables' }),
      ],
    })).state).toBe('ok'))

  it('the real CC 2.1.177 report (2 inert warnings + 3 info) stays green, never amber or red', () => {
    const d = dot(base({
      findings: [
        f({ id: '0', severity: 'warn', title: 'enforceAvailableModels constrains --model', evidence: 'Added enforceAvailableModels managed setting' }),
        f({ id: '1', severity: 'warn', title: 'env vars blocked', evidence: 'redirected via ANTHROPIC_DEFAULT_*_MODEL environment variables' }),
        f({ id: '2', kind: 'info', severity: 'info', title: 'Remote Control attach no longer mutates model' }),
        f({ id: '3', kind: 'info', severity: 'info', title: 'Background sessions isolate ANTHROPIC_* env' }),
        f({ id: '4', kind: 'info', severity: 'info', title: 'Fable 5 auto-mode may emit Opus 4.7 IDs' }),
      ],
    }))
    expect(d.state).toBe('ok')
    expect(d.tip).not.toMatch(/breaking|warning/)
  })

  it('a reaching warning among inert findings: amber; a reaching breaking one: red', () => {
    expect(dot(base({ findings: [f({ id: 'inert', evidence: 'managed setting' }), f({ id: 'real', title: 'statusline schema changed', evidence: 'cost renamed to totalCostUsd' })] })).state).toBe('warn')
    expect(dot(base({ findings: [f({ id: 'inert', kind: 'info', severity: 'info', title: 'fyi' }), f({ id: 'real', severity: 'high', title: 'statusline schema break', evidence: 'cost renamed' })] })).state).toBe('down')
  })
})

// PR 4 (owner answers review, E-S3): after a check that did not complete, the
// part says so instead of "no issues". beta.36: the assistant's own record
// says it (its failure), as a ring.
describe('a check that could not run', () => {
  const failed = base({ harnesses: { [H]: record({ failed: 'unreachable' }) }, lastAnalysisFailed: true, lastAnalysisError: 'AI analysis could not reach its service.' })
  it('no finding reaching the setup: a ring, and the hover names the assistant not checked', () =>
    expect(dot(failed)).toEqual({ state: 'void', tip: 'Sentinel: Claude Code 2.1.300 not checked' }))
  // The design's shown(): an older check's findings are not shown while its
  // check could not run, so they raise nothing; another assistant's do.
  it("its own breaking finding, an older check's, raises nothing: the ring stays; another assistant's still raises red; a check that runs still wins", () => {
    expect(dot({ ...failed, findings: [f({ severity: 'high' })] })).toEqual({ state: 'void', tip: 'Sentinel: Claude Code 2.1.300 not checked' })
    const other = SENTINEL_PROVIDERS.find((h) => h !== H)!
    const both = { ...failed, harnesses: { ...failed.harnesses, [other]: record({ installed: '0.41.0' }) }, findings: [f({ severity: 'high', provider: other })] }
    expect(sentinelDot(both, [H, other])).toEqual({ state: 'down', tip: 'Sentinel: 1 breaking' })
    expect(dot({ ...failed, harnesses: { [H]: record({ failed: 'unreachable', running: true }) } }).state).toBe('wait')
  })
  it('a message that is not a failed check (unmatched findings, a refusal, a carried problem) leaves the dot as it was', () => {
    for (const msg of [
      'One finding from the analysis of Claude Code 2.1.300 could not be matched to its changelog, so it is not shown and the update will be analysed again at the next check.',
      'Claude Code is off. Turn it on in Settings, Accounts.',
      'claude --version unavailable',
    ]) expect(dot(base({ lastAnalysisError: msg })).state, msg).toBe('ok')
  })
})
