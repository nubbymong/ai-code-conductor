/**
 * Where a command button shows, in the words the user reads (2.1.3-beta.38).
 *
 * A button shows in every config (scope 'global'), in one saved config
 * (scope 'config'), or in two or more picked from the saved configs (scope
 * 'config' with a list, configIds: Selected configs, 2.1.3-beta.38). Those
 * stored values, the bar's band keys and the test ids do not change; the
 * words do, and they are written here once: All configs, This config only
 * and Selected configs. The button dialog's Shows in and its refusals,
 * Settings > Custom Commands, the bar's scope card (a button moved to the
 * other band), the note dialog and the notes list (its group labels, its
 * empty line and its row delete card) read them from here. So do the
 * command bar's delete card and its section-band card (a section moved to the
 * other band), and its right-click menus once they are on the one menu part.
 */
import { configListOf, type ShowsInFields } from '../../shared/command-shows-in'

export const SHOWS_IN_WORDS = Object.freeze({
  /** scope 'global': on every config's bar, and on a tab with no saved config. */
  global: 'All configs',
  /** scope 'config': only on the bar of the tabs started from that config. */
  config: 'This config only',
  /** scope 'config' with a list (configIds): on the bar of the tabs started
   *  from each config picked. */
  selected: 'Selected configs',
  /** What only an All configs button can do (Send to all), as a refusal. */
  globalOnly: 'All configs only',
} as const)

/** Where a button shows, in those words: All configs, Selected configs for
 *  a list (configListOf), else This config only. */
export function showsInWord(cmd: ShowsInFields): string {
  if (cmd.scope === 'global') return SHOWS_IN_WORDS.global
  return configListOf(cmd) ? SHOWS_IN_WORDS.selected : SHOWS_IN_WORDS.config
}
