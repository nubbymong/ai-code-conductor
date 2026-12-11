/**
 * planning #498: Claude Code's notice that it installed an update of itself,
 * which applies once it is started again ("Update installed", a middle dot,
 * "/restart to apply"), read from the tab's live screen by the one screen
 * reader's rule (src/shared/claude-screen.ts claudeUpdateInstalled). The
 * status strip offers Restart Claude Code on its machine in one click while
 * it shows (renderer/lib/remoteProgramRestart.ts).
 *
 * Read only in the footer under the prompt box, wrapped or not: the same
 * words in the conversation above the prompt (a message quoting them) never
 * read as the notice, nor does "Update available", nor a screen with no
 * prompt box drawn. Codex has no such notice, so its rule never reads one.
 *
 * Mutants this must catch: the notice read anywhere on the screen (not only
 * in the footer); a rule that takes "update" alone (an available update, not
 * an installed one); a footer read row by row (a wrapped notice missed); a
 * Codex tab read by Claude Code's rule.
 */
import { describe, it, expect } from 'vitest'
import { claudeBackgroundTasks, claudeUpdateInstalled } from '../../../src/shared/claude-screen'
import { updateInstalledOnScreen } from '../../../src/renderer/lib/remoteProgramRestart'
import { composeRendererProviders } from '../../../src/renderer/providers'
import * as S from './claude-screens'

// Each harness's rule is its renderer descriptor's own, as the app composes them at load.
composeRendererProviders()

const DOT = String.fromCharCode(0xb7)
const POINTER = String.fromCharCode(0x276f)
const RULE = S.plain(String.fromCharCode(0x2500).repeat(100))
const NOTICE = `Update installed ${DOT} /restart to apply`

/** The ready prompt with `footer` drawn under its box. */
const readyWith = (...footer: string[]) => [
  S.plain(`${POINTER} add a hello script`),
  S.plain(''),
  RULE, S.plain(POINTER), RULE,
  ...footer.map(S.plain),
  S.plain(''),
]

describe("Claude Code's update-installed notice (planning #498)", () => {
  it('reads the notice in the footer, beside the shortcuts hint or on a row of its own', () => {
    expect(claudeUpdateInstalled(readyWith(`  ? for shortcuts${' '.repeat(40)}${NOTICE}`))).toBe(true)
    expect(claudeUpdateInstalled(readyWith('  Opus 4.8 | demo@main | 5h 12%', `${' '.repeat(50)}${NOTICE}`))).toBe(true)
    // Its other wording, in any case.
    expect(claudeUpdateInstalled(readyWith(`  ? for shortcuts    update installed ${DOT} Restart to apply`))).toBe(true)
  })

  it('reads a notice a narrow pane wrapped onto two footer rows', () => {
    expect(claudeUpdateInstalled(readyWith(`  ? for shortcuts   Update installed ${DOT}`, '  /restart to apply'))).toBe(true)
  })

  it('never reads the same words in the conversation above the prompt', () => {
    const quoted = [S.plain(`${POINTER} why does it say "${NOTICE}"?`), S.plain(`  ${NOTICE}`), ...S.READY]
    expect(claudeUpdateInstalled(quoted)).toBe(false)
  })

  it('never reads an update that is only available, nor a footer with no notice', () => {
    expect(claudeUpdateInstalled(readyWith('  ? for shortcuts   Update available! Run: claude update'))).toBe(false)
    expect(claudeUpdateInstalled(readyWith('  ? for shortcuts   Auto-update failed ' + DOT + ' Try claude doctor'))).toBe(false)
    expect(claudeUpdateInstalled(S.READY)).toBe(false)
  })

  it('reads nothing where no prompt box is drawn, and nothing from no screen', () => {
    expect(claudeUpdateInstalled([...S.SHELL, S.plain(`  ${NOTICE}`)])).toBe(false)
    expect(claudeUpdateInstalled([])).toBe(false)
    expect(claudeUpdateInstalled(null)).toBe(false)
  })

  it("by harness: Claude Code's rule for a Claude Code tab; none for Codex, whose notice asks for an install first", () => {
    const shown = readyWith(`  ? for shortcuts   ${NOTICE}`)
    expect(updateInstalledOnScreen('claude', shown)).toBe(true)
    expect(updateInstalledOnScreen(undefined, shown)).toBe(true)
    expect(updateInstalledOnScreen('codex', shown)).toBe(false)
  })
})

/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D7): the status
 * line's one Restart reads the notice on every kind of tab, in its other
 * wording too ("Restart to update"), and its warning counts the background
 * tasks a restart ends, read in the footer (or the wait above the prompt).
 */
describe("Claude Code's other update wording, and its background tasks (2.1.3-beta.34)", () => {
  it('reads "Restart to update", on its own or after "Update installed" or "Update available"', () => {
    expect(claudeUpdateInstalled(readyWith(`  ? for shortcuts   Restart to update`))).toBe(true)
    expect(claudeUpdateInstalled(readyWith(`  ? for shortcuts   Update installed ${DOT} Restart to update`))).toBe(true)
    expect(claudeUpdateInstalled(readyWith(`  ? for shortcuts   Update available ${DOT} Restart to update`))).toBe(true)
    // Above the prompt (a quoted message) it is never the notice.
    expect(claudeUpdateInstalled([S.plain('Restart to update'), ...readyWith('  ? for shortcuts')])).toBe(false)
  })

  it('counts background tasks in the footer, and the wait above the prompt; none where none is said', () => {
    expect(claudeBackgroundTasks(readyWith('  ? for shortcuts   2 background tasks'))).toBe(2)
    expect(claudeBackgroundTasks(readyWith('  ? for shortcuts   1 background agent'))).toBe(1)
    expect(claudeBackgroundTasks(readyWith('  ? for shortcuts   3 shells'))).toBe(3)
    const waiting = [S.plain('Waiting for 4 background agents to finish'), RULE, S.plain(POINTER), RULE, S.plain('  ? for shortcuts'), S.plain('')]
    expect(claudeBackgroundTasks(waiting)).toBe(4)
    expect(claudeBackgroundTasks(readyWith('  ? for shortcuts'))).toBe(0)
    // The words in the conversation, far above the prompt, are not counted.
    expect(claudeBackgroundTasks([S.plain('I started 9 background tasks'), S.plain(''), S.plain(''), S.plain(''), S.plain(''), S.plain(''), S.plain(''), ...readyWith('  ? for shortcuts')])).toBe(0)
    // Its wait, quoted in the conversation well above the prompt (more than
    // the three rows just above the box), is not counted either.
    const quoted = [S.plain('Waiting for 9 background agents to finish'), S.plain(''), S.plain(''), S.plain(''), S.plain('')]
    expect(claudeBackgroundTasks([...quoted, RULE, S.plain(POINTER), RULE, S.plain('  ? for shortcuts'), S.plain('')])).toBe(0)
    expect(claudeBackgroundTasks([...quoted.slice(0, 1), S.plain(''), S.plain(''), RULE, S.plain(POINTER), RULE, S.plain('  ? for shortcuts'), S.plain('')])).toBe(9)
    expect(claudeBackgroundTasks(S.READY)).toBe(0)
    expect(claudeBackgroundTasks(null)).toBe(0)
  })
})
