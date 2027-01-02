/**
 * [host] Each walk ends by opening the Feature Guide at its own entry and
 * pressing its button (scripts/guide-walks/lib/button.cjs, called by
 * record.cjs): what the walk file says the button opens must be on the screen.
 * The page here is a few functions that answer as told; no browser and no app.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'fs'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { GUIDE_NAMES, GUIDE_WALKS, type GuideOpens, type Walk } from '../../../src/shared/guide'
import { GUIDE_SETTINGS_TABS } from '../../../src/shared/guide/types'

const ROOT = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(ROOT, 'scripts', 'guide-walks', 'record.cjs'))
type Part = { testid?: string; uxid?: string; tour?: string }
const button = req('./lib/button.cjs') as {
  entryOf: (id: string, walk: { entry?: string }, guide?: { names: string[] }) => string | null
  settingsLabels: () => Record<string, string>
  selectorOf: (part: Part | 'terminal') => string | null
  ringAt: (selector: string) => string
  headSays: (label: string) => boolean
  buttonFault: (page: unknown, of: { entry: string; walk: { button: { label: string; opens: GuideOpens } } }, how?: { timeout?: number }) => Promise<string | null>
}

afterEach(() => vi.unstubAllGlobals())

const HELP = '[data-tour="help-button"]'
const DIALOG = '[role="dialog"][aria-modal="true"], [role="alertdialog"]'
const TAB = (p: string) => `.tab[data-page="${p}"][data-open="true"]`

const ROW = '[data-testid="guide-name-canvas"]'
/** The topic that holds the canvas entry: its row is in the page once that topic is unfolded. */
const TOPIC = '[data-testid="guide-topic-reviewing-work"]'

/** A page where `visible` holds the selectors on the screen; `says` answers what is asked in the page. */
function fakePage({ visible = [] as string[], says = (_name: string, _arg: unknown): unknown => false, dialogStaysUntil = '', covered = false, swallows = false } = {}) {
  let under = covered
  let takes = swallows
  const on = new Set([HELP, ...(swallows ? [] : ['[data-testid="guide-view"]']), ...visible])
  if (dialogStaysUntil) on.add(DIALOG)
  const done: string[] = []
  const at = (css: string): Record<string, unknown> => ({
    filter: () => at(css),
    first: () => at(css),
    last: () => at(css),
    count: async () => (on.has(css) || (dialogStaysUntil && css.startsWith(`${DIALOG} `) && on.has(DIALOG)) ? 1 : 0),
    waitFor: async () => { if (!on.has(css)) throw new Error('it did not come') },
    click: async (how?: { force?: boolean }) => {
      // Under a backdrop a person's click reaches the backdrop, which goes.
      if (under && !how?.force) throw new Error('something else takes the pointer')
      if (under) { under = false; done.push(`backdrop at ${css}`); return }
      // A menu whose outside press closes it and reaches nothing under it.
      if (takes) { takes = false; done.push(`taken at ${css}`); return }
      if (css === ROW && !on.has(ROW)) throw new Error('it is not in the page')
      if (css === HELP) on.add('[data-testid="guide-view"]')
      if (css === TOPIC) on.add(ROW)
      done.push(css); if (css.includes(dialogStaysUntil || '\0')) on.delete(DIALOG)
    },
    locator: (inner: string) => at(`${css} ${inner}`),
    getByRole: (_role: string, how: { name: string }) => at(`${css} button ${how.name}`),
  })
  const page = {
    locator: at,
    keyboard: { press: async (key: string) => { done.push(`key ${key}`) } },
    evaluate: async (fn: { name: string }, arg: unknown) => says(fn.name, arg),
  }
  return { page, done }
}

const walkWith = (opens: GuideOpens) => ({ button: { label: 'Open it', opens } })
const fault = (page: unknown, opens: GuideOpens) => button.buttonFault(page, { entry: 'canvas', walk: walkWith(opens) }, { timeout: 1 })

describe('which entry a walk presses', () => {
  it('is its own, for each of the guide’s features', () => {
    for (const name of GUIDE_NAMES) expect(button.entryOf(name, GUIDE_WALKS[name]), name).toBe(name)
  })

  it('is none for a name the guide has not, and a walk of the tools may say its own', () => {
    expect(button.entryOf('close-and-start', {})).toBeNull()
    expect(button.entryOf('gone-button', { entry: 'session-marks' })).toBe('session-marks')
    expect(button.entryOf('canvas', {}, { names: ['ask'] })).toBeNull()
  })
})

