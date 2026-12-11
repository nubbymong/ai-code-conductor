// Opening the Feature Guide on one of its cards from anywhere in the app
// (2.1.3-beta.34, lane ND): the Machines page's Other machines menu has How it
// works, which opens the guide on its Machines card (plan section 3.4: how
// remote tabs work is said there, not on the page). A window event, as the
// app's other "open that page" links are (app:openAccounts,
// app:openSettings); App.tsx hears it, opens the guide's page tab, and hands
// the card to FeatureGuidePage, which shows its section and brings it into
// view.

/** The event App.tsx hears. Its detail: `{ card: <training step id> }`. */
export const OPEN_GUIDE_EVENT = 'app:openGuide'

/** A card the guide is asked to show. Each ask is a new object, and the
 *  guide answers the ask (the object), not the id: asking again for the same
 *  card shows it again. */
export interface GuideCardRequest {
  id: string
}

/** Opens the Feature Guide on the card `card` (a training step's id). */
export function openGuideCard(card: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT, { detail: { card } }))
}

/** The card an OPEN_GUIDE_EVENT asks for, or null for a malformed one. */
export function guideCardOf(e: Event): string | null {
  const card = (e as CustomEvent<{ card?: unknown } | undefined>).detail?.card
  return typeof card === 'string' && card.trim() !== '' ? card : null
}
