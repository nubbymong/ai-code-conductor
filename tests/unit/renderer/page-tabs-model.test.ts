// The page tab and its pins (2.1.3-beta.40, One page tab, PR 2): the pure model
// (src/renderer/page-tabs.ts). The non-session pages share ONE tab at the right
// end of the strip; opening another page replaces what it shows; a pin keeps a
// page as a tab of its own; nothing closes by itself.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NO_PAGE_TABS, pageTabsReducer, tabs, viewAfterClose, type PageTabs, type PageTabsAction, type PageView } from '../../../src/renderer/page-tabs'

/** Apply actions in order, from nothing open. */
const run = (...actions: PageTabsAction[]): PageTabs => actions.reduce(pageTabsReducer, NO_PAGE_TABS)
const open = (page: PageView): PageTabsAction => ({ type: 'open', page })

describe('open', () => {
  it('with none open, the page is the page tab', () => {
    const s = run(open('insights'))
    expect(s).toEqual({ page: 'insights', pinned: [] })
    expect(tabs(s)).toEqual(['insights'])
  })

  it('another page replaces what the page tab shows: one tab, the last page opened', () => {
    const s = run(open('insights'), open('tokenomics'), open('logs'))
    expect(tabs(s)).toEqual(['logs'])
    expect(s.page).toBe('logs')
  })

  it('the page the tab already shows changes nothing (the same state, so nothing is drawn again)', () => {
    const s = run(open('insights'))
    expect(pageTabsReducer(s, open('insights'))).toBe(s)
  })

  it('a pinned page opens as its own tab; the page tab is left as it was', () => {
    const pinned = run(open('tokenomics'), { type: 'pin', page: 'tokenomics' }, open('logs'))
    expect(pinned).toEqual({ page: 'logs', pinned: ['tokenomics'] })
    expect(pageTabsReducer(pinned, open('tokenomics'))).toBe(pinned)
  })
})

describe('pin', () => {
  it('the page tab becomes a tab of its own, and the page tab is gone until the next page opens', () => {
    const s = run(open('tokenomics'), { type: 'pin', page: 'tokenomics' })
    expect(s).toEqual({ page: null, pinned: ['tokenomics'] })
    expect(tabs(s)).toEqual(['tokenomics'])
  })

  it('pins sit left to right in the order they were pinned, then the page tab', () => {
    const s = run(
      open('tokenomics'), { type: 'pin', page: 'tokenomics' },
      open('memory'), { type: 'pin', page: 'memory' },
      open('logs'),
    )
    expect(tabs(s)).toEqual(['tokenomics', 'memory', 'logs'])
    expect(s.pinned).toEqual(['tokenomics', 'memory'])
  })

  it('a page is never both the page tab and a pin', () => {
    const s = run(open('insights'), { type: 'pin', page: 'insights' })
    expect(s.page).toBeNull()
    expect(tabs(s).filter((p) => p === 'insights')).toHaveLength(1)
  })

  it('a page that is not the page tab is not pinned by a pin of it', () => {
    const s = run(open('insights'))
    expect(pageTabsReducer(s, { type: 'pin', page: 'logs' })).toBe(s)
    const pinned = run(open('insights'), { type: 'pin', page: 'insights' })
    expect(pageTabsReducer(pinned, { type: 'pin', page: 'insights' })).toBe(pinned)
  })
})

describe('unpin', () => {
  const base = run(open('tokenomics'), { type: 'pin', page: 'tokenomics' }, open('logs'))

  it('a pinned page on screen moves into the page tab; the page that tab held closes', () => {
    const s = pageTabsReducer(base, { type: 'unpin', page: 'tokenomics', shown: true })
    expect(s).toEqual({ page: 'tokenomics', pinned: [] })
    expect(tabs(s)).toEqual(['tokenomics'])
  })

  it('a pinned page not on screen closes, and the page tab is left as it was', () => {
    const s = pageTabsReducer(base, { type: 'unpin', page: 'tokenomics', shown: false })
    expect(s).toEqual({ page: 'logs', pinned: [] })
  })

  it('a page that is not pinned is not unpinned', () => {
    expect(pageTabsReducer(base, { type: 'unpin', page: 'logs', shown: true })).toBe(base)
    expect(pageTabsReducer(base, { type: 'unpin', page: 'memory', shown: false })).toBe(base)
  })

  it('the other pins keep their order', () => {
    const three = run(
      open('tokenomics'), { type: 'pin', page: 'tokenomics' },
      open('memory'), { type: 'pin', page: 'memory' },
      open('insights'), { type: 'pin', page: 'insights' },
    )
    expect(pageTabsReducer(three, { type: 'unpin', page: 'memory', shown: false }).pinned).toEqual(['tokenomics', 'insights'])
  })
})

