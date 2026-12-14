/**
 * Where a command button shows, in the words the user reads (2.1.3-beta.38).
 *
 * A button shows in every config (scope 'global') or in one saved config
 * (scope 'config'). Those stored values, the bar's band keys and the test ids
 * do not change; the words do, and they are written here once: All configs
 * and This config only. The button dialog's Shows in and its refusals,
 * Settings > Custom Commands, the bar's scope card (a button moved to the
 * other band), the note dialog and the notes list (its group labels, its
 * empty line and its row delete card) read them from here. Of the command
 * bar, only that scope card does: its right-click menus, its delete card and
 * its section-band card still say Global and Session, and wait for MENU38's
 * command bar PR to take their words from here.
 */
export const SHOWS_IN_WORDS = Object.freeze({
  /** scope 'global': on every config's bar, and on a tab with no saved config. */
  global: 'All configs',
  /** scope 'config': only on the bar of the tabs started from that config. */
  config: 'This config only',
  /** What only an All configs button can do (Send to all), as a refusal. */
  globalOnly: 'All configs only',
} as const)
