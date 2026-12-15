// @vitest-environment jsdom
//
// What a page draws on the body leaves with the page (2.1.3-beta.39, One page
// tab, PR 1).
//
// React hides a page's own boxes when its tab is not on screen, and lets go of
// every effect, but it does not hide what the page portals onto document.body
// (activity-probe.test.tsx, fact 3). The page host (components/PageHost.tsx)
// therefore does two things, and this file holds both:
//   - a menu or popover the page had open closes by its own rule ("its tab left
//     the screen"): the Activity is hidden one step after the tab, so that
//     rule runs before the effects are let go;
//   - a dialog or menu drawn on the body by a page is hidden with the page and
//     is back with it, state kept (PortalOnScreen's layer).
// The tab chords then need no guard: nothing of a hidden page is left over.
import React, { act, useState } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPortal } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '0.0.0-test'

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

import { PageHost } from '../../../src/renderer/components/PageHost'
import { ItemMenu, type MenuEntry } from '../../../src/renderer/components/ui/ItemMenu'
import { PortalOnScreen, usePaneOcclusionStore } from '../../../src/renderer/stores/paneOcclusionStore'
import { IdentityEditor } from '../../../src/renderer/components/settings/accounts/IdentityEditor'

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  ;(window as any).electronAPI = new Proxy({}, { get: () => new Proxy(() => Promise.resolve(undefined), { get: () => () => Promise.resolve(undefined) }) })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  delete (window as any).electronAPI
})

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
const $ = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
/** Can it be seen: no box between it and the body is display: none. */
function visible(el: Element | null): boolean {
  for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
    if ((n as HTMLElement).style?.display === 'none') return false
  }
  return !!el
}

const ENTRIES: MenuEntry[] = [{ id: 'a', label: 'Alpha', run: () => {} }]

/** A page with a "..." menu open, as a row of Machines or Accounts has one. */
function MenuPage({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState<HTMLElement | null>(null)
  // A page has a root box: React hides that one, and the portal inside it is left alone (activity-probe.test.tsx, fact 3).
  return (
    <div>
      <button type="button" data-testid="trigger" onClick={(e) => setAt(e.currentTarget)}>Open</button>
      {at && <ItemMenu label="Things" items={ENTRIES} at={at} testId="m" onClose={() => { onClose(); setAt(null) }} />}
    </div>
  )
}

/** A page with a dialog drawn on the body, as Settings > Accounts has one. */
function DialogPage() {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" data-testid="open-dialog" onClick={() => setOpen(true)}>Add</button>
      {open && createPortal(
        <PortalOnScreen>
          <div data-testid="dialog" role="dialog"><input data-testid="field" value={text} onChange={(e) => setText(e.target.value)} /></div>
        </PortalOnScreen>,
        document.body,
      )}
    </div>
  )
}

const tree = (shown: boolean, page: React.ReactNode) => <PageHost shown={shown}>{page}</PageHost>

async function hide(page: React.ReactNode) { await act(async () => { root.render(tree(false, page)) }); await settle() }
async function show(page: React.ReactNode) { await act(async () => { root.render(tree(true, page)) }); await settle() }

describe('a menu the page had open when its tab left the screen', () => {
  it('closes by its own rule: its caller is told, and nothing of it is left on screen or held', async () => {
    const closed = vi.fn()
    const page = <MenuPage onClose={closed} />
    await show(page)
    const menusBefore = usePaneOcclusionStore.getState().menus
    await act(async () => { $('trigger')!.click() })
    await settle()
    expect(document.querySelector('[role="menu"]')).not.toBeNull()
    expect(usePaneOcclusionStore.getState().menus).toBe(menusBefore + 1)

    await hide(page)
    expect(closed).toHaveBeenCalledOnce()
    expect(document.querySelector('[role="menu"]'), 'the menu is gone').toBeNull()
    expect(usePaneOcclusionStore.getState().menus, 'the native panes are let go').toBe(menusBefore)

    await show(page)
    expect(document.querySelector('[role="menu"]'), 'and does not come back').toBeNull()
  })
})

describe('a dialog the page drew on the body', () => {
  it('is hidden with the page, and back with it with what was typed in it', async () => {
    const page = <DialogPage />
    await show(page)
    await act(async () => { $('open-dialog')!.click() })
    await settle()
    const field = $('field') as HTMLInputElement
    expect(visible(field)).toBe(true)
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => { setValue.call(field, 'half a name'); field.dispatchEvent(new Event('input', { bubbles: true })) })

    await hide(page)
    expect(visible($('dialog')), 'hidden with its page').toBe(false)

    await show(page)
    expect(visible($('dialog')), 'back with its page').toBe(true)
    expect(($('field') as HTMLInputElement).value).toBe('half a name')
  })

  it('a dialog drawn by the sessions or the sidebar (no page host) is drawn as it always was: no box of its own', async () => {
    function Plain() {
      return createPortal(<PortalOnScreen><div data-testid="plain" /></PortalOnScreen>, document.body)
    }
    await act(async () => { root.render(<Plain />) })
    expect($('plain')!.parentElement).toBe(document.body)
  })
})

describe('the identity editor (a popover drawn on the body by Settings > Accounts)', () => {
  it('closes when its page is hidden, keeping a name typed and not yet committed', async () => {
    const onClose = vi.fn()
    const anchor = { current: document.createElement('button') }
    document.body.appendChild(anchor.current)
    const page = <IdentityEditor anchor={anchor} account={null} snapshot={null} legacy={{ name: 'Work' } as never} onClose={onClose} testId="ie" />
    await show(page)
    expect($('ie')).not.toBeNull()
    await hide(page)
    expect(onClose).toHaveBeenCalledOnce()
  })
})
