// @vitest-environment jsdom
//
// Open machine in the Services overlay, as the app draws it (2.1.3-beta.32,
// round F5n): the overlay draws Open machine on a helper
// card's menu only when it is given a way to open one (onOpenMachine), so the
// title bar that mounts it has to carry that from the app root. The approved
// Services v3 (canvas 3a630ec365a28249cda4d8c6) draws it. The overlay's own
// menu is pinned in services-overlay.test.tsx with the prop given directly;
// this is the title bar between it and the app root (the app root's half is
// read as source, in machines-focus.test.tsx).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))
vi.mock('../../../src/renderer/components/sentinel/SentinelDot', () => ({ default: () => createElement('div'), useSentinelInUse: () => [] }))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')

const NOW = 1_765_200_000_000
const DID = 'dev-lab-pi-0001'

const DIAG: DiagnosticsSnapshot = {
  capturedAt: NOW,
  services: [
    { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' },
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' },
  ],
  log: [],
}
const HELPERS: HelperHealthSnapshot = {
  capturedAt: NOW,
  since: NOW - 86_400_000,
  machines: [],
  events: [],
}
const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
const MACHINE = {
  did: DID, kind: 'pi', os: 'Raspberry Pi OS 13', arch: 'arm64', reachable: true, label: 'pi config', name: 'pi config', hostName: 'lab-pi', target: 'dev@host:22',
  checked: true, lastCheck: { at: NOW - 300_000, ok: true }, helperVersion: '0.3.0', inUse: 0,
} as RemoteMachineView

let container: HTMLDivElement
let root: Root

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}
async function click(el: Element | null): Promise<void> {
  if (!el) throw new Error('nothing to click')
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
const panel = () => container.querySelector('[data-testid="services-panel"]') as HTMLElement | null
/** Closed: the panel says data-open false while it fades, or it has gone (it unmounts 200 ms after it closes). */
const panelClosed = () => (panel()?.getAttribute('data-open') ?? 'false') === 'false'
const card = (key: string) => container.querySelector(`[data-helper="${key}"]`) as HTMLElement
const items = () => (Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLElement[]).map((b) => b.textContent)

/** The bar, then the Services cap pressed, then the helper's own menu opened. */
async function menuOf(onOpenMachine: ((did: string | null) => void) | undefined, key: string): Promise<void> {
  await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {}, ...(onOpenMachine ? { onOpenMachine } : {}) })) })
  await settle()
  await click(container.querySelector('[data-conductor-pill]'))
  await click(card(key).querySelector('.svc-dots'))
}

beforeEach(() => {
  ;(globalThis as any).window.electronAPI = {
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: { get: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
    serviceHealth: {
      get: vi.fn().mockResolvedValue(DIAG),
      restart: vi.fn(),
      onUpdate: vi.fn().mockReturnValue(() => {}),
      helpers: vi.fn().mockResolvedValue(HELPERS),
    },
    machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [MACHINE] }), check: vi.fn() } },
  }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.clearAllMocks()
})

describe('the title bar carries onOpenMachine to the Services overlay', () => {
  it('a machine\'s card has Open machine, and choosing it closes the overlay and shows that machine', async () => {
    const onOpenMachine = vi.fn()
    await menuOf(onOpenMachine, DID)
    expect(items()).toEqual(['Check now', 'Open machine', 'Show log', 'Copy report'])
    await click(Array.from(document.querySelectorAll('[role="menuitem"]')).find((b) => b.textContent === 'Open machine') ?? null)
    expect(onOpenMachine).toHaveBeenCalledOnce()
    expect(onOpenMachine).toHaveBeenCalledWith(DID)
    expect(panelClosed()).toBe(true)
  })

  it('This computer\'s card asks for null, the way the Machines page names it', async () => {
    const onOpenMachine = vi.fn()
    await menuOf(onOpenMachine, 'this-computer')
    await click(Array.from(document.querySelectorAll('[role="menuitem"]')).find((b) => b.textContent === 'Open machine') ?? null)
    expect(onOpenMachine).toHaveBeenCalledOnce()
    expect(onOpenMachine).toHaveBeenCalledWith(null)
    expect(panelClosed()).toBe(true)
  })

  it('with nothing to open a machine with, no Open machine is drawn (never one that does nothing)', async () => {
    await menuOf(undefined, DID)
    expect(items()).toEqual(['Check now', 'Show log', 'Copy report'])
  })

  // A closed overlay stays mounted for its 200 ms fade (CLOSE_FADE_MS in TitleBar) and then goes. A run that reads it
  // after that (a loaded runner stalls the test between the press and the read) finds no panel: that is closed too.
  it('read after its fade, the overlay is gone, and a gone overlay counts as closed', async () => {
    const onOpenMachine = vi.fn()
    await menuOf(onOpenMachine, DID)
    await click(Array.from(document.querySelectorAll('[role="menuitem"]')).find((b) => b.textContent === 'Open machine') ?? null)
    await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
    expect(onOpenMachine).toHaveBeenCalledWith(DID)
    expect(panel()).toBeNull()
    expect(panelClosed()).toBe(true)
  })
})
