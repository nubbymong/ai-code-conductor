import { describe, it, expect } from 'vitest'
import {
  surfaceLabel,
  formatFindingText,
  formatSentinelReportText,
  sentinelTransparencyText,
} from '../../../src/renderer/components/sentinel/sentinel-report-text'
import type { SentinelFinding, SentinelHarnessRecord, SentinelProvider, SentinelStateSnapshot } from '../../../src/shared/sentinel-types'

// 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
// 2db7e0ab91292cecba6c3577): the copied report is a section for each
// assistant in use, the assistant first (the open row's leads): its result,
// why it was not checked, when it was, its Version and Models checks, its
// findings as the overlay lists them, and those reaching nothing here apart.

function finding(over: Partial<SentinelFinding> = {}): SentinelFinding {
  return {
    id: over.id ?? 'cc:2.1.177:1',
    kind: over.kind ?? 'compat',
    severity: over.severity ?? 'high',
    title: over.title ?? 'Session spawn flag renamed',
    evidence: over.evidence ?? 'Renamed --print to --headless',
    affectedFeature: over.affectedFeature,
    badgeText: over.badgeText,
    surface: over.surface,
    proposedPatch: over.proposedPatch,
    status: over.status ?? 'open',
    createdAt: over.createdAt ?? 1,
    ...(over.provider ? { provider: over.provider } : {}),
  }
}
const AT = 1700000000000
const rec = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => ({
  installed: '2.1.177', tested: '2.1.177', versionState: 'in range', modelsFound: null, modelsKnown: null, checkedAt: AT, running: false, failed: null, account: null, ...over,
})

const snap = (over: Partial<SentinelStateSnapshot> = {}): SentinelStateSnapshot => ({
  lastSeenCcVersion: over.lastSeenCcVersion ?? '2.1.177',
  analyzing: over.analyzing ?? false,
  lastAnalysisAt: over.lastAnalysisAt ?? AT,
  lastAnalysisError: over.lastAnalysisError ?? null,
  lastAnalysisNote: over.lastAnalysisNote ?? null,
  findings: over.findings ?? [],
  harnesses: over.harnesses ?? { claude: rec() },
})
const CLAUDE: SentinelProvider[] = ['claude']
const BOTH: SentinelProvider[] = ['claude', 'codex']

describe('surfaceLabel', () => {
  it('maps 1-4 to human labels, null otherwise', () => {
    expect(surfaceLabel(1)).toBe('session launch')
    expect(surfaceLabel(3)).toBe('statusline hook')
    expect(surfaceLabel(undefined)).toBeNull()
    expect(surfaceLabel(9)).toBeNull()
  })
})

describe('formatFindingText', () => {
  it('renders [BREAKING], title with surface, what-breaks, and evidence', () => {
    const text = formatFindingText(finding({ surface: 1, badgeText: 'CCC sessions will not start' }))
    expect(text).toBe(
      '[BREAKING] Session spawn flag renamed (session launch)\n' +
        'CCC sessions will not start\n' +
        'Renamed --print to --headless',
    )
  })

  it('omits the surface parenthetical when there is no surface', () => {
    const text = formatFindingText(finding({ surface: undefined, badgeText: undefined }))
    expect(text.startsWith('[BREAKING] Session spawn flag renamed\n')).toBe(true)
    expect(text).not.toContain('()')
  })
})