describe('what every walk’s button names can be looked for', () => {
  it('a part that is rung has a mark the guide rings by, a Settings tab has a name on its head', () => {
    const labels = button.settingsLabels()
    for (const tab of GUIDE_SETTINGS_TABS) expect(labels[tab], tab).toBeTruthy()
    for (const name of GUIDE_NAMES) {
      const opens = GUIDE_WALKS[name].button.opens
      const part = 'sidebar' in opens ? opens.sidebar : 'session' in opens ? opens.session : null
      if (part) expect(button.selectorOf(part as Part | 'terminal'), name).toBeTruthy()
      if ('settings' in opens) expect(labels[opens.settings], name).toBeTruthy()
    }
  })
})

describe('the press', () => {
  it('goes through the guide as a person does: its button, the entry’s topic, the entry, the entry’s own button', async () => {
    const { page, done } = fakePage({ visible: [TAB('memory')] })
    expect(await fault(page, { page: 'memory' })).toBeNull()
    expect(done).toEqual(['key Escape', HELP, TOPIC, ROW, '[data-testid="guide-open-real"]'])
  })

  it('leaves the topic alone where the entry is already in the list: a press would fold it', async () => {
    const { page, done } = fakePage({ visible: [TAB('memory'), ROW] })
    expect(await fault(page, { page: 'memory' })).toBeNull()
    expect(done).toEqual(['key Escape', HELP, ROW, '[data-testid="guide-open-real"]'])
  })

  it.each<[string, GuideOpens, string[], (name: string, arg: unknown) => unknown, RegExp]>([
    ['a page', { page: 'memory' }, [TAB('logs')], () => false, /the memory page is not there/],
    ['a Settings tab', { settings: 'github' }, [TAB('settings')], () => false, /the Settings tab GitHub is not there/],
    ['the Settings page', { settings: 'github' }, [], () => true, /the Settings page is not there/],
    ['the Sentinel panel', { popover: 'sentinel' }, [], () => false, /the Sentinel panel is not there/],
    ['the services list', { popover: 'services' }, [], () => false, /the services list is not there/],
    ['the field', { ask: true }, [], () => false, /field is not there/],
    ['the ring', { sidebar: { testid: 'panel-tab-saved' } }, [], () => 'on', /the ring round .* is not there/],
    ['the part the ring is for', { sidebar: { testid: 'no-such-tab' } }, ['[data-testid="guide-found"]'], () => 'none', /\[data-testid="no-such-tab"\] is not there/],
    ['the ring on the part', { session: 'terminal' }, ['[data-testid="guide-found"]'], () => 'elsewhere', /something else than \.xterm/],
  ])('fails where %s is missing, naming the button', async (_what, opens, visible, says, why) => {
    const got = await fault(fakePage({ visible, says }).page, opens)
    expect(got).toMatch(/^its button "Open it": /)
    expect(got).toMatch(why)
  })

  it.each<[string, GuideOpens, string[], (name: string, arg: unknown) => unknown]>([
    ['a Settings tab', { settings: 'github' }, [TAB('settings')], (name, arg) => name === 'headSays' && arg === 'GitHub'],
    ['the Sentinel panel', { popover: 'sentinel' }, ['[data-testid="sentinel-panel"]'], () => false],
    ['the services list', { popover: 'services' }, ['[data-testid="status-bar-services"][aria-expanded="true"], [data-testid="status-services"][aria-expanded="true"]'], () => false],
    ['the field', { ask: true }, [], () => true],
    ['a part of a session', { session: { tour: 'thing' } }, ['[data-testid="guide-found"]'], (name, arg) => (name === 'ringAt' && arg === '[data-tour="thing"]' ? 'on' : 'none')],
  ])('passes where %s is there', async (_what, opens, visible, says) => {
    expect(await fault(fakePage({ visible, says }).page, opens)).toBeNull()
  })

  it('a backdrop the walk left over the app is pressed away, as a person would', async () => {
    const { page, done } = fakePage({ visible: [TAB('memory')], covered: true })
    expect(await fault(page, { page: 'memory' })).toBeNull()
    expect(done).toEqual(['key Escape', 'key Escape', `backdrop at ${HELP}`, HELP, TOPIC, ROW, '[data-testid="guide-open-real"]'])
  })

  it('presses the help button again where the first press only closed a menu', async () => {
    const { page, done } = fakePage({ visible: [TAB('memory')], swallows: true })
    expect(await fault(page, { page: 'memory' })).toBeNull()
    expect(done).toEqual(['key Escape', `taken at ${HELP}`, HELP, TOPIC, ROW, '[data-testid="guide-open-real"]'])
  })

  it('says which press could not be made', async () => {
    const { page } = fakePage()
    const inner = page.locator
    page.locator = (css: string) => (css.includes('guide-open-real') ? { ...inner(css), click: async () => { throw new Error('Timeout 1ms exceeded.\ncall log') } } : inner(css))
    expect(await fault(page, { page: 'memory' })).toBe('its button "Open it": the button under the entry could not be pressed: Timeout 1ms exceeded.')
  })

  it('closes a dialog the walk left open first: Escape, then the dialog’s own close', async () => {
    const { page, done } = fakePage({ visible: [TAB('memory')], dialogStaysUntil: 'config-editor-cancel' })
    expect(await fault(page, { page: 'memory' })).toBeNull()
    expect(done[0]).toBe('key Escape')
    expect(done[1]).toBe(`${DIALOG} [data-testid="config-editor-cancel"], [aria-label="Close"]`)
    expect(done[2]).toBe(HELP)
  })
})

