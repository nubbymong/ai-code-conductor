// @vitest-environment jsdom
//
// Getting from an account to the machine it is signed in on (2.1.3-beta.32,
// lane L6 and L7, follow-up round F2n). The Accounts bar's
// Machines row names each machine with Open (onOpenMachine; null is This
// computer). The app root turns that press into a request for the Machines
// page (useMachineFocus: one request per press, a new seq each time), and the
// page shows that machine as a press on its card does: the card selected, the
// bar open on it. A machine the page does not hold opens nothing.
//
// PURE: the real page over a fake bridge; the app root is read as source (it
// is too heavy to mount), as sidebar-nav-usage-rule.test.tsx reads it.
import React, { act } from 'react'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { $, $$, click, install, machine, mount, remoteState, rerender, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useMachineFocus } = await import('../../../src/renderer/components/machines/useMachineFocus')
type Focus = import('../../../src/renderer/components/machines/useMachineFocus').MachineFocus
type Control = import('../../../src/renderer/components/machines/useMachineFocus').MachineFocusControl

const ONE = machine({ did: '1'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' })
const TWO = machine({ did: '2'.repeat(32), label: 'lab-pc', target: 'dev@lab-pc.lan:22' })

const page = (focus?: Focus) => <MachinesPage active focusMachine={focus} />
const title = () => visible($('machines-bar-title'))
const cardOf = (did: string) => $$('remote-machine').find((c) => c.dataset.did === did)

afterEach(() => unmount())

describe('the request the app root makes (useMachineFocus)', () => {
  function Probe({ show, into }: { show: () => void; into: { current: Control | null } }) {
    into.current = useMachineFocus(show)
    return null
  }

  it('each press is a new request, even for the same machine; each brings the page to the front; clear forgets it', async () => {
    const show = vi.fn()
    const into: { current: Control | null } = { current: null }
    await mount(<Probe show={show} into={into} />)
    expect(into.current!.focus).toBeUndefined()
    await act(async () => { into.current!.open(TWO.did) })
    expect(into.current!.focus).toEqual({ did: TWO.did, seq: 1 })
    await act(async () => { into.current!.open(TWO.did) })
    expect(into.current!.focus).toEqual({ did: TWO.did, seq: 2 })
    await act(async () => { into.current!.open(null) })
    expect(into.current!.focus).toEqual({ did: null, seq: 3 })
    expect(show).toHaveBeenCalledTimes(3)
    await act(async () => { into.current!.clear() })
    expect(into.current!.focus).toBeUndefined()
    // After a clear the count starts again: the next request is new to a page mounted since.
    await act(async () => { into.current!.open(ONE.did) })
    expect(into.current!.focus).toEqual({ did: ONE.did, seq: 1 })
  })

  it('open is one function across renders, so the Accounts route that holds it is not given a new one each time', async () => {
    const into: { current: Control | null } = { current: null }
    await mount(<Probe show={() => {}} into={into} />)
    const first = into.current!.open
    await act(async () => { into.current!.open(null) })
    expect(into.current!.open).toBe(first)
  })
})

describe('the Machines page shows the machine asked for', () => {
  it('a machine: its card selected and its bar open on it, as a press on the card does', async () => {
    install({ remote: remoteState([ONE, TWO]) })
    await mount(page())
    expect(title()).toBe('This computer')
    await rerender(page({ did: TWO.did, seq: 1 }))
    expect(title()).toBe('lab-pc')
    expect($('machines-bar')?.dataset.mode).toBe('machine')
    expect(cardOf(TWO.did)?.dataset.lit).toBe('true')
    expect(cardOf(ONE.did)?.dataset.lit).toBe('false')
    expect($('machines-this-card')?.dataset.lit).toBe('false')
    // Its accounts fold stays folded, as when its card is pressed.
    expect($('machines-bar-accounts-toggle')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('null: This computer, its card selected, from another machine\'s bar or a closed bar', async () => {
    install({ remote: remoteState([ONE, TWO]) })
    await mount(page())
    await rerender(page({ did: TWO.did, seq: 1 }))
    await rerender(page({ did: null, seq: 2 }))
    expect(title()).toBe('This computer')
    expect($('machines-this-card')?.dataset.lit).toBe('true')
    await click($('machines-bar-close'))
    expect($('machines-bar')).toBeNull()
    await rerender(page({ did: null, seq: 3 }))
    expect(title()).toBe('This computer')
  })

  it('a machine the page does not hold opens nothing: the bar stays as it was, open or closed', async () => {
    install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(cardOf(ONE.did))
    expect(title()).toBe('build-box')
    await rerender(page({ did: '9'.repeat(32), seq: 1 }))
    expect(title()).toBe('build-box')
    await click($('machines-bar-close'))
    await rerender(page({ did: '8'.repeat(32), seq: 2 }))
    expect($('machines-bar')).toBeNull()
  })

  it('each request is acted on once: the same one again does not reopen a bar closed since; a new one does, for the same machine too', async () => {
    install({ remote: remoteState([ONE, TWO]) })
    await mount(page())
    await rerender(page({ did: TWO.did, seq: 1 }))
    expect(title()).toBe('lab-pc')
    await click($('machines-bar-close'))
    await rerender(page({ did: TWO.did, seq: 1 }))
    expect($('machines-bar')).toBeNull()
    await rerender(page({ did: TWO.did, seq: 2 }))
    expect(title()).toBe('lab-pc')
  })

  it('a request there from the start, before the list is read, waits for the list and then opens the machine', async () => {
    install({ remote: remoteState([ONE, TWO]) })
    await mount(page({ did: TWO.did, seq: 1 }))
    expect(title()).toBe('lab-pc')
    expect(cardOf(TWO.did)?.dataset.lit).toBe('true')
  })

  it('a request for a machine from the start, with no list to read (no bridge), opens nothing and does not wait on', async () => {
    install({ remote: null })
    await mount(page({ did: TWO.did, seq: 1 }))
    expect(title()).toBe('This computer')
  })
})

describe('the app root passes it on', () => {
  const app = readFileSync(resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8')
  const host = readFileSync(resolve(__dirname, '../../../src/renderer/components/PageHost.tsx'), 'utf8')

  it('the Accounts route gets the open, the Machines page gets the request, and the Machines tab leaving forgets it', () => {
    expect(app).toMatch(/const machineFocus = useMachineFocus\(\(\) => setView\('machines'\)\)/)
    // App hands the pages the open (in the one actions object) and the request (to the Machines page body only).
    expect(app).toMatch(/onOpenMachine: machineFocus\.open,/)
    expect(app).toMatch(/machineFocus=\{v === 'machines' \? machineFocus\.focus : undefined\}/)
    expect(host).toMatch(/case 'accounts': return <AccountsRoute [^\n]*onOpenMachine=\{actions\.onOpenMachine\}/)
    expect(host).toMatch(/case 'machines': return <MachinesPage [^\n]*focusMachine=\{machineFocus\}/)
    // The request is forgotten when no tab holds Machines any more, however it left: closed, replaced in the page tab, unpinned off screen.
    expect(app).toMatch(/const machinesOpen = openPageTabs\.includes\('machines'\)\s*useEffect\(\(\) => \{ if \(!machinesOpen\) machineFocus\.clear\(\) \}, \[machinesOpen, machineFocus\.clear\]\)/)
  })

  it('the title bar gets the open too, for the Services overlay\'s Open machine (round F5n)', () => {
    expect(app).toMatch(/<TitleBar [^\n]*onOpenMachine=\{machineFocus\.open\}/)
  })
})