describe('formatSentinelReportText', () => {
  it("a section for the assistant: its result, when it was checked, its version check, then each finding listed", () => {
    const findings: SentinelFinding[] = [
      finding({ id: 'b1', title: 'Hooks contract changed', surface: 3, evidence: 'statusline payload drops model.id' }),
    ]
    expect(formatSentinelReportText(snap({ findings }), CLAUDE)).toBe([
      'Claude Code 2.1.177: 1 breaking',
      `Checked ${new Date(AT).toISOString()}`,
      'Version 2.1.177, tested 2.1.177: in range',
      '',
      '[BREAKING] Hooks contract changed (statusline hook)',
      'statusline payload drops model.id',
      '',
    ].join('\n'))
  })

  it('nothing found: the result says no issues', () => {
    expect(formatSentinelReportText(snap(), CLAUDE).split('\n')[0]).toBe('Claude Code 2.1.177: no issues')
  })

  it('handles a null snapshot without throwing: each assistant not checked', () => {
    expect(() => formatSentinelReportText(null, BOTH)).not.toThrow()
    expect(formatSentinelReportText(null, BOTH)).toBe('Claude Code: not checked\n\nCodex: not checked\n')
  })

  it('breaking first, then warnings, then info; a muted one says so; those reaching nothing here apart, at the end', () => {
    const findings: SentinelFinding[] = [
      finding({ id: 'w', severity: 'warn', title: 'A warning', evidence: 'statusline payload drops cost' }),
      finding({ id: 'b', severity: 'high', title: 'A break', evidence: 'statusline payload drops model.id' }),
      finding({ id: 'm', severity: 'warn', status: 'muted', title: 'A muted one', evidence: 'statusline payload drops cwd' }),
      finding({ id: 'managed', severity: 'warn', title: 'enforceAvailableModels constrains --model', evidence: 'Added enforceAvailableModels managed setting' }),
      finding({ id: 'gone', severity: 'high', status: 'dismissed', title: 'Dismissed' }),
    ]
    const text = formatSentinelReportText(snap({ findings }), CLAUDE)
    const heads = text.split('\n').filter((l) => l.startsWith('['))
    expect(heads).toEqual(['[BREAKING] A break', '[WARNING] A warning', '[WARNING] A muted one (muted)', '[WARNING] enforceAvailableModels constrains --model'])
    expect(text.indexOf('Not reaching this setup:')).toBeGreaterThan(text.indexOf('A muted one'))
    expect(text.indexOf('Not reaching this setup:')).toBeLessThan(text.indexOf('enforceAvailableModels'))
    expect(text).not.toContain('Dismissed')
    expect(text.split('\n')[0]).toBe('Claude Code 2.1.177: 1 breaking')
  })

  it("the last check's note closes the report", () => {
    const text = formatSentinelReportText(snap({ lastAnalysisError: 'One finding could not be matched to its changelog; use Re-run again.' }), CLAUDE)
    expect(text.endsWith('\n\nNote: One finding could not be matched to its changelog; use Re-run again.\n')).toBe(true)
  })

  it('an update recorded as checked with a note: the note closes the report too, after the problem', () => {
    const recorded = 'One finding from the analysis of Claude Code 2.1.177 could not be matched to its changelog after 3 analyses, so it is not shown and the update is recorded as checked.'
    expect(formatSentinelReportText(snap({ lastAnalysisNote: recorded }), CLAUDE).endsWith(`\n\nNote: ${recorded}\n`)).toBe(true)
    const both = formatSentinelReportText(snap({ lastAnalysisError: 'claude --version unavailable', lastAnalysisNote: recorded }), CLAUDE)
    expect(both.endsWith(`\n\nNote: claude --version unavailable\n\nNote: ${recorded}\n`)).toBe(true)
    expect(formatSentinelReportText(snap({ lastAnalysisNote: '  ' }), CLAUDE)).not.toContain('Note:')
  })

  it('a model list that could not be read is said, with no count and nothing called covered', () => {
    const text = formatSentinelReportText(snap({ harnesses: { claude: rec({ modelsUnread: true }) } }), CLAUDE)
    expect(text.split('\n')).toContain('Models: could not be read')
    expect(text).not.toContain('covered')
  })

  it('a check that could not run says why; untested and new models say so', () => {
    const text = formatSentinelReportText(snap({ harnesses: { claude: rec({ failed: 'limit', checkedAt: null, installed: '2.1.178', versionState: 'untested', modelsFound: 6, modelsKnown: 4 }) } }), CLAUDE)
    expect(text.split('\n')).toEqual([
      'Claude Code 2.1.178: not checked',
      'Not checked: Limit reached',
      'Version 2.1.178, tested 2.1.177: untested',
      'Models 6 found, 4 known: 2 new',
      '',
    ])
  })

  it('the time of a check that could not run is the last one that ran, and says so', () => {
    const lines = formatSentinelReportText(snap({ harnesses: { claude: rec({ failed: 'limit', installed: '2.1.178', tested: '2.1.178' }) } }), CLAUDE).split('\n')
    expect(lines.slice(0, 3)).toEqual(['Claude Code 2.1.178: not checked', 'Not checked: Limit reached', `Last checked ${new Date(AT).toISOString()}`])
    // A check that ran says Checked.
    expect(formatSentinelReportText(snap({ harnesses: { claude: rec() } }), CLAUDE)).toContain(`\nChecked ${new Date(AT).toISOString()}\n`)
  })
})

