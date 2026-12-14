/**
 * Where a command button shows, in the words the user reads (2.1.3-beta.38).
 *
 * A button shows in every config (scope 'global') or in one saved config
 * (scope 'config'). Those stored values, the bar's band keys and the test ids
 * do not change; the words do, and they are written here once: All configs
 * and This config only. The button dialog's Shows in and its refusals,
 * Settings > Custom Commands, the bar's cards and the note dialog read them
 * from here. The command bar's right-click menus still say Global and Session
 * until they take their words from here too.
 */
export const SHOWS_IN_WORDS = Object.freeze({
  /** scope 'global': on every config's bar, and on a tab with no saved config. */
  global: 'All configs',
  /** scope 'config': only on the bar of the tabs started from that config. */
  config: 'This config only',
  /** What only an All configs button can do (Send to all), as a refusal. */
  globalOnly: 'All configs only',
} as const)

/** The word for a stored scope. */
export function showsInWord(scope: 'global' | 'config'): string {
  return scope === 'global' ? SHOWS_IN_WORDS.global : SHOWS_IN_WORDS.config
}