describe('close', () => {
  it('the page tab closes: nothing is left of it', () => {
    const s = pageTabsReducer(run(open('logs')), { type: 'close', page: 'logs' })
    expect(s).toEqual({ page: null, pinned: [] })
    expect(tabs(s)).toEqual([])
  })

  it('a pinned tab closes, and the page tab stays', () => {
    const s = pageTabsReducer(run(open('tokenomics'), { type: 'pin', page: 'tokenomics' }, open('logs')), { type: 'close', page: 'tokenomics' })
    expect(s).toEqual({ page: 'logs', pinned: [] })
  })

  it('a page that is not open closes nothing', () => {
    const s = run(open('logs'))
    expect(pageTabsReducer(s, { type: 'close', page: 'memory' })).toBe(s)
  })

  it('the view goes back to the sessions when the page on screen closes, and stays where it is when another does', () => {
    expect(viewAfterClose('logs', 'logs')).toBe('sessions')
    expect(viewAfterClose('tokenomics', 'tokenomics')).toBe('sessions')
    expect(viewAfterClose('logs', 'tokenomics')).toBe('logs')
    expect(viewAfterClose('sessions', 'logs')).toBe('sessions')
  })
})

describe('sessions are not a page', () => {
  it('opening, pinning or closing the sessions view changes nothing', () => {
    const s = run(open('logs'))
    expect(pageTabsReducer(s, { type: 'open', page: 'sessions' as never })).toBe(s)
    expect(pageTabsReducer(s, { type: 'pin', page: 'sessions' as never })).toBe(s)
    expect(pageTabsReducer(NO_PAGE_TABS, { type: 'open', page: 'sessions' as never })).toBe(NO_PAGE_TABS)
  })
})

describe('Machines leaving', () => {
  // App forgets the Machines request when the tab leaves (the effect keyed on
  // whether Machines is among the tabs): each way it can leave is one of these.
  const holdsMachines = (s: PageTabs) => tabs(s).includes('machines')
  it('by replacement, by close, and by an unpin that closes it: no tab holds it any more', () => {
    const shown = run(open('machines'))
    expect(holdsMachines(shown)).toBe(true)
    expect(holdsMachines(pageTabsReducer(shown, open('logs')))).toBe(false)
    expect(holdsMachines(pageTabsReducer(shown, { type: 'close', page: 'machines' }))).toBe(false)
    const pinned = run(open('machines'), { type: 'pin', page: 'machines' }, open('logs'))
    expect(holdsMachines(pinned)).toBe(true)
    expect(holdsMachines(pageTabsReducer(pinned, { type: 'unpin', page: 'machines', shown: false }))).toBe(false)
    // A pin keeps it: its request is kept too.
    expect(holdsMachines(run(open('machines'), { type: 'pin', page: 'machines' }, open('logs'), open('memory')))).toBe(true)
  })
})

describe('nothing closes by itself', () => {
  it('the model reads no clock: no timer, no date, no frame, no count of how long a page has been open', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/page-tabs.ts'), 'utf8')
    expect(src).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|Date\.|performance\.|useEffect/)
  })

  it('App closes a page tab on a press of its close, its menu or the close chord, and on nothing else', () => {
    // The page tab state in App is plain state through the one reducer; a timer
    // or an idle rule there would close a page the reader left open.
    const app = readFileSync(resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    const from = app.indexOf('useReducer(pageTabsReducer')
    const to = app.indexOf('const [setupComplete')
    expect(from, 'the page tab state in App.tsx').toBeGreaterThan(0)
    expect(to).toBeGreaterThan(from)
    expect(app.slice(from, to)).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|Date\.now|performance\.now/)
    // The one reducer is the only place App turns the page tabs into something else.
    expect(app.match(/useReducer\(pageTabsReducer/g)).toHaveLength(1)
  })
})