// P3.9 (row 42): Sentinel watches each assistant in use. 2.1.3-beta.36: the
// report is a section for each, the open row's first; Claude Code alone is
// its one section.
describe('Sentinel for Codex: the lines that name the assistants (P3.9)', () => {
  const both = { claudeOn: true, codexOn: true }
  const codexOnly = { claudeOn: false, codexOn: true }
  const claudeOnly = { claudeOn: true, codexOn: false }
  const withCodex = snap({ harnesses: { claude: rec(), codex: rec({ installed: '0.155.1', tested: '0.155.1' }) } })

  it("a Codex surface 3 is its session files, not Claude's statusline hook", () => {
    expect(surfaceLabel(3, 'codex')).toBe('session files')
    expect(surfaceLabel(1, 'codex')).toBe('session launch')
    expect(surfaceLabel(3)).toBe('statusline hook')
    expect(surfaceLabel(3, 'claude')).toBe('statusline hook')
    expect(surfaceLabel(undefined, 'codex')).toBeNull()
  })

  it("a Codex finding's copy says it is Codex's; Claude's copy is unchanged", () => {
    const codex = finding({ surface: 3, badgeText: 'status line readouts die', provider: 'codex' })
    expect(formatFindingText(codex).split('\n')[0]).toBe('[BREAKING] Session spawn flag renamed (Codex, session files)')
    const noSurface = finding({ severity: 'warn', surface: undefined, provider: 'codex' })
    expect(formatFindingText(noSurface).split('\n')[0]).toBe('[WARNING] Session spawn flag renamed (Codex)')
    expect(formatFindingText(finding({ surface: 3 })).split('\n')[0]).toBe('[BREAKING] Session spawn flag renamed (statusline hook)')
  })

  it('a section for each assistant in use, Claude Code first unless the Codex row is open', () => {
    const at = new Date(AT).toISOString()
    const claude = ['Claude Code 2.1.177: no issues', `Checked ${at}`, 'Version 2.1.177, tested 2.1.177: in range']
    const codexLines = ['Codex 0.155.1: no issues', `Checked ${at}`, 'Version 0.155.1, tested 0.155.1: in range']
    expect(formatSentinelReportText(withCodex, BOTH)).toBe([...claude, '', ...codexLines, ''].join('\n'))
    expect(formatSentinelReportText(withCodex, BOTH, { first: 'codex' })).toBe([...codexLines, '', ...claude, ''].join('\n'))
    expect(formatSentinelReportText(withCodex, ['codex'])).toBe([...codexLines, ''].join('\n'))
    expect(formatSentinelReportText(withCodex, CLAUDE)).toBe([...claude, ''].join('\n'))
    // A row open that is not in use changes nothing.
    expect(formatSentinelReportText(withCodex, CLAUDE, { first: 'codex' })).toBe([...claude, ''].join('\n'))
  })

  // Owner findings 2026-10-11: with Codex on and no Codex check completed,
  // the panel and the report said "Codex unknown" and called it compatible.
  it('an assistant with no completed check is not checked, and nothing calls it clear', () => {
    const text = formatSentinelReportText(snap(), BOTH)
    expect(text).toContain('Codex: not checked')
    expect(text).toContain('Claude Code 2.1.177: no issues')
    expect(text).not.toContain('unknown')
    expect(text).not.toContain('compatible')
  })

  it("a Codex finding is in Codex's section", () => {
    const f = finding({ id: 'x', surface: 3, evidence: 'session file layout changed', provider: 'codex' })
    const text = formatSentinelReportText({ ...withCodex, findings: [f] }, BOTH)
    expect(text.indexOf('[BREAKING] Session spawn flag renamed (Codex, session files)')).toBeGreaterThan(text.indexOf('Codex 0.155.1: 1 breaking'))
  })

  it('the Transparency card says what Sentinel watches and that each is checked on its own account; Claude Code alone reads as before', () => {
    expect(sentinelTransparencyText(claudeOnly)).toBe('Watches Claude Code updates for changes that could break your setup and proposes fixes. Off by default because it spends Claude tokens when Claude updates. Takes effect after a restart.')
    expect(sentinelTransparencyText(codexOnly)).toBe('Watches Codex updates for changes that could break your setup and proposes fixes. Off by default because it spends Codex usage when Codex updates. Takes effect after a restart.')
    expect(sentinelTransparencyText(both)).toBe('Watches Claude Code and Codex updates for changes that could break your setup and proposes fixes. Each is checked on its own account: Claude tokens when Claude Code updates, Codex usage when Codex updates. Off by default. Takes effect after a restart.')
    expect(sentinelTransparencyText(codexOnly)).not.toMatch(/Claude/)
  })
})