describe('what is asked in the page', () => {
  const el = (x: number, y: number, w: number, h: number, children: unknown[] = []) => ({
    children,
    getClientRects: () => (w ? [1] : []),
    getBoundingClientRect: () => ({ left: x, top: y, width: w, height: h }),
  })
  const doc = (parts: unknown[], ring: unknown) => vi.stubGlobal('document', { querySelectorAll: () => parts, querySelector: () => ring })

  it('the ring stands on a shown part, four pixels round it; a wrapper with no box is rung by what it holds', () => {
    doc([el(10, 20, 30, 40)], el(6, 16, 38, 48))
    expect(button.ringAt('.a')).toBe('on')
    doc([el(0, 0, 0, 0, [el(10, 20, 30, 40)])], el(6, 16, 38, 48))
    expect(button.ringAt('.a')).toBe('on')
    doc([el(10, 20, 30, 40)], el(100, 16, 38, 48))
    expect(button.ringAt('.a')).toBe('elsewhere')
    doc([el(10, 20, 30, 40)], null)
    expect(button.ringAt('.a')).toBe('elsewhere')
    doc([el(0, 0, 0, 0)], el(6, 16, 38, 48))
    expect(button.ringAt('.a')).toBe('none')
  })

  it('a Settings head says a tab where it shows beside the page’s name', () => {
    const span = (text: string, others: string[]) => {
      const parent = { children: [] as unknown[] }
      const own = { textContent: text, parentElement: parent, getClientRects: () => [1] }
      parent.children = [own, ...others.map((t) => ({ textContent: t }))]
      return own
    }
    vi.stubGlobal('document', { querySelectorAll: () => [span('Settings', ['·', 'GitHub'])] })
    expect(button.headSays('GitHub')).toBe(true)
    expect(button.headSays('Accounts')).toBe(false)
  })
})

describe('the red case', () => {
  const file = join(ROOT, 'scripts', 'guide-walks', 'red', 'gone-button.json')
  it('is a walk of the tools whose button names a place that is nowhere in the app', () => {
    expect(existsSync(file)).toBe(true)
    const walk = JSON.parse(readFileSync(file, 'utf8')) as Walk & { entry: string }
    expect(button.entryOf('gone-button', walk)).toBe('session-marks')
    const part = (walk.button.opens as { sidebar: Part }).sidebar
    expect(part.testid).toBeTruthy()
    const sources = readdirSync(join(ROOT, 'src', 'renderer', 'components'), { recursive: true }) as string[]
    for (const source of sources.filter((s) => s.endsWith('.tsx'))) {
      expect(readFileSync(join(ROOT, 'src', 'renderer', 'components', source), 'utf8'), source).not.toContain(part.testid)
    }
  })
})
