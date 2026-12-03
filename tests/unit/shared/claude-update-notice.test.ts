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
import { claudeUpdateInstalled } from '../../../src/shared/claude-screen'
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
