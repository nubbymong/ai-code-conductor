// @vitest-environment jsdom
/**
 * [host] P4.11 (row 14, Codex-only mode with no Claude noise; PR 3 gate 6's
 * observation): the training cards for the assistants in use, each with its
 * copy for that mode (training-steps.ts).
 *
 * Verifies:
 *   - a card about something only Claude Code has in this release (Dynamic
 *     Workflows, Multiple Accounts (Insights until P4.7 lifted it), and Code review, which
 *     needs both) is not shown while Codex is the only assistant in use; with
 *     Claude Code alone only Code review goes, and the Codex card stays, as
 *     What's New shows its Codex lines (P4.11 review, P411-2); with both on
 *     every card shows, as written;
 *   - with Codex alone, no line a shown card holds names Claude unless it
 *     names Codex too (a line about both assistants), and the cards that hold
 *     Claude-only lines show their copy for that mode;
 *
 * The page that drew them is gone (2.1.3-beta.45, GUIDE45): these hold the
 * cards until the data goes.
 */
import { describe, it, expect } from 'vitest'

;(window as any).electronPlatform = 'win32'

const { trainingSteps, stepsForAssistants } = await import('../../../src/renderer/training-steps')
const { onlyAssistantInUse } = await import('../../../src/renderer/onboarding/provider-choice')
/** The two switches of Settings for the assistants in use. */
const choiceSettings = (choice: 'claude' | 'codex' | 'both') => ({ claudeEnabled: choice !== 'codex', codexEnabled: choice !== 'claude' })
// The saved switches for each choice, as Settings saves them.
const CODEX_ONLY = choiceSettings('codex')
const CLAUDE_ONLY = choiceSettings('claude')
const BOTH = choiceSettings('both')
/** The cards shown for the switches `s`, as the guide reads them. */
const shownFor = (s: typeof BOTH) => stepsForAssistants(trainingSteps, onlyAssistantInUse(s))

const ids = (s: { id: string }[]) => s.map((x) => x.id)

/** Every line of text a card shows. */
function lines(step: (typeof trainingSteps)[number]): string[] {
  return [step.title, step.summary ?? '', ...(step.highlights ?? []), ...(step.bullets ?? []), ...(step.howToTrigger ?? []).map((h) => `${h.label}: ${h.value}`), step.proTip ?? ''].filter(Boolean)
}

describe('stepsForAssistants', () => {
  it('both on: every card, as written', () => {
    expect(shownFor(BOTH)).toEqual(trainingSteps)
  })

  it('Codex alone: the Claude-only cards go, the Codex card stays', () => {
    const shown = ids(shownFor(CODEX_ONLY))
    for (const id of ['dynamic-workflows', 'multi-account', 'code-review']) expect(shown, id).not.toContain(id)
    for (const id of ['codex-provider', 'provider-accounts', 'accounts', 'ask-conductor', 'vision', 'agent-canvas', 'excalidraw', 'snap', 'memory-visualiser', 'settings', 'insights']) expect(shown, id).toContain(id)
  })

  it('Claude Code alone: only Code review goes (it needs both); the Codex card stays, as before', () => {
    const shown = ids(shownFor(CLAUDE_ONLY))
    expect(shown).toContain('codex-provider')
    expect(shown).not.toContain('code-review')
    expect(shown).toEqual(ids(trainingSteps).filter((id) => id !== 'code-review'))
    // Claude Code alone shows each card as written.
    for (const s of shownFor(CLAUDE_ONLY)) expect(s).toBe(trainingSteps.find((t) => t.id === s.id))
  })

  it('Codex alone: no line names Claude unless it names Codex too', () => {
    const noisy = shownFor(CODEX_ONLY).flatMap((s) => lines(s).filter((l) => /Claude/.test(l) && !/Codex/.test(l)).map((l) => `${s.id}: ${l}`))
    expect(noisy).toEqual([])
  })

  it('Codex alone: the cards with Claude-only lines show their copy for that mode', () => {
    const shown = shownFor(CODEX_ONLY)
    const text = (id: string) => lines(shown.find((s) => s.id === id)!).join('\n')
    expect(text('session-options')).not.toMatch(/\/effort/)
    // 2.1.3-beta.38 (lane PICKM38): Model and Effort, in place of the model pill.
    expect(text('session-options')).toMatch(/\*\*Model\*\* and \*\*Effort\*\* on the status line apply a pick at once \(Codex 0\.164\.0 or later\) or open Codex's own picker/)
    // 2.1.3-beta.25 phase 2: Codex sessions can also run on a Linux machine
    // through the session helper, so "this computer only" is gone. 2.1.3-beta.30
    // (plan section 7, L9): on a Windows machine and a Mac too, so the card says
    // "another machine".
    expect(text('session-options')).toMatch(/Codex sessions run on this computer, or on another machine through the session helper/)
    expect(text('session-options')).not.toMatch(/run on this computer only/)
    expect(text('settings')).not.toMatch(/dynamic workflows/i)
    expect(text('tips')).not.toMatch(/over SSH, it asks/)
    expect(text('vision')).not.toMatch(/SSH|reverse tunnel/i)
    // 2.1.3-beta.34 (lane MB): the Memory page is Claude Code's memory, which
    // Codex sessions do not load.
    expect(text('memory-visualiser')).toMatch(/Codex sessions do not load them/)
    // The written card is unchanged for the other modes.
    expect(lines(trainingSteps.find((s) => s.id === 'session-options')!).join('\n')).toMatch(/\/effort/)
  })

  it('the cards whose feature now works for both read for both in every mode (P4.1, P4.2, P4.4)', () => {
    const text = (id: string) => lines(trainingSteps.find((s) => s.id === id)!).join('\n')
    expect(text('vision')).not.toMatch(/every Claude session|exposed to Claude|available to Claude|Ask Claude/)
    expect(text('vision')).toMatch(/Claude and Codex sessions/)
    expect(text('excalidraw')).not.toMatch(/Claude/)
    expect(text('snap')).not.toMatch(/Claude/)
    expect(text('combined-mode')).not.toMatch(/Claude/)
    expect(text('tokenomics')).not.toMatch(/Opus vs Sonnet vs Haiku/)
    // 2.1.3-beta.34 (lane MB): the Memory page v2 is Claude Code's memory only,
    // and its card says so in every mode.
    expect(text('memory-visualiser')).toMatch(/Codex accounts' own memories are not on this page/)
    expect(text('memory-visualiser')).not.toMatch(/KPI strip|reading drawer|frontmatter|each Codex account's own memories/)
  })
})
