// The one rule for a move of the keyboard's focus that nobody pressed for (a
// sign-in that ended, a Cancel answered late, a setup gone elsewhere): it may
// move only from inside the right bar, or from nothing. A press moves it where
// it leads, as before.

/** The keyboard's focus is inside the right bar. */
export const focusInBar = (): boolean => !!document.activeElement?.closest('[data-testid="accounts-bar"]')

/** A move nobody pressed for may be made. */
export function mayMoveFocus(): boolean {
  const at = document.activeElement
  return !at || at === document.body || focusInBar()
}
