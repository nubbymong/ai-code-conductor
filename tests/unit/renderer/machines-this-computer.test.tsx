// @vitest-environment jsdom
//
// This computer's card on the Machines page (2.1.3-beta.23,
// aicc_planning#464; planning #518; 2.1.3-beta.32 lane L6, the approved
// mockup "Accounts and Machines" v3): its system's mark, its name, its
// helper's state word, its system and architecture as main reads them, its
// tools' stamps, the sessions running on it as a count and chips, and its
// accounts as one count that opens the bar's Accounts. The card lists no
// account rows and no sign-in words; the helper's version and self-test
// are the bar's Software section.
//
// PURE: the real page, a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { $, click, heldSession, install, mount, thisStatus, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')

const page = () => <MachinesPage active />
const card = () => $('machines-this-card') as HTMLElement
const mark = () => card().querySelector('[data-testid="machine-mark"]') as HTMLElement | null

beforeEach(() => useAccountProfilesStore.setState({ profiles: [] }))
afterEach(() => {
  unmount()
  delete (window as any).electronPlatform
})

describe('This computer\'s card', () => {
  it('leads with its system\'s mark, names itself, and says its system and architecture', async () => {
    install({ status: thisStatus({}, [], { kind: 'windows', name: 'Windows 11', arch: 'x86-64' }) })
    await mount(page())
    expect(mark()?.dataset.kind).toBe('windows')
    expect(visible($('machines-this-name'))).toBe('This computer')
    expect(visible($('machines-system'))).toBe('Windows 11')
    expect(visible($('machines-arch'))).toBe('x86-64')
    expect(visible($('machines-state'))).toBe('Ready')
  })

  // Lane V2, review finding 3: the card answers the pointer as an account's
  // card does (one function, MachineRows machineCardStyle, and its hover
  // class: the surface lifts to the raised one at 36%, the outline firms).
  it('answers the pointer: the shared hover class, no transition of its own; off, its surface and outline read the variables the rule eases', async () => {
    install({ status: thisStatus() })
    await mount(page())
    expect(card().className.split(/\s+/)).toContain('card-lift')
    expect(card().style.transition).toBe('')
    // The page opens on This computer, so its card is lit; off, it is the
    // style the card draws with current false.
    const { machineCardStyle } = await import('../../../src/renderer/components/MachineRows')
    const off = machineCardStyle(false)
    expect(String(off.background)).toContain('var(--mc-surface, var(--surface-panel))')
    expect(String(off.border)).toContain('var(--mc-line, var(--border-subtle))')
  })

  // The owner's decision (30 Nov 2026): a Mac's mark is a neutral glyph, so
  // the card always names it macOS beside it.
  it('on a Mac: the neutral macOS glyph, named macOS with its version', async () => {
    install({ status: thisStatus({}, [], { kind: 'macos', name: 'macOS 15.1', arch: 'arm64' }) })
    await mount(page())
    expect(mark()?.dataset.kind).toBe('macos')
    expect(mark()?.querySelector('svg rect')).not.toBeNull()
    expect(visible($('machines-system'))).toBe('macOS 15.1')
    expect(visible($('machines-arch'))).toBe('arm64')
  })

  it('before main says its system (or when its read failed): the platform\'s mark, with the system\'s plain name and no architecture', async () => {
    ;(window as any).electronPlatform = 'darwin'
    install({ status: { ...thisStatus(), system: undefined } })
    await mount(page())
    expect(mark()?.dataset.kind).toBe('macos')
    expect(visible($('machines-system'))).toBe('macOS')
    expect($('machines-arch')).toBeNull()
    unmount()
    ;(window as any).electronPlatform = 'win32'
    install({ status: { ...thisStatus(), system: undefined } })
    await mount(page())
    expect(visible($('machines-system'))).toBe('Windows')
    unmount()
    // A platform this build has no mark for: neither a name nor a mark to name.
    ;(window as any).electronPlatform = 'aix'
    install({ status: { ...thisStatus(), system: undefined } })
    await mount(page())
    expect(mark()?.dataset.kind).toBe('unknown')
    expect($('machines-system')).toBeNull()
  })

  it('the sessions running on it: a count and a chip each, in its own card', async () => {
    install({ status: thisStatus({}, [heldSession({ id: 'a' }), heldSession({ id: 'b', label: 'logs' })]) })
    await mount(page())
    expect(card().contains($('machines-this-sessions'))).toBe(true)
    expect(visible($('machines-this-sessions-pill'))).toBe('2 sessions')
    expect($('machines-this-sessions-pill')?.getAttribute('title')).toBe('build watcher, logs')
    expect(document.querySelectorAll('section[data-testid="machines-this-section"]')).toHaveLength(1)
  })

  it('no sessions: no count and no chips', async () => {
    install()
    await mount(page())
    expect($('machines-this-sessions')).toBeNull()
  })

  it('the helper\'s version and self-test are the bar\'s Software section, not the card\'s', async () => {
    install({ status: thisStatus({ version: '0.4.1', selfTest: { ok: true, at: Date.now() } }) })
    await mount(page())
    expect(card().textContent).not.toContain('0.4.1')
    expect(card().textContent).not.toContain('Self-test')
    await click(card())
    expect(visible($('machines-version'))).toBe('0.4.1')
    expect(visible($('machines-self-test-result'))).toMatch(/^Passed /)
  })
})

// Planning #518 section 9 item 4, and the mockup v3: accounts live on the
// Accounts page. The card shows how many as one count, which opens the
// bar's Accounts (the accounts signed in here or in use here, the owner's
// rule of 8 Dec 2026; one whose sign-in was not read, as here, stays listed,
// a parked one included: machines-page.test.tsx drops a signed-out one);
// never a row per account or its sign-in words.
describe('this computer\'s card: an accounts count, no account rows', () => {
  it('whatever accounts this computer has: the count only; no names, no sign-in words, no Manage', async () => {
    useAccountProfilesStore.setState({ profiles: [
      { id: 'p2', name: 'Personal', accountEmail: '', active: true, createdAt: 2 } as never,
      { id: 'p1', name: 'Work', accountEmail: 'w@x.io', active: true, createdAt: 1 } as never,
      { id: 'p3', name: 'Parked', accountEmail: 'p@x.io', active: false, createdAt: 3 } as never,
    ] })
    install()
    await mount(page())
    for (const words of ['Work', 'Personal', 'Parked', 'Signed in', 'Not signed in', 'Inactive', 'Manage']) expect(card().textContent).not.toContain(words)
    expect(visible($('machines-this-accounts'))).toBe('3 accounts')
    await click($('machines-this-accounts'))
    expect($('machines-bar-accounts')).toBeTruthy()
    expect($('machines-bar-accounts-toggle')?.getAttribute('aria-expanded')).toBe('true')
  })
})
