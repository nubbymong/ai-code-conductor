// The Machines page's test harness (2.1.3-beta.32, lane L6): a fake
// window.electronAPI.machines (This computer's helper and the other
// machines' bridge), the page mounted for real, and the few ways the tests
// read and drive it. Not a test file itself: the page's tests import it.
//
// PURE: the real page over fake stores and a fake bridge, no IPC.
import React from 'react'
import { expect, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { HeldSession, MachineStatus, SelfTestResult } from '../../../src/shared/machines'
import type { RemoteMachineView, RemoteMachinesState } from '../../../src/shared/remote-machines'
import type { MachineToolStamp } from '../../../src/shared/machine-tools'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

/** A machine record as main sends it, with neutral names. */
export const machine = (over: Partial<RemoteMachineView> = {}): RemoteMachineView => ({
  did: 'a'.repeat(32),
  label: 'build-box',
  name: 'build-box (dev@build-box.lan:22)',
  target: 'dev@build-box.lan:22',
  checked: true,
  lastCheck: { at: Date.now() - 60_000, ok: true },
  lastSeen: Date.now() - 60_000,
  helperVersion: '0.4.1',
  kind: 'linux',
  os: 'Ubuntu 24.04',
  arch: 'x86-64',
  reachable: true,
  inUse: 0,
  ...over,
} as RemoteMachineView)

export const remoteState = (machines: RemoteMachineView[] = [], over: Partial<RemoteMachinesState> = {}): RemoteMachinesState => ({
  available: true,
  switchOn: true,
  bundled: { ok: true, version: '0.4.1', files: [] },
  machines,
  candidates: [],
  addMachines: [],
  ...over,
})

export const heldSession = (over: Partial<HeldSession> = {}): HeldSession => ({
  id: 'held-1', kind: 'plain', label: 'build watcher', startedAt: Date.now() - 5 * 60_000, attached: true, tabOpen: true, ...over,
})

export const thisStatus = (helper: Partial<MachineStatus['helper']> = {}, sessions: HeldSession[] = [], system: MachineStatus['system'] = { kind: 'windows', name: 'Windows 11', arch: 'x86-64' }): MachineStatus => ({
  id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.4.1', ...helper }, sessions, ...(system ? { system } : {}),
})

export const tool = (over: Partial<MachineToolStamp> & Pick<MachineToolStamp, 'tool'>): MachineToolStamp => ({
  installed: true, running: true, counted: true, count: 2, runningCount: 1, ...over,
} as MachineToolStamp)

type Fn = ReturnType<typeof vi.fn>
export interface Fakes {
  machines: Record<string, Fn | Record<string, Fn>> & { status: Fn; runSelfTest: Fn; endSession: Fn; reattach: Fn; tools: Fn }
  remote: Record<string, Fn>
  /** accountProfiles.authInfo, present when the test gives it. */
  authInfo?: Fn
}

/** The fake bridge: This computer's answers and the other machines' state. */
export function install(opts: {
  status?: MachineStatus | (() => Promise<MachineStatus>)
  tools?: MachineToolStamp[] | 'fail'
  remote?: RemoteMachinesState | null
  sessions?: unknown
  accounts?: unknown
  /** What accountProfiles.authInfo answers for this computer's own sign-ins
   *  (each profile's ProfileAuthInfo); left out, the door is not there. */
  authInfo?: unknown[] | (() => Promise<unknown[]>)
} = {}): Fakes {
  const status = opts.status ?? thisStatus()
  const remote: Record<string, Fn> = {
    state: vi.fn(async () => opts.remote ?? remoteState()),
    sessions: vi.fn(async () => opts.sessions ?? { machines: [] }),
    accounts: vi.fn(async () => opts.accounts ?? { machines: [] }),
    check: vi.fn(async () => ({ ok: true, message: '' })),
    remove: vi.fn(async () => ({ ok: true, message: '' })),
    rename: vi.fn(async () => ({ ok: true, message: '' })),
    endSession: vi.fn(async () => ({ ok: true, message: '' })),
    accountSignOut: vi.fn(async () => ({ ok: true, message: '' })),
    connect: vi.fn(),
    add: vi.fn(),
  }
  const machines = {
    status: vi.fn(typeof status === 'function' ? status : async () => status),
    runSelfTest: vi.fn(async (): Promise<SelfTestResult> => ({ ok: true, at: Date.now() })),
    endSession: vi.fn(async () => ({ ok: true })),
    reattach: vi.fn(async () => ({ ok: true })),
    tools: vi.fn(async () => (opts.tools === 'fail'
      ? { ok: false, code: 'tools-not-read' }
      : { ok: true, reading: { at: Date.now(), tools: opts.tools ?? [] } })),
    ...(opts.remote === null ? {} : { remote }),
  }
  const given = opts.authInfo
  const authInfo = given === undefined ? undefined : vi.fn(typeof given === 'function' ? given : async () => given)
  ;(window as any).electronAPI = { machines, ...(authInfo ? { accountProfiles: { authInfo } } : {}) }
  return { machines, remote, authInfo } as unknown as Fakes
}

let container: HTMLDivElement | null = null
let root: Root | null = null

/** Let what the page started settle, inside act so React flushes. */
export async function flush(times = 6): Promise<void> {
  for (let i = 0; i < times; i++) await act(async () => { await Promise.resolve() })
}

export async function mount(ui: React.ReactElement): Promise<HTMLDivElement> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root?.render(ui) })
  await flush()
  return container
}

