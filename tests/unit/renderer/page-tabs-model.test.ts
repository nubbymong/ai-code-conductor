// The page tab and its pins (2.1.3-beta.40, One page tab, PR 2): the pure model
// (src/renderer/page-tabs.ts). The non-session pages share ONE tab at the right
// end of the strip; opening another page replaces what it shows; a pin keeps a
// page as a tab of its own; nothing closes by itself.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NO_PAGE_TABS, PAGE_ORDER, pageTabsReducer, paneOrder, tabs, viewAfterClose, type PageTabs, type PageTabsAction, type PageView } from '../../../src/renderer/page-tabs'
import { PAGE_TAB_META } from '../../../src/renderer/page-tab-meta'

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

  // One result for the word, wherever the pinned tab was pressed: the page goes
  // into the page tab, and the page that tab held closes. (An unpin that closed
  // a page not on screen did what Close does, under another name.)
  it('a pinned page moves into the page tab; the page that tab held closes', () => {
    const s = pageTabsReducer(base, { type: 'unpin', page: 'tokenomics' })
    expect(s).toEqual({ page: 'tokenomics', pinned: [] })
    expect(tabs(s)).toEqual(['tokenomics'])
  })

  it('the same when the page tab is empty: the page moves into it', () => {
    const only = run(open('tokenomics'), { type: 'pin', page: 'tokenomics' })
    expect(pageTabsReducer(only, { type: 'unpin', page: 'tokenomics' })).toEqual({ page: 'tokenomics', pinned: [] })
  })

  it('a page that is not pinned is not unpinned', () => {
    expect(pageTabsReducer(base, { type: 'unpin', page: 'logs' })).toBe(base)
    expect(pageTabsReducer(base, { type: 'unpin', page: 'memory' })).toBe(base)
  })

  it('the other pins keep their order', () => {
    const three = run(
      open('tokenomics'), { type: 'pin', page: 'tokenomics' },
      open('memory'), { type: 'pin', page: 'memory' },
      open('insights'), { type: 'pin', page: 'insights' },
    )
    expect(pageTabsReducer(three, { type: 'unpin', page: 'memory' }).pinned).toEqual(['tokenomics', 'insights'])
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

describe('the panes are drawn in one fixed order', () => {
  // The page pane draws one pane per open page. A pane that moved in the DOM
  // would be taken out and put back, and the browser puts its scroll back to
  // the top: so the order the panes are drawn in is the pages' own, whatever
  // the pins and the page tab do (the strip and the keys use tabs()).
  const VIEWS = [...readFileSync(resolve(__dirname, '../../../src/renderer/types/views.ts'), 'utf8').matchAll(/'([a-z-]+)'/g)].map((m) => m[1])

  it('PAGE_ORDER lists every page once: the views but the sessions, and the pages with a tab meta', () => {
    expect([...PAGE_ORDER].sort()).toEqual(VIEWS.filter((v) => v !== 'sessions').sort())
    expect([...PAGE_ORDER].sort()).toEqual(Object.keys(PAGE_TAB_META).sort())
    expect(new Set(PAGE_ORDER).size).toBe(PAGE_ORDER.length)
  })

  it('the panes of the open pages, in PAGE_ORDER, whichever tab holds each', () => {
    const s: PageTabs = { page: 'memory', pinned: ['logs', 'insights'] }
    expect(paneOrder(s)).toEqual(PAGE_ORDER.filter((p) => ['memory', 'logs', 'insights'].includes(p)))
    expect(tabs(s)).toEqual(['logs', 'insights', 'memory'])
  })

  it('a pin, an unpin and a swap of the page tab never change the order of the panes that stay', () => {
    const two = run(open('tokenomics'), { type: 'pin', page: 'tokenomics' }, open('logs'), { type: 'pin', page: 'logs' })
    const before = paneOrder(two)
    // Unpin the first of the two pins: the strip's order changes, the panes' does not.
    const after = pageTabsReducer(two, { type: 'unpin', page: 'tokenomics' })
    expect(tabs(after)).toEqual(['logs', 'tokenomics'])
    expect(paneOrder(after)).toEqual(before)
    expect(paneOrder(NO_PAGE_TABS)).toEqual([])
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
  it('by replacement and by close: no tab holds it any more', () => {
    const shown = run(open('machines'))
    expect(holdsMachines(shown)).toBe(true)
    expect(holdsMachines(pageTabsReducer(shown, open('logs')))).toBe(false)
    expect(holdsMachines(pageTabsReducer(shown, { type: 'close', page: 'machines' }))).toBe(false)
    const pinned = run(open('machines'), { type: 'pin', page: 'machines' }, open('logs'))
    expect(holdsMachines(pinned)).toBe(true)
    // An unpin moves it into the page tab, so it stays; opening a page then replaces it.
    const unpinned = pageTabsReducer(pinned, { type: 'unpin', page: 'machines' })
    expect(holdsMachines(unpinned)).toBe(true)
    expect(holdsMachines(pageTabsReducer(unpinned, open('logs')))).toBe(false)
    // A pin keeps it: its request is kept too.
    expect(holdsMachines(run(open('machines'), { type: 'pin', page: 'machines' }, open('logs'), open('memory')))).toBe(true)
  })
})

describe('nothing closes by itself', () => {
  it('the model reads no clock: no timer, no date, no frame, no count of how long a page has been open', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/page-tabs.ts'), 'utf8')
    expect(src).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|Date\.|performance\.|useEffect/)
  })

  it('the page tabs close on a press of their close, their menu or the close chord, and on nothing else', () => {
    // The page tab state is plain state through the one reducer, in one hook
    // that App uses; a timer or an idle rule there would close a page the
    // reader left open.
    const hook = readFileSync(resolve(__dirname, '../../../src/renderer/hooks/usePageTabs.ts'), 'utf8').replace(/\r\n/g, '\n')
    expect(hook).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|Date\.now|performance\.now/)
    expect(hook.match(/useReducer\(pageTabsReducer/g)).toHaveLength(1)
    const app = readFileSync(resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    // App takes them from the hook and turns them into nothing else.
    expect(app.match(/usePageTabs\(\)/g)).toHaveLength(1)
    expect(app).not.toMatch(/useReducer\(pageTabsReducer|dispatchPages/)
  })
})
