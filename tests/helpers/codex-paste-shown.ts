// What the app asks of a long paste Codex folded into one placeholder, for the
// tests that read a screen: the composer holds that placeholder for exactly
// `codePoints` and nothing else, with no question and no turn in the way
// (unless `opts` says one may run). The submit primitive asks the same of
// codexComposerDraft, part by part.
import { codexComposerDraft, type CodexConfirmOptions, type CodexFooterModels, type ScreenLine } from '../../src/shared/codex-screen'

export const pasteShown = (lines: ScreenLine[] | null | undefined, codePoints: number, models?: CodexFooterModels | null, title?: string | null, opts: CodexConfirmOptions = {}): boolean =>
  codexComposerDraft(lines, models, title ?? null, opts) === `[PastedContent${codePoints}chars]`