export async function rerender(ui: React.ReactElement): Promise<void> {
  await act(async () => { root?.render(ui) })
  await flush()
}

export function unmount(): void {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
  document.body.innerHTML = ''
  delete (window as any).electronAPI
}

/** One element by its test id, anywhere in the document (menus are portals). */
export const $ = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`)
export const $$ = (id: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)]

export async function click(el: Element | null | undefined): Promise<void> {
  expect(el, 'the control to click exists').toBeTruthy()
  await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  await flush()
}

export async function key(el: Element | null | undefined, k: string): Promise<void> {
  expect(el, 'the element to press a key on exists').toBeTruthy()
  await act(async () => { (el as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })) })
  await flush()
}

/** Type into a field as a user does (React's value tracker sees the change). */
export async function type(el: Element | null | undefined, value: string): Promise<void> {
  expect(el, 'the field exists').toBeTruthy()
  const input = el as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await flush()
}

/** A menu's item: open the menu by its trigger, then the item by its key. */
export async function pick(trigger: Element | null | undefined, itemKey: string): Promise<HTMLButtonElement> {
  await click(trigger)
  const id = (trigger as HTMLElement).dataset.testid
  const item = $(`${id}-${itemKey}`) as HTMLButtonElement | null
  expect(item, `the menu item ${itemKey}`).toBeTruthy()
  return item as HTMLButtonElement
}

/** What an element shows, as a person reads it: its texts in order, one
 *  space between two (none before a question mark), without the words only
 *  a screen reader hears. */
export const visible = (el: Element | null | undefined): string => {
  if (!el) return ''
  const parts: string[] = []
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest('.sr-only')) continue
    const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (t) parts.push(t)
  }
  return parts.reduce((acc, t) => (acc === '' ? t : t.startsWith('?') ? acc + t : acc + ' ' + t), '')
}

/** Every text the page draws, each with whether it is marked as data (a
 *  name or a number from the machine), and the reason line it belongs to,
 *  if any. Nothing else is set apart: the page has no help text. */
export function textNodes(rootEl: Element = document.body): Array<{ text: string; data: boolean; reason: 'code' | 'data' | null; el: Element }> {
  const out: Array<{ text: string; data: boolean; reason: 'code' | 'data' | null; el: Element }> = []
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? '').replace(/\s+/g, ' ').trim()
    const el = n.parentElement
    if (!text || !el) continue
    if (el.closest('script, style, .sr-only')) continue
    const reasonEl = el.closest('[data-reason]') as HTMLElement | null
    out.push({
      text,
      data: !!el.closest('[data-copy="data"]'),
      reason: (reasonEl?.dataset.reason as 'code' | 'data' | undefined) ?? null,
      el,
    })
  }
  return out
}

/** A ResizeObserver jsdom lacks: the list's width is what the test sets. */
export function fakeWidth(px: number): { set: (w: number) => Promise<void>; restore: () => void } {
  let width = px
  const observers: Array<(e: Array<{ contentRect: { width: number } }>) => void> = []
  ;(globalThis as any).ResizeObserver = class {
    cb: (e: Array<{ contentRect: { width: number } }>) => void
    constructor(cb: (e: Array<{ contentRect: { width: number } }>) => void) { this.cb = cb; observers.push(cb) }
    observe() { this.cb([{ contentRect: { width } }]) }
    disconnect() {}
  }
  const rect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.dataset.testid === 'machines-list') return { width, height: 600, top: 0, left: 0, right: width, bottom: 600, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
    return rect.call(this)
  }
  return {
    set: async (w: number) => {
      width = w
      await act(async () => { observers.forEach((cb) => cb([{ contentRect: { width } }])) })
      await flush()
    },
    restore: () => {
      HTMLElement.prototype.getBoundingClientRect = rect
      delete (globalThis as any).ResizeObserver
    },
  }
}
