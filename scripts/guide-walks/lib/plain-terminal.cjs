// The sample's plain terminal asks nothing. The app takes its prompt for a
// question all the same (public issue #893) and marks its tab and card "needs
// you" while it stands behind, so no picture may be taken with that mark: it
// would teach that something was asked. The recorder does what a person would,
// once each time the app has its sessions again: it goes to that tab, waits for
// the prompt to be drawn and comes back, and the app then takes the prompt as
// seen. A picture that still carries the mark ends the run.
'use strict'

const { SESSIONS } = require('../../readme-shots/stage/content')

/** The sample's plain terminals. */
const PLAIN = SESSIONS.filter((s) => s.shellOnly)

/** (In the page.) The tabs and cards as they stand: the tab in front, their
 *  order, who says needs you where a picture can show it (not behind a panel
 *  that holds the window), and whether the cover of sessions coming back hides
 *  them all. */
function standing() {
  const tabs = [...document.querySelectorAll('.session-tab-shell[data-tab-key]')]
  const cards = [...document.querySelectorAll('[data-testid="session-card"][data-session-id]')]
  const tab = (el) => el.getAttribute('data-tab-key')
  const card = (el) => el.getAttribute('data-session-id')
  const waiting = (el) => el.getAttribute('data-state') === 'waiting' && !el.closest('[inert]')
  const front = tabs.find((el) => el.querySelector('[data-testid="session-tab"][aria-current="true"]'))
  const cover = document.querySelector('[data-testid="restoring-overlay"]')
  return {
    front: front ? tab(front) : null,
    tabs: tabs.map(tab),
    cards: cards.map(card),
    asking: [...new Set([...tabs.filter(waiting).map(tab), ...cards.filter(waiting).map(card)])],
    covered: !!cover && cover.checkVisibility({ opacityProperty: true }),
  }
}

/** (In the page.) A pointer reaches the session's tab: nothing lies over it,
 *  and the window is not held behind a panel. */
function reachable(id) {
  const tab = document.querySelector(`.session-tab-shell[data-tab-key="${id}"] [data-testid="session-tab"]`)
  if (!tab || tab.closest('[inert]')) return false
  const r = tab.getBoundingClientRect()
  const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
  return !!top && tab.contains(top)
}

/** (In the page.) A terminal on view ends in a shell's prompt. */
function prompted() {
  return [...document.querySelectorAll('.xterm-rows')].some((terminal) => {
    if (!terminal.checkVisibility({ visibilityProperty: true })) return false
    const lines = [...terminal.children].map((row) => row.textContent.trimEnd()).filter(Boolean)
    return lines.length > 0 && /[>$#]$/.test(lines[lines.length - 1])
  })
}

/** What going there and back changed that a later picture would show, or ''. */
function changed(was, now, id) {
  if (String(now.tabs) !== String(was.tabs)) return 'changed the order of the tabs'
  if (String(now.cards) !== String(was.cards)) return 'changed the order of the cards'
  if (was.asking.some((x) => x !== id && !now.asking.includes(x))) return 'took a needs-you mark away'
  return ''
}

async function until(done, within, every, what) {
  const t0 = Date.now()
  while (!(await done())) {
    if (Date.now() - t0 > within) throw new Error(what)
    await new Promise((r) => setTimeout(r, every))
  }
}

const tabOf = (id) => ({ within: `.session-tab-shell[data-tab-key="${id}"]`, testid: 'session-tab' })

/** The plain terminals already seen since each start of the app: a start is a new page. */
const SEEN = new WeakMap()

/** Go to each plain terminal not yet seen since the app started, and come
 *  back. `press(ref)` is the recorder's own click, `rest()` takes the pointer
 *  away. Nothing is done while its tab is not there or cannot be reached (a
 *  cover, a page in front): it is tried again after a later act. */
async function visit(page, { press, rest, within = 30000, every = 100 }) {
  const seen = SEEN.get(page) || new Set()
  SEEN.set(page, seen)
  for (const s of PLAIN) {
    if (seen.has(s.id)) continue
    const was = await page.evaluate(standing)
    if (!was.tabs.includes(s.id) || was.front === null) continue
    if (was.front !== s.id) {
      if (!(await page.evaluate(reachable, s.id))) continue
      await press(tabOf(s.id))
      await until(async () => (await page.evaluate(standing)).front === s.id && page.evaluate(prompted), within, every, `the plain terminal "${s.label}" showed no prompt`)
      await press(tabOf(was.front))
      await until(async () => (await page.evaluate(standing)).front === was.front, within, every, `the tab that was in front did not come back from the plain terminal "${s.label}"`)
      await rest()
      const what = changed(was, await page.evaluate(standing), s.id)
      if (what) throw new Error(`going to the plain terminal "${s.label}" and back ${what}`)
    }
    seen.add(s.id)
  }
}

/** Whether a picture taken now would show a mark the visit has still to clear. */
async function owed(page) {
  const at = await page.evaluate(standing)
  const seen = SEEN.get(page)
  return !at.covered && PLAIN.some((s) => at.asking.includes(s.id) && !seen?.has(s.id))
}

/** The run ends where a picture would show a plain terminal asking. */
async function check(page) {
  const at = await page.evaluate(standing)
  if (at.covered) return
  const asked = PLAIN.find((s) => at.asking.includes(s.id))
  if (asked) throw new Error(`the plain terminal "${asked.label}" says needs you, and nothing was asked`)
}

module.exports = { PLAIN, visit, owed, check }
