// Opening the Feature Guide on one of its features from anywhere in the app
// (2.1.3-beta.34, lane ND): the Machines page's Other machines menu has How it
// works, which opens the guide on Machines (how remote tabs work is shown
// there, not on the page). A window event, as the app's other "open that
// page" links are (app:openAccounts, app:openSettings); App.tsx hears it,
// opens the guide's page tab, and hands the name to FeatureGuidePage, which
// shows that feature.

/** The event App.tsx hears. Its detail: `{ card: <a feature's name> }` (src/shared/guide, GUIDE_NAMES). */
export const OPEN_GUIDE_EVENT = 'app:openGuide'

/** A feature the guide is asked to show. Each ask is a new object, and the
 *  guide answers the ask (the object), not the name: asking again for the same
 *  feature shows it again. */
export interface GuideCardRequest {
  id: string
}

/** Opens the Feature Guide on the feature named `card`. */
export function openGuideCard(card: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT, { detail: { card } }))
}

/** The feature an OPEN_GUIDE_EVENT asks for, or null for a malformed one. */
export function guideCardOf(e: Event): string | null {
  const card = (e as CustomEvent<{ card?: unknown } | undefined>).detail?.card
  return typeof card === 'string' && card.trim() !== '' ? card : null
}
