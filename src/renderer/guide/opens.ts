// The Feature Guide's button (2.1.3-beta.45, GUIDE45): it goes to the thing
// itself. A page or a Settings tab opens; a part of the left panel or of a
// session is brought into view and gets one ring for three seconds. With no
// session, a session's part is New. Where to go is the walk's own word
// (src/shared/guide/walks); nothing here knows one feature from another.
import { goToSession } from '../lib/goToSession'
import { useSentinelStore } from '../stores/sentinelStore'
import { useSessionStore } from '../stores/sessionStore'
import type { GuideOpens, PartRef } from '../../shared/guide/types'

export const RING_MS = 3000
/** A view just switched to draws its parts a moment later: looked for this often, this many times. */
const LOOK_MS = 50
const LOOKS = 40

let timer: number | undefined
let ring: HTMLElement | undefined

/** Takes the ring away and ends any looking. */
export function stopRing(): void {
  window.clearTimeout(timer)
  timer = undefined
  ring?.remove()
  ring = undefined
}

/** How a walk's part is found in the app's own page, or null where it names no such mark. */
export function selectorOf(part: PartRef): string | null {
  if (part.testid) return `[data-testid="${part.testid}"]`
  if (part.uxid) return `[data-ux-id="${part.uxid}"]`
  if (part.tour) return `[data-tour="${part.tour}"]`
  return null
}

const boxed = (el: Element): boolean => el.getClientRects().length > 0

/** The first of them that is on screen (each open session draws its own): the
 *  element, or, for a wrapper that has no box of its own, what it holds. */
function shown(selector: string): HTMLElement | undefined {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const seen = boxed(el) ? el : ([...el.children].find(boxed) as HTMLElement | undefined)
    if (seen) return seen
  }
  return undefined
}

function draw(el: HTMLElement): void {
  const r = el.getBoundingClientRect()
  ring = document.createElement('div')
  ring.className = 'fg-found'
  ring.setAttribute('data-testid', 'guide-found')
  ring.setAttribute('aria-hidden', 'true')
  Object.assign(ring.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` })
  document.body.appendChild(ring)
  timer = window.setTimeout(stopRing, RING_MS)
}

/** Rings the part once it is on screen. A list's tab is pressed first, so its list is the one shown. */
function ringWhenShown(selector: string | null): void {
  if (!selector) return
  let left = LOOKS
  const look = () => {
    const el = shown(selector)
    if (!el) {
      if (--left > 0) timer = window.setTimeout(look, LOOK_MS)
      return
    }
    if (el.getAttribute('role') === 'tab') el.click()
    draw(el)
  }
  timer = window.setTimeout(look, LOOK_MS)
}

const settings = (tab: string, section?: string): void => {
  window.dispatchEvent(new CustomEvent('app:openSettings', { detail: section ? { tab, section } : { tab } }))
}

/** A page opens as the left rail opens it. */
function page(name: string): void {
  const button = document.querySelector<HTMLElement>(`[data-tour="nav-${name}"]`)
  // The one page a switch can shut: its switch is opened instead.
  if (button?.getAttribute('aria-disabled') === 'true') settings('general', 'logs')
  else button?.click()
}

function sidebar(part: PartRef): void {
  const selector = selectorOf(part)
  if (selector && !shown(selector)) document.querySelector<HTMLElement>('[title="Show sidebar"]')?.click()
  ringWhenShown(selector)
}

function session(part: PartRef | 'terminal'): void {
  const { sessions, activeSessionId } = useSessionStore.getState()
  const front = sessions.find((s) => s.id === activeSessionId)
  // A plain terminal in front has none of an assistant's parts.
  const target = (front && !front.shellOnly ? front : sessions.find((s) => !s.shellOnly)) ?? front ?? sessions[0]
  if (!target) return sidebar({ testid: 'new-button' })
  goToSession(target.id)
  ringWhenShown(part === 'terminal' ? '.xterm' : selectorOf(part))
}

/** Goes where a feature's button says. `ask` is the guide's own field. */
export function openReal(opens: GuideOpens, ask: () => void): void {
  stopRing()
  if ('ask' in opens) ask()
  else if ('page' in opens) page(opens.page)
  else if ('settings' in opens) settings(opens.settings)
  else if ('sidebar' in opens) sidebar(opens.sidebar)
  else if ('session' in opens) session(opens.session)
  else if (opens.popover === 'sentinel') useSentinelStore.getState().setPanelOpen(true)
  else {
    const button = document.querySelector<HTMLElement>('[data-testid="status-bar-services"], [data-testid="status-services"]')
    // Its press shuts it too, so an open one is left alone.
    if (button?.getAttribute('aria-expanded') !== 'true') button?.click()
  }
}
