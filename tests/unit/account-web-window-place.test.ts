// Where the app's own web windows open, and that they stay as they opened: the
// arithmetic of the place, the options a window is made with, and what a window
// just made is held to.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const screens = vi.hoisted(() => ({
  broken: false,
  matched: [] as unknown[],
  primary: { x: 0, y: 0, width: 1920, height: 1040 },
  matching: { x: -1920, y: 0, width: 1920, height: 1040 },
}))
vi.mock('electron', () => ({
  screen: {
    getPrimaryDisplay: () => { if (screens.broken) throw new Error('no screen'); return { workArea: screens.primary } },
    getDisplayMatching: (r: unknown) => { screens.matched.push(r); return { workArea: screens.matching } },
  },
}))

const { placeOver, overTheApp, signInOverTheApp, setWindowsOver, keepInPlace, keepPopupsInPlace } = await import('../../src/main/account-web/window-place')

const rect = (s: string) => { const [x, y, width, height] = s.split(',').map(Number); return { x, y, width, height } }

beforeEach(() => {
  screens.broken = false
  screens.matched.length = 0
  setWindowsOver(() => null)
})

describe('the place over the app', () => {
  it.each<[string, string, string | null, [number, number], string]>([
    ['one screen', '0,0,1920,1040', '100,100,1200,800', [1000, 820], '200,90,1000,820'],
    ['the app far along a large screen', '0,0,4000,1400', '2400,200,1400,1000', [1000, 820], '2600,290,1000,820'],
    ['a screen to the left', '-1920,0,1920,1040', '-1800,100,1200,800', [1000, 820], '-1700,90,1000,820'],
    ['a screen above', '0,-1080,1920,1040', '200,-1000,1400,900', [1000, 820], '400,-960,1000,820'],
    ['a screen lower than the window', '1920,0,1280,680', '2000,40,1100,600', [1000, 820], '2050,0,1000,680'],
    ['the app partly off the screen', '0,0,1920,1040', '1500,700,1200,800', [1000, 820], '920,220,1000,820'],
    ['a screen smaller than the window', '0,0,900,600', '0,0,900,600', [1200, 860], '0,0,900,600'],
    ['no window of the app', '0,0,1920,1040', null, [1000, 820], '460,110,1000,820'],
  ])('%s', (_name, area, app, [width, height], want) => {
    expect(placeOver(app ? rect(app) : null, rect(area), width, height)).toEqual(rect(want))
  })

  it('is in whole numbers', () => {
    expect(placeOver(rect('1,1,1001,801'), rect('0,0,1920.5,1040.5'), 1000, 820)).toEqual({ x: 2, y: 0, width: 1000, height: 820 })
  })
})

const appAt = (over: Partial<Record<'isDestroyed' | 'isMinimized' | 'getBounds' | 'getNormalBounds', () => unknown>>) => () => ({
  isDestroyed: () => false, isMinimized: () => false, getBounds: () => rect('-1800,100,1200,800'), getNormalBounds: () => rect('-1700,200,1000,700'), ...over,
}) as never

describe('the options a window is made with', () => {
  it('over the app, on the screen the app is on, and never full screen', () => {
    setWindowsOver(appAt({}))
    expect(overTheApp(1000, 820)).toEqual({ ...rect('-1700,90,1000,820'), fullscreenable: false })
    expect(screens.matched).toEqual([rect('-1800,100,1200,800')])
  })

  it('a minimised app: over where it stands once it is back', () => {
    setWindowsOver(appAt({ isMinimized: () => true, getBounds: () => rect('-32000,-32000,160,28') }))
    expect(overTheApp(1000, 820)).toEqual({ ...rect('-1700,140,1000,820'), fullscreenable: false })
    expect(screens.matched).toEqual([rect('-1700,200,1000,700')])
  })

  it('an app window that is gone counts as none', () => {
    setWindowsOver(appAt({ isDestroyed: () => true, getBounds: () => { throw new Error('gone') } }))
    expect(overTheApp(1000, 820)).toEqual({ ...rect('460,110,1000,820'), fullscreenable: false })
    expect(screens.matched).toEqual([])
  })

  it('with no screen to ask: the size alone', () => {
    screens.broken = true
    expect(overTheApp(1000, 820)).toEqual({ width: 1000, height: 820, fullscreenable: false })
  })

  it('a sign-in window is never larger than it opens', () => {
    setWindowsOver(appAt({}))
    expect(signInOverTheApp(1000, 820)).toEqual({ ...rect('-1700,90,1000,820'), fullscreenable: false, maxWidth: 1000, maxHeight: 820, maximizable: false })
    screens.matching = rect('0,0,900,600')
    try {
      expect(signInOverTheApp(1200, 860)).toMatchObject({ width: 900, height: 600, maxWidth: 900, maxHeight: 600 })
    } finally {
      screens.matching = rect('-1920,0,1920,1040')
    }
  })
})

/** A window as keepInPlace reads it, its webContents' listeners kept. */
function fakeWindow(bounds = rect('10,10,800,600')) {
  const on: Record<string, (...a: unknown[]) => void> = {}
  return { on, win: { webContents: { on: (ev: string, fn: (...a: unknown[]) => void) => { on[ev] = fn } }, getBounds: () => bounds, setBounds: vi.fn() } }
}
const AT = { ...rect('200,90,1000,820'), fullscreenable: false as const }
/** The engine's content-bounds-updated: whether the change would go ahead. */
function movesFromInside(on: Record<string, (...a: unknown[]) => void>): boolean {
  const e = { preventDefault: vi.fn() }
  on['content-bounds-updated']?.(e, rect('0,0,3000,2000'))
  return e.preventDefault.mock.calls.length === 0
}

describe('a window just made is held to its place', () => {
  it('keeps the size it opened with', () => {
    const w = fakeWindow(rect('200,90,1000,820'))
    keepInPlace(w.win as never, AT)
    expect(movesFromInside(w.on)).toBe(false)
  })

  it('is put where it was asked to be, once, only where the system put it elsewhere', () => {
    const off = fakeWindow(rect('10,10,1000,820'))
    keepInPlace(off.win as never, AT)
    expect(off.win.setBounds.mock.calls).toEqual([[rect('200,90,1000,820')]])
    const near = fakeWindow(rect('202,88,1000,820'))
    keepInPlace(near.win as never, AT)
    expect(near.win.setBounds).not.toHaveBeenCalled()
    const unplaced = fakeWindow()
    keepInPlace(unplaced.win as never, { width: 1000, height: 820, fullscreenable: false })
    expect(unplaced.win.setBounds).not.toHaveBeenCalled()
    expect(movesFromInside(unplaced.on)).toBe(false)
  })

  it('a window that cannot be asked where it is stays held all the same', () => {
    const w = fakeWindow()
    w.win.getBounds = () => { throw new Error('gone') }
    expect(() => keepInPlace(w.win as never, AT)).not.toThrow()
    expect(movesFromInside(w.on)).toBe(false)
  })

  it('a window its page is let open is held too, and one that one opens', () => {
    const parent = fakeWindow()
    const child = fakeWindow()
    const grandchild = fakeWindow()
    keepPopupsInPlace(parent.win as never, AT)
    parent.on['did-create-window'](child.win)
    expect(movesFromInside(child.on)).toBe(false)
    child.on['did-create-window'](grandchild.win)
    expect(movesFromInside(grandchild.on)).toBe(false)
  })
})
