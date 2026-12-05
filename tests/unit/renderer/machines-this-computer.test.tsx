// @vitest-environment jsdom
//
// This computer's card on the Machines page (2.1.3-beta.23,
// aicc_planning#464; planning #518, the approved mockup "machines-uniform"
// v4): its system's mark, with its OS and architecture as main reads them,
// the helper's version and self-test on its one facts line, and the sessions
// running on it in the same card, under "Running on this computer". Accounts
// live on the Accounts page: the card lists none and has no Manage.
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
  it('the helper\'s version and self-test on its one facts line, after its system', async () => {
    const at = Date.now()
    await open(status({ system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' }, helper: { state: 'ready', version: '0.4.1', selfTest: { ok: true, at, detail: 'Every check passed.' } } }))
    const line = q('[data-testid="machines-version"]')!.closest('.machine-facts')!
    const facts = [...line.querySelectorAll('.machine-fact')].map((f) => {
      const shown = f.cloneNode(true) as HTMLElement
      shown.querySelectorAll('.sr-only').forEach((n) => n.remove())
      return shown.textContent
    })
    const time = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    // 2.1.3-beta.30 (screens S3 and S4 v2, as approved): the architecture is
    // plain quiet text after a dot, a fact of the line, not a chip.
    expect(facts).toEqual(['Windows 11', 'x86-64', 'Helper 0.4.1', `Self-test passed ${time}`])
    const arch = [...line.querySelectorAll('.machine-fact')][1] as HTMLElement
    expect(arch.getAttribute('class')).toBe('machine-fact')
    expect(arch.getAttribute('style')).toBeNull()
    expect(q('[data-testid="machines-self-test-result"]')?.title).toBe('Every check passed.')
    expect(q('[data-testid="machines-self-test-result"]')?.textContent).toMatch(/^Self-test passed .+\. Every check passed\.$/)
  })

  // Planning #518, section 9 items 2 and 4: one card per machine; the
  // sessions running on it are in it, under a heading that says where.
  it('the sessions running on it are in its own card, under "Running on this computer"', async () => {
    await open(status())
    const held = q('[data-testid="machines-held"]')!
    expect(q('[data-testid="machines-this-card"]')!.contains(held)).toBe(true)
    expect(container.querySelectorAll('section')).toHaveLength(1)
    expect(held.querySelector('h3')?.textContent).toBe('Running on this computer')
    expect(held.querySelector('[data-testid="machines-empty"]')).not.toBeNull()
  })
})

// Planning #518, section 9 item 4: the accounts list and Manage go from the
// card. Accounts live on the Accounts page; a session's row names the one it
// runs on (machines-page-518.test.tsx).
describe('this computer\'s card lists no accounts', () => {
  it('whatever accounts this computer has: no account rows, no sign-in words and no Manage', async () => {
    useAccountProfilesStore.setState({ profiles: [
      { id: 'p2', name: 'Personal', accountEmail: '', active: true, createdAt: 2 } as never,
      { id: 'p1', name: 'Work', accountEmail: 'w@x.io', active: true, createdAt: 1 } as never,
      { id: 'p3', name: 'Parked', accountEmail: 'p@x.io', active: false, createdAt: 3 } as never,
    ] })
    const opened = vi.fn()
    window.addEventListener('app:openAccounts', opened)
    try {
      await open(status())
      const card = q('[data-testid="machines-this-card"]')!
      for (const words of ['Work', 'Personal', 'Parked', 'Signed in', 'Not signed in', 'Inactive', 'Manage']) expect(card.textContent).not.toContain(words)
      expect(card.querySelector('[aria-label="Accounts on this computer"]')).toBeNull()
      expect([...card.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Run self-test'])
    } finally {
      window.removeEventListener('app:openAccounts', opened)
    }
    expect(opened).not.toHaveBeenCalled()
  })
})
