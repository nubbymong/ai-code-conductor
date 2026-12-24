/**
 * 2.1.3-beta.42 (#840): what a start closes when a first-run surface stands over the shell, each by its own button.
 *
 * Until this version every start pressed Escape three times once the shell had drawn, whether anything stood or not. On Windows runners the
 * first press at times got no answer (the key never reached the page) and the start failed there. A start needs no key, so it presses none:
 * it asks the page which of these stands and presses that one's own button, as a click in the page, which sends no input event. These are the
 * surfaces an Escape press closed. The others a start can meet (the Resume sessions window, the onboarding pages, the "Do you use Codex?" page) do not
 * close on Escape and are left standing, as before.
 *
 * Only what stands when the shell has drawn is closed. A surface that comes up later is not (the GitHub sidebar notice is armed a moment
 * after the other gates clear): a spec whose seed leaves one has to close it by its own button.
 */
import type { Page } from '@playwright/test'
import { bounded, READING_LIMIT_MS } from './launch-stall'

export interface BootSurface {
  /** For the log. */
  name: string
  /** The element that says the surface stands. */
  stands: string
  /** Its button, by the aria-label it has or the words it reads; with neither, `stands` is the button. */
  label?: string
  text?: string
}

export const BOOT_SURFACES: readonly BootSurface[] = [
  { name: 'the conversation indexing notice', stands: '[aria-labelledby="logging-consent-heading"]', text: 'Keep indexing' },
  { name: 'the GitHub sidebar notice', stands: '[aria-labelledby="github-onboarding-title"]', text: 'Later' },
  { name: 'the welcome walkthrough', stands: '[role="dialog"][aria-label="Welcome walkthrough"]', label: 'Close walkthrough' },
  { name: 'the app tour', stands: '[role="dialog"][aria-label="App tour"]', text: 'Skip tour' },
  { name: 'the Codex introduction', stands: '[data-testid="hc-skip"]' },
  { name: 'the Codex replacement page', stands: '[data-testid="codex-replace-not-now"]' },
  { name: 'the new account prompt', stands: '[aria-labelledby="new-account-heading"]', text: 'Not now' },
]

/** Runs IN THE PAGE (serialised there, so it uses nothing outside itself): presses the button of the first surface that stands and answers
 *  the surface's name; null when none stands, or none that stands has its button. */
export function closeStandingSurface(surfaces: readonly BootSurface[]): string | null {
  for (const s of surfaces) {
    const root = document.querySelector<HTMLElement>(s.stands)
    if (!root) continue
    const button = s.label === undefined && s.text === undefined
      ? root
      : Array.from(root.querySelectorAll('button')).find((b) => (s.label !== undefined ? b.getAttribute('aria-label') === s.label : b.textContent?.trim() === s.text))
    if (!button) continue
    button.click()
    return s.name
  }
  return null
}

/** How many presses a start makes at the most (a surface still closing is met again), and how long it gives the page after each. */
const ROUNDS = 10
const SETTLE_MS = 150

/** Closes what stands over the shell, one surface at a time, and answers what it pressed. With nothing standing it reads once and goes on: a
 *  surface that comes up after that read is not met. */
export async function closeBootSurfaces(page: Pick<Page, 'evaluate' | 'waitForTimeout'>): Promise<string[]> {
  const closed: string[] = []
  for (let i = 0; i < ROUNDS; i++) {
    // Bounded as every read of a start is: a page that does not answer this one is left to the spec's own waits to say.
    const read = await bounded(() => page.evaluate(closeStandingSurface, BOOT_SURFACES), READING_LIMIT_MS)
    if (read.outcome !== 'answered') console.warn(`[e2e] the first-run surfaces were not read: ${read.outcome}`)
    if (read.outcome !== 'answered' || !read.value) break
    closed.push(read.value)
    await page.waitForTimeout(SETTLE_MS)
  }
  return closed
}
