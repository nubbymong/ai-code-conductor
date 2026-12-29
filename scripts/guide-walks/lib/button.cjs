// Each walk ends by opening the Feature Guide at its own entry and pressing its
// button, and what the walk file says the button opens must be on the screen
// (record.cjs calls buttonFault once a walk is recorded). The places a button
// can name, and the marks a part is rung by, are those of
// src/renderer/guide/opens.ts.
'use strict'

const fs = require('fs')
const path = require('path')
const { REPO, guideNames, topicOf } = require('./recorded.cjs')

const WAIT_MS = 15000
/** How long the help button is given before what lies over it is pressed away. */
const COVERED_MS = 3000
const DIALOG = '[role="dialog"][aria-modal="true"], [role="alertdialog"]'
const SERVICES = '[data-testid="status-bar-services"][aria-expanded="true"], [data-testid="status-services"][aria-expanded="true"]'
const SETTINGS_FILE = 'src/renderer/components/SettingsPage.tsx'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The guide entry whose button a walk ends by pressing, or null for a walk of
 *  these tools' own: the walk's own name, or the one it says as `entry`. */
function entryOf(id, walk, guide = guideNames()) {
  const entry = walk.entry ?? id
  return guide.names.includes(entry) ? entry : null
}

/** What the Settings page's head calls each tab, read from its own list of tabs. */
function settingsLabels(source = fs.readFileSync(path.join(REPO, SETTINGS_FILE), 'utf8')) {
  return Object.fromEntries([...source.matchAll(/\{ id: '([a-z]+)', label: '([^']+)' \}/g)].map((m) => [m[1], m[2]]))
}

/** How a part a button rings is found, or null where it has no such mark. */
function selectorOf(part) {
  if (part === 'terminal') return '.xterm'
  if (part.testid) return `[data-testid="${part.testid}"]`
  if (part.uxid) return `[data-ux-id="${part.uxid}"]`
  if (part.tour) return `[data-tour="${part.tour}"]`
  return null
}

/** (In the page.) Whether the guide's ring stands on an element of `selector`:
 *  'on', 'elsewhere', or 'none' where no such element is shown. A wrapper with no
 *  box of its own is rung by what it holds. */
function ringAt(selector) {
  const boxed = (el) => el.getClientRects().length > 0
  const shown = [...document.querySelectorAll(selector)].map((el) => (boxed(el) ? el : [...el.children].find(boxed))).filter(Boolean)
  if (!shown.length) return 'none'
  const ring = document.querySelector('[data-testid="guide-found"]')
  if (!ring) return 'elsewhere'
  const r = ring.getBoundingClientRect()
  const near = (a, b) => Math.abs(a - b) <= 2
  return shown.some((el) => {
    const b = el.getBoundingClientRect()
    return near(b.left - 4, r.left) && near(b.top - 4, r.top) && near(b.width + 8, r.width) && near(b.height + 8, r.height)
  }) ? 'on' : 'elsewhere'
}

/** (In the page.) Whether a Settings head shows this tab's name. */
function headSays(label) {
  return [...document.querySelectorAll('span')].some((s) => s.textContent === 'Settings' && s.getClientRects().length > 0
    && [...s.parentElement.children].some((c) => c !== s && c.textContent === label))
}

async function seen(page, css, what, timeout) {
  try {
    await page.locator(css).filter({ visible: true }).first().waitFor({ state: 'visible', timeout })
  } catch {
    throw new Error(`${what} is not there`)
  }
}

async function until(ask, what, timeout) {
  const t0 = Date.now()
  for (;;) {
    if (await ask()) return
    if (Date.now() - t0 >= timeout) throw new Error(`${what} is not there`)
    await sleep(100)
  }
}

/** What `opens` names is on the screen, or an Error that says what is not. */
async function shows(page, opens, { labels = settingsLabels(), timeout = WAIT_MS } = {}) {
  if (opens.page) return seen(page, `.tab[data-page="${opens.page}"][data-open="true"]`, `the ${opens.page} page`, timeout)
  if (opens.settings) {
    await seen(page, '.tab[data-page="settings"][data-open="true"]', 'the Settings page', timeout)
    const label = labels[opens.settings]
    if (!label) throw new Error(`the Settings tab ${opens.settings} is not there: the page lists none of that name`)
    return until(() => page.evaluate(headSays, label), `the Settings tab ${label}`, timeout)
  }
  if (opens.popover === 'sentinel') return seen(page, '[data-testid="sentinel-panel"]', 'the Sentinel panel', timeout)
  if (opens.popover === 'services') return seen(page, SERVICES, 'the services list', timeout)
  if (opens.ask) return until(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'ask-input'), 'the cursor in the guide’s field', timeout)
  const part = opens.sidebar ?? opens.session
  const selector = part && selectorOf(part)
  if (!selector) throw new Error('the button names no part that can be rung')
  // The ring lasts three seconds, and the part may be drawn a moment after its view.
  await seen(page, '[data-testid="guide-found"]', `the ring round ${selector}`, timeout)
  const at = await page.evaluate(ringAt, selector)
  if (at === 'none') throw new Error(`${selector} is not there`)
  if (at !== 'on') throw new Error(`the ring is not there: it stands on something else than ${selector}`)
}

/** Closes what the walk left open over the app, as a person would: Escape (a menu, a popover, a list), then a
 *  dialog's own close or Cancel. */
async function closeOpen(page) {
  const open = () => page.locator(DIALOG).filter({ visible: true })
  await page.keyboard.press('Escape')
  await sleep(300)
  for (let i = 0; i < 4 && (await open().count()); i++) {
    if (i > 0) {
      await page.keyboard.press('Escape')
      await sleep(300)
      if (!(await open().count())) break
    }
    const way = open().last().locator('[data-testid="config-editor-cancel"], [aria-label="Close"]').filter({ visible: true })
    if (await way.count()) await way.first().click()
    else await open().last().getByRole('button', { name: 'Cancel', exact: true }).click({ timeout: 2000 }).catch(() => {})
    await sleep(300)
  }
}

/** One press, or an Error that says which could not be made. */
async function press(locator, what, timeout) {
  try {
    await locator.click({ timeout })
  } catch (e) {
    throw new Error(`${what} could not be pressed: ${String(e.message).split('\n')[0]}`)
  }
}

async function openGuide(page, timeout) {
  const help = page.locator('[data-tour="help-button"]').filter({ visible: true })
  if (!(await help.count())) await press(page.locator('[title="Show sidebar"]'), 'Show sidebar', timeout)
  try {
    await help.first().click({ timeout: Math.min(COVERED_MS, timeout) })
  } catch {
    // A drawer or a menu the walk left open lies over the app. A person's press
    // lands on it and closes it; the next one reaches the button.
    await page.keyboard.press('Escape')
    await help.first().click({ force: true, timeout: Math.min(COVERED_MS, timeout) }).catch(() => {})
    await sleep(300)
    await press(help.first(), 'the help button', timeout)
  }
  const view = '[data-testid="guide-view"]'
  try {
    await seen(page, view, 'the Feature Guide', Math.min(COVERED_MS, timeout))
  } catch {
    // A menu's outside press closes it and reaches nothing under it.
    await press(help.first(), 'the help button', timeout)
    await seen(page, view, 'the Feature Guide', timeout)
  }
}

/** The guide's list unfolds one topic at a time: where the feature's row is not in the page, its topic is pressed open
 *  first. A row that is there is left, as a press on its open topic would fold it. */
async function unfold(page, name, pressTopic) {
  if (await page.locator(`[data-testid="guide-name-${name}"]`).count()) return
  const topic = topicOf(name)
  if (topic) await pressTopic(page.locator(`[data-testid="guide-topic-${topic}"]`))
}

/** Null, or the one line that says what is wrong with the entry's button. */
async function buttonFault(page, { entry, walk }, how = {}) {
  const timeout = how.timeout ?? WAIT_MS
  try {
    await closeOpen(page)
    await openGuide(page, timeout)
    await unfold(page, entry, (topic) => press(topic, 'the topic of the entry in the list', timeout))
    await press(page.locator(`[data-testid="guide-name-${entry}"]`), 'the entry in the list', timeout)
    await press(page.locator('[data-testid="guide-open-real"]'), 'the button under the entry', timeout)
    await shows(page, walk.button.opens, how)
    return null
  } catch (e) {
    return `its button "${walk.button.label}": ${String(e.message).split('\n')[0]}`
  }
}

module.exports = { entryOf, settingsLabels, selectorOf, ringAt, headSays, shows, closeOpen, unfold, buttonFault }
