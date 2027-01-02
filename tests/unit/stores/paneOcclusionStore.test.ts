// The one answer to "may a native pane paint right now?" -- a page tab on top,
// or any window-level overlay mounted, means no. Pure store; the pane and the
// overlays are exercised in the renderer suites.
import { describe, it, expect, beforeEach } from 'vitest'
import { usePaneOcclusionStore, nativePaneCover } from '../../../src/renderer/stores/paneOcclusionStore'
import type { ViewType } from '../../../src/renderer/types/views'

const store = usePaneOcclusionStore
const cover = () => nativePaneCover(store.getState())
/** A native pane must not paint: anything but 'none' covers it. */
const occluded = () => cover() !== 'none'

beforeEach(() => { store.setState({ activeView: 'sessions', overlays: 0, menus: 0 }) })

describe('paneOcclusionStore', () => {
  it('a session tab with nothing on top: the pane may paint', () => {
    expect(occluded()).toBe(false)
  })

  it('EVERY page tab occludes -- Settings, Tokenomics, the Feature Guide, all of them', () => {
    const pages: ViewType[] = ['cloud-agents', 'logs', 'settings', 'insights', 'tokenomics', 'vision', 'memory', 'accounts', 'machines', 'help']
    for (const v of pages) {
      store.getState().setActiveView(v)
      expect(occluded(), v).toBe(true)
    }
    store.getState().setActiveView('sessions')
    expect(occluded()).toBe(false)
  })

  it('an overlay occludes for exactly as long as it is held, and releases once', () => {
    const release = store.getState().acquireOverlay()
    expect(store.getState().overlays).toBe(1)
    expect(occluded()).toBe(true)
    release()
    expect(store.getState().overlays).toBe(0)
    expect(occluded()).toBe(false)
    // A double release (an effect cleanup that ran twice) must not go negative
    // and must not un-occlude someone else's overlay.
    release()
    expect(store.getState().overlays).toBe(0)
  })

  it('overlays nest: a dialog over a dialog keeps the pane hidden until the last one goes', () => {
    const a = store.getState().acquireOverlay()
    const b = store.getState().acquireOverlay()
    expect(store.getState().overlays).toBe(2)
    a()
    expect(occluded()).toBe(true)
    b()
    expect(occluded()).toBe(false)
  })

  it('a page tab AND an overlay: still occluded after the overlay goes, until the tab does', () => {
    store.getState().setActiveView('settings')
    const release = store.getState().acquireOverlay()
    release()
    expect(occluded()).toBe(true)
    store.getState().setActiveView('sessions')
    expect(occluded()).toBe(false)
  })
})

// #501: a menu, context menu or popover over the session area. The pane must
// step aside for it as well (it paints above HTML), but behind a still image
// of itself, so the store says WHAT covers the pane, not only whether.
describe('paneOcclusionStore: menus (#501)', () => {
  it('a menu occludes for exactly as long as it is held, and releases once', () => {
    const release = store.getState().acquireMenu()
    expect(store.getState().menus).toBe(1)
    expect(occluded()).toBe(true)
    expect(cover()).toBe('menu')
    release()
    expect(store.getState().menus).toBe(0)
    expect(occluded()).toBe(false)
    expect(cover()).toBe('none')
    // A second release of the same menu is a no-op: it must not take another
    // menu's hold away (an effect cleanup that runs twice, for example).
    const other = store.getState().acquireMenu()
    release()
    expect(store.getState().menus).toBe(1)
    expect(cover()).toBe('menu')
    other()
  })

  it('menus nest: the pane stays aside until the last one closes', () => {
    const a = store.getState().acquireMenu()
    const b = store.getState().acquireMenu()
    a()
    expect(cover()).toBe('menu')
    b()
    expect(cover()).toBe('none')
  })

  it('a menu is not an overlay: it leaves the overlay count alone (what waits on dialogs does not wait on menus)', () => {
    store.getState().acquireMenu()
    expect(store.getState().overlays).toBe(0)
  })

  it('a dialog or a page tab outranks a menu: the cover is full while either is up', () => {
    const menu = store.getState().acquireMenu()
    const dialog = store.getState().acquireOverlay()
    expect(cover()).toBe('full')
    dialog()
    expect(cover()).toBe('menu')
    store.getState().setActiveView('settings')
    expect(cover()).toBe('full')
    store.getState().setActiveView('sessions')
    menu()
    expect(cover()).toBe('none')
  })

  it('the pure answer reads the counts it is given: menus alone are a menu cover, none at all is no cover', () => {
    expect(nativePaneCover({ activeView: 'sessions', overlays: 0, menus: 0 })).toBe('none')
    expect(nativePaneCover({ activeView: 'sessions', overlays: 0, menus: 2 })).toBe('menu')
    expect(nativePaneCover({ activeView: 'sessions', overlays: 1, menus: 2 })).toBe('full')
    expect(nativePaneCover({ activeView: 'help', overlays: 0, menus: 0 })).toBe('full')
  })
})
