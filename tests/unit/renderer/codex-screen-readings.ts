// What the screen tests ask of a recorded screen, in the words their cases use, built on the readers the app has
// (src/shared/codex-screen.ts).
import { readCodexScreen, codexFooterReading, type CodexFooterModels, type ScreenLine } from '../../../src/shared/codex-screen'

/** Whether Codex's composer is the one taking keys. */
export function codexComposerState(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): 'ready' | 'busy' | 'not-ready' {
  const { screen } = readCodexScreen(lines, models)
  return screen === 'ready' || screen === 'busy' ? screen : 'not-ready'
}

/** Whether Codex's footer shows its Plan mode; null when no footer shows. */
export function codexPlanModeOnScreen(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): boolean | null {
  return codexFooterReading(lines, models)?.planMode ?? null
}
