// What the app asks of a long paste Codex folded into placeholders, for the
// tests that read a screen: the composer holds one placeholder, or several,
// whose counts add up to exactly `codePoints`, and nothing else, with no
// question and no turn in the way (unless `opts` says one may run). Codex on
// Windows reads a paste as key presses and closes it at a pause, so one paste
// can be drawn in parts. The submit primitive asks the same of
// codexComposerDraft, part by part.
import { codexComposerDraft, type CodexConfirmOptions, type CodexFooterModels, type ScreenLine } from '../../src/shared/codex-screen'

const PART_RE = /^\[PastedContent(\d{1,7})chars\]/

/** The counts of the placeholders the composer holds, where it holds nothing else; else null. */
export function pasteParts(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null, title?: string | null, opts: CodexConfirmOptions = {}): number[] | null {
  let rest = codexComposerDraft(lines, models, title ?? null, opts)
  const parts: number[] = []
  while (rest) {
    const found = PART_RE.exec(rest)
    if (!found) return null
    const count = Number(found[1])
    parts.push(count)
    rest = rest.slice(found[0].length)
    // Codex numbers the second and later placeholder of one size "#2", "#3" (0.179.0).
    const nth = parts.filter((p) => p === count).length
    if (nth > 1 && rest.startsWith(`#${nth}`)) rest = rest.slice(`#${nth}`.length)
  }
  return parts.length > 0 ? parts : null
}

export const pasteShown = (lines: ScreenLine[] | null | undefined, codePoints: number, models?: CodexFooterModels | null, title?: string | null, opts: CodexConfirmOptions = {}): boolean =>
  pasteParts(lines, models, title, opts)?.reduce((sum, part) => sum + part, 0) === codePoints
