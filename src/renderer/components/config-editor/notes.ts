// What a draft says that does not hold Save (2.1.3-beta.39): a setting that
// weakens a safety (a permission preset that turns prompts off; an accepted
// argument that puts Bypass in the Shift+Tab cycle or loads a channel). Each is a
// state like a refusal, in the danger tone, so it is read on its row, on its
// group's line while the group is shut, and on the More line while that is
// shut; its whole warning is the hover. Pure, so the editor and its tests read
// one rule. The words come from the harness's own member (providers/core
// config-form.ts), never from here.
import type { ArgWarning } from '../../providers/core'
import { getRendererProvider, permissionRow } from '../../providers/core'
import { valuesOf, type Draft, type Problem } from './draft'

/** A state's id slug: its word, lower case, with dashes. */
export const slug = (word: string): string => word.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** The notes of a draft, in the order they are said: the mode first, then the arguments' warnings. */
export function notesOf(d: Draft, warnings: readonly ArgWarning[]): Problem[] {
  const out: Problem[] = []
  const values = valuesOf(d)
  if (d.harness !== 'terminal' && values) {
    const list = permissionRow(getRendererProvider(d.harness).configForm)
    const mode = list?.choices.find((c) => c.value === values.permission)
    if (list && mode?.tone === 'danger') out.push({ row: list.row, word: 'Prompts off', title: mode.hint, tone: 'danger' })
  }
  const seen = new Set<string>()
  for (const w of warnings) {
    if (seen.has(w.word)) continue
    seen.add(w.word)
    out.push({ row: 'startup-arguments', word: w.word, title: w.title, tone: 'danger' })
  }
  return out
}
