// @vitest-environment jsdom
//
// This computer's card on the Machines page (2.1.3-beta.23,
// aicc_planning#464; the approved mockup "machines-464"): led by its system's
// mark, with its OS and architecture as main reads them, the helper's version
// and self-test on one line, this computer's accounts with Manage (which
// opens Settings, Accounts), and the terminals the helper holds as a card
// beside it.
//
// PURE: the real page, a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { MachineStatus } from '../../../src/shared/machines'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')

const status = (over: Partial<MachineStatus> = {}): MachineStatus => ({
  id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.4.1' }, sessions: [], ...over,
})

let container: HTMLDivElement
let root: Root
async function open(s: MachineStatus): Promise<void> {
  ;(window as any).electronAPI = { machines: { status: vi.fn(async () => s), runSelfTest: vi.fn(), endSession: vi.fn(), reattach: vi.fn() } }
  await act(async () => { root.render(<MachinesPage active />) })
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}
const q = (sel: string) => container.querySelector(sel) as HTMLElement | null

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  useAccountProfilesStore.setState({ profiles: [] })
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  delete (window as any).electronAPI
  delete (window as any).electronPlatform
})

describe('This computer\'s card', () => {
  it('leads with its system\'s mark, and names its OS with the architecture', async () => {
    await open(status({ system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } }))
    const card = q('[data-testid="machines-this-card"]')!
    expect(card.querySelector('[data-testid="machine-mark"]')?.getAttribute('data-kind')).toBe('windows')
    expect(q('[data-testid="machines-system"]')?.textContent).toBe('Windows 11x86-64')
    expect(card.querySelector('h2')?.textContent).toBe('This computer')
  })

  // The owner's decision (30 Nov 2026): a Mac's mark is a neutral glyph, so
  // the card always names it macOS beside it.
  it('on a Mac: the neutral macOS glyph, named macOS with its version', async () => {
    await open(status({ system: { kind: 'macos', name: 'macOS 15.1', arch: 'arm64' } }))
    const mark = q('[data-testid="machines-this-card"] [data-testid="machine-mark"]')!
    expect(mark.dataset.kind).toBe('macos')
    expect(mark.querySelector('svg rect')).not.toBeNull()
    expect(q('[data-testid="machines-system"]')?.textContent).toBe('macOS 15.1arm64')
  })

  it('before main says its system (or when its read failed): the platform\'s mark, with the system\'s plain name and no architecture', async () => {
    ;(window as any).electronPlatform = 'darwin'
    await open(status())
    expect(q('[data-testid="machines-this-card"] [data-testid="machine-mark"]')?.getAttribute('data-kind')).toBe('macos')
    expect(q('[data-testid="machines-system"]')?.textContent).toBe('macOS')
    ;(window as any).electronPlatform = 'win32'
    act(() => root.unmount())
    root = createRoot(container)
    await open(status())
    expect(q('[data-testid="machines-system"]')?.textContent).toBe('Windows')
    // A platform this build has no mark for: neither a name nor a mark to name.
    ;(window as any).electronPlatform = 'aix'
    act(() => root.unmount())
    root = createRoot(container)
    await open(status())
    expect(q('[data-testid="machines-this-card"] [data-testid="machine-mark"]')?.getAttribute('data-kind')).toBe('unknown')
    expect(q('[data-testid="machines-system"]')).toBeNull()
  })

  // The approved mockup's words: "Self-test passed 09:14", with what it found
  // as the hover text (and read out after it), not "Passed at 09:14. ...".
  it('the helper\'s version and self-test on one line', async () => {
    const at = Date.now()
    await open(status({ helper: { state: 'ready', version: '0.4.1', selfTest: { ok: true, at, detail: 'Every check passed.' } } }))
    const line = q('[data-testid="machines-version"]')!.parentElement!
    const shown = line.cloneNode(true) as HTMLElement
    shown.querySelectorAll('.sr-only').forEach((n) => n.remove())
    const time = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    expect(shown.textContent).toBe(`Helper 0.4.1 · Self-test passed ${time}`)
    expect(q('[data-testid="machines-self-test-result"]')?.title).toBe('Every check passed.')
    expect(line.textContent).toMatch(/^Helper 0\.4\.1 · Self-test passed .+\. Every check passed\.$/)
  })

  it('the terminals the helper holds are a card beside it, under their heading', async () => {
    await open(status())
    const held = q('[data-testid="machines-held"]')!
    expect(q('[data-testid="machines-this-card"]')!.contains(held)).toBe(false)
    expect(held.querySelector('h3')?.textContent).toBe('Held terminals')
    expect(held.querySelector('[data-testid="machines-empty"]')).not.toBeNull()
  })
})

describe('this computer\'s accounts on its card', () => {
  it('each account in the order it was added, signed in or not, and Manage opens Settings, Accounts', async () => {
    useAccountProfilesStore.setState({ profiles: [
      { id: 'p2', name: 'Personal', accountEmail: '', active: true, createdAt: 2 } as never,
      { id: 'p1', name: 'Work', accountEmail: 'w@x.io', active: true, createdAt: 1 } as never,
      { id: 'p3', name: 'Parked', accountEmail: 'p@x.io', active: false, createdAt: 3 } as never,
    ] })
    await open(status())
    const rows = [...container.querySelectorAll('[data-testid="machines-account"]')] as HTMLElement[]
    expect(rows.map((r) => r.dataset.who)).toEqual(['Work', 'Personal', 'Parked'])
    expect(rows.map((r) => r.querySelector('[data-testid="machines-account-state"]')?.textContent)).toEqual(['Signed in', 'Not signed in', 'Inactive'])
    for (const r of rows) expect(r.textContent).toContain('Claude Code')
    const opened = vi.fn()
    // Manage opens the Accounts page (#499), where accounts are added and removed.
    const settings = vi.fn()
    window.addEventListener('app:openAccounts', opened)
    window.addEventListener('app:openSettings', settings)
    try {
      await act(async () => { q('[data-testid="machines-accounts-manage"]')!.click() })
    } finally {
      window.removeEventListener('app:openAccounts', opened)
      window.removeEventListener('app:openSettings', settings)
    }
    expect(opened).toHaveBeenCalledTimes(1)
    expect(settings).not.toHaveBeenCalled()
    expect(q('[data-testid="machines-accounts-manage"]')!.getAttribute('title')).toBe('Add or remove accounts on the Accounts page')
  })

  it('no account on this computer: no rows and no Manage', async () => {
    await open(status())
    expect(q('[data-testid="machines-accounts-here"]')).toBeNull()
  })
})
