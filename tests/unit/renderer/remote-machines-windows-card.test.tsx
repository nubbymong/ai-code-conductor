// @vitest-environment jsdom
//
// 2.1.3-beta.30 (plan lane L5, step L5.6; screens S3 and S4 v2, as the owner
// approved them on 5 Dec 2026, with no notes): a Windows machine's card and
// the card of a Windows machine being added, part by part, against the
// approved page's parts and words.
//
// - S3: the address small and muted beside the name; one quiet system line
//   ("Windows 11 24H2", the architecture, "SSH shell PowerShell 7"); one
//   quiet line of what runs there (the CLIs, then the helper's version), and
//   no helper-route line; every line on the one text edge; the architecture
//   plain quiet text after a dot (no chip); the shell and helper facts say
//   what they are on hover; the kept line quiet (data-tone none); the
//   not-kept line (data-tone warn) the short sentence in the quiet colour
//   after a triangle in the warning colour, the rest its hover text and read
//   after it; a note 4 px under the facts; a Linux card has no shell fact;
//   Remove's questions name the Windows folder, AppData\Local\aicc.
// - S4: a config set to Windows: "Remote OS set to Windows" as its system
//   line, then under the head on the text edge the question and its two
//   Windows lines (one group, 4 px apart; the question in the medium weight,
//   its lines quiet), the buttons 12 px under them, Details 12 px under the
//   buttons and closed by default; asked again: the machine's mark and
//   system line, and the sentence why first in the group, before the
//   question, in place of the first question, with no notice.
//
// PURE: the real section, a fake window.electronAPI.machines.remote, no IPC.
import React from 'react'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { WINDOWS_CONSENT_LEAD, WINDOWS_REMOTE_OS_SET, type RemoteConsentAsk, type RemoteMachineView, type RemoteMachinesState } from '../../../src/shared/remote-machines'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: RemoteMachinesSection } = await import('../../../src/renderer/components/RemoteMachinesSection')

/** The approved page's words (screens S3 and S4 v2). */
const APPROVED = {
  kept: 'SSH Persistent tabs are kept here after a disconnect, until you end them.',
  notKept: 'SSH Persistent tabs are not kept here (no re-attach).',
  notKeptMore: 'This machine ends a session when its connection closes. A tab\'s next start carries on its conversation.',
  lead: ['Three files go into a private folder in your account\'s local application data folder there.', 'The app puts them there with PowerShell commands.'],
  remoteOs: 'Remote OS set to Windows',
  again: 'render-box is a Windows machine, so different files go there. Nothing was installed yet.',
}

const DID = 'd'.repeat(32)
const TOKEN = 'c'.repeat(32)
const AGAIN_TOKEN = 'e'.repeat(32)
const windowsCard = (over: Partial<RemoteMachineView> = {}): RemoteMachineView => ({
  did: DID, label: 'surface-dev', name: 'surface-dev (dev@surface-dev:22)', target: 'dev@surface-dev:22', checked: true, lastCheck: { at: Date.now(), ok: true },
  helperVersion: '0.4.1', claudeVersion: '2.1.332', kind: 'windows', os: 'Windows 11 24H2', arch: 'arm64', reachable: true, inUse: 0,
  shell: 'PowerShell 7', persistentNote: APPROVED.kept, persistentTone: 'none', ...over,
})
const state = (over: Partial<RemoteMachinesState> = {}): RemoteMachinesState => ({
  available: true,
  switchOn: true,
  bundled: { ok: true, version: '0.4.1', files: [{ id: 'windows-x64', name: 'Windows x86-64', size: 3_400_000, sha12: '4f1c2a9d83b7' }] },
  machines: [],
  candidates: [{ configId: 'cfg-win', label: 'render-box', target: 'dev@render-box:22', addable: true }],
  ...over,
})
const FIRST: RemoteConsentAsk = {
  ok: true, token: TOKEN, target: 'dev@render-box:22', system: 'windows', lead: [...WINDOWS_CONSENT_LEAD], systemNote: WINDOWS_REMOTE_OS_SET,
  details: ['The session helper, Windows x86-64 (3.4 MB) or Windows arm64 (3.2 MB), whichever the machine says it is, and its two console files, conpty.dll and OpenConsole.exe.', 'The folder is under AppData\\Local there.'],
}
const AGAIN: RemoteConsentAsk = {
  ok: true, token: AGAIN_TOKEN, target: 'dev@render-box:22', system: 'windows', lead: [...WINDOWS_CONSENT_LEAD],
  seen: { kind: 'windows', os: 'Windows 11 24H2', arch: 'x86-64' }, again: APPROVED.again,
  details: ['The session helper for Windows x86-64 (3.4 MB), and its two console files, conpty.dll and OpenConsole.exe.'],
}

let container: HTMLDivElement
let root: Root
function install(s: RemoteMachinesState, asked: RemoteConsentAsk = FIRST) {
  const remote = {
    state: vi.fn(async () => s),
    prepare: vi.fn(async () => asked),
    add: vi.fn(async (t: string) => (t === TOKEN ? { ok: false, message: APPROVED.again, again: AGAIN } : { ok: true, message: 'Added render-box.' })),
    check: vi.fn(async () => ({ ok: true, message: '' })),
    remove: vi.fn(async () => ({ ok: true, message: '' })),
  }
  ;(window as any).electronAPI = { machines: { remote } }
  return remote
}
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve() })
}
async function mount(): Promise<void> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(<RemoteMachinesSection active />) })
  await settle()
}
const q = (sel: string, within: ParentNode = container) => within.querySelector(sel) as HTMLElement | null
const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined
async function click(b: HTMLButtonElement | undefined) {
  expect(b, 'the button is there').toBeDefined()
  await act(async () => { b!.click() })
  await settle()
}
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
/** What is on screen: the text without what only a screen reader hears. */
const shown = (el: Element | null) => {
  if (!el) return ''
  const c = el.cloneNode(true) as HTMLElement
  c.querySelectorAll('.sr-only').forEach((n) => n.remove())
  return text(c)
}
const classes = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/)

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  delete (window as any).electronAPI
})

describe('S3: a Windows machine\'s card', () => {
  it('the address beside the name; one system line with the ssh shell; one line of what runs there; the kept line quiet', async () => {
    install(state({ machines: [windowsCard()] }))
    await mount()
    const card = q('[data-testid="remote-machine"]')!
    expect(q('[data-testid="machine-mark"]', card)!.getAttribute('data-kind')).toBe('windows')
    const address = q('[data-testid="remote-machine-address"]', card)!
    expect(text(address)).toBe('dev@surface-dev')
    // Beside the name, not on a facts line.
    expect(address.closest('.machine-facts')).toBeNull()
    expect(address.parentElement).toBe(q('[data-testid="remote-machine-status"]', card)!.parentElement)
    const system = q('[data-testid="remote-machine-system"]', card)!
    const lines = [...card.querySelectorAll('.machine-facts')]
    expect(lines).toHaveLength(2)
    expect(system.closest('.machine-facts')).toBe(lines[0])
    expect(text(q('[data-testid="remote-machine-arch"]', card))).toBe('arm64')
    // The architecture is plain quiet text after a dot, a fact of the line: no chip.
    const arch = q('[data-testid="remote-machine-arch"]', card)!
    expect(classes(arch)).toEqual(['machine-fact'])
    expect(arch.getAttribute('style')).toBeNull()
    expect([...system.children].map(text)).toEqual(['Windows 11 24H2', 'arm64'])
    expect(text(q('[data-testid="remote-machine-shell"]', card))).toBe('SSH shell PowerShell 7')
    expect(q('[data-testid="remote-machine-shell"]', card)!.title).toBe('The shell its ssh server starts')
    expect(q('[data-testid="remote-machine-helper"]', card)!.title).toBe('The session helper on this machine')
    expect(q('[data-testid="remote-machine-shell"]', card)!.closest('.machine-facts')).toBe(lines[0])
    expect(q('[data-testid="remote-machine-clis"]', card)!.closest('.machine-facts')).toBe(lines[1])
    expect(q('[data-testid="remote-machine-helper"]', card)!.closest('.machine-facts')).toBe(lines[1])
    expect(text(q('[data-testid="remote-machine-helper"]', card))).toBe('Helper 0.4.1')
    const note = q('[data-testid="remote-machine-persistent"]', card)!
    expect(note.getAttribute('data-tone')).toBe('none')
    expect(text(note)).toBe(APPROVED.kept)
    expect(note.querySelector('svg')).toBeNull()
    // No helper-route line on the card.
    expect(text(card)).not.toMatch(/helper route|through the helper here/i)
  })

  it('the not-kept line: the short sentence, quiet, after a triangle in the warning colour; the rest on hover and read after it; a Linux card has no shell fact', async () => {
    install(state({ machines: [windowsCard({ shell: 'cmd.exe', persistentNote: APPROVED.notKept, persistentMore: APPROVED.notKeptMore, persistentTone: 'warn' }), windowsCard({ did: 'a'.repeat(32), label: 'build-box', kind: 'rocky', os: 'Rocky Linux 9.5', arch: 'x86-64', shell: undefined, persistentNote: undefined, persistentTone: undefined })] }))
    await mount()
    const win = q(`[data-did="${DID}"]`)!
    const linux = q(`[data-did="${'a'.repeat(32)}"]`)!
    const note = q('[data-testid="remote-machine-persistent"]', win)!
    expect(note.getAttribute('data-tone')).toBe('warn')
    expect(shown(note)).toBe(APPROVED.notKept)
    expect(note.title).toBe(APPROVED.notKeptMore)
    expect(text(note.querySelector('.sr-only'))).toBe(APPROVED.notKeptMore)
    expect(text(note)).toBe(`${APPROVED.notKept} ${APPROVED.notKeptMore}`)
    // The line is quiet; only its triangle takes the warning colour.
    expect(note.style.color).toBe('var(--text-muted)')
    const mark = note.querySelector('svg')!
    expect(mark).not.toBeNull()
    expect(mark.style.color).toBe('var(--status-warning)')
    expect(mark.getAttribute('class')).toContain('mr-1.5')
    expect(text(q('[data-testid="remote-machine-shell"]', win))).toBe('SSH shell cmd.exe')
    expect(q('[data-testid="remote-machine-shell"]', linux)).toBeNull()
    expect(q('[data-testid="remote-machine-persistent"]', linux)).toBeNull()
  })

  it('one spacing scale: a note is a line of the head, 4 px under the facts, the facts 4 px apart', async () => {
    install(state({ machines: [windowsCard()] }))
    await mount()
    const card = q('[data-testid="remote-machine"]')!
    const note = q('[data-testid="remote-machine-persistent"]', card)!
    expect(classes(note)).toContain('mt-1')
    expect(classes(note)).not.toContain('mt-3')
    // Right under the last facts line.
    expect(note.previousElementSibling).toBe([...card.querySelectorAll('.machine-facts')].pop())
    for (const line of card.querySelectorAll('.machine-facts')) expect(line.className).toContain('mt-1')
  })

  it('Remove asks in the Windows folder\'s name, AppData\\Local\\aicc, both when it answers and when it does not', async () => {
    const remote = install(state({ machines: [windowsCard()] }))
    remote.remove.mockResolvedValueOnce({ ok: false, notAnswering: true, message: '' } as never)
    await mount()
    await click(button('Remove'))
    const ask = q('[aria-label="Confirm removing surface-dev"]')!
    expect(text(ask)).toContain('Its folder in AppData\\Local\\aicc there is deleted.')
    expect(text(ask)).not.toContain('~/.aicc')
    await click([...ask.querySelectorAll('button')].find((b) => b.textContent === 'Remove'))
    const down = q('[data-testid="remote-remove-not-answering"]')!
    expect(text(down)).toContain('its folder in AppData\\Local\\aicc stays.')
    expect(text(down)).not.toContain('~/.aicc')
  })
})

describe('S4: a Windows machine being added', () => {
  it('a config set to Windows: its system line says so; the question, then its two lines; Details closed', async () => {
    const remote = install(state())
    await mount()
    await click(button('Add a machine'))
    expect(remote.prepare).toHaveBeenCalledWith('cfg-win')
    const card = q('[data-testid="remote-consent"]')!
    expect(q('[data-testid="machine-mark"]', card)!.getAttribute('data-kind')).toBe('unknown')
    expect(text(q('[data-testid="remote-consent-system"]', card))).toBe(APPROVED.remoteOs)
    expect(text(q('[data-testid="remote-consent-address"]', card))).toBe('dev@render-box')
    const question = q('[data-testid="remote-consent-question"]', card)!
    // A part of the card, 12 px under its head, on the text edge: not inside the head.
    expect(question.parentElement).toBe(card)
    expect(classes(question)).toEqual(expect.arrayContaining(['mt-3', 'pl-14']))
    expect(question.getAttribute('role')).toBe('group')
    // The question and its lines: one group, 4 px apart; the question in the medium weight, its lines quiet.
    const group = q('[data-testid="remote-consent-text"]', question)!
    expect(classes(group)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'gap-1']))
    expect([...group.querySelectorAll(':scope > p')].map(text)).toEqual(['Install the session helper on render-box?', ...APPROVED.lead])
    const ask = q('[data-testid="remote-consent-ask"]', group)!
    expect(classes(ask)).toContain('font-medium')
    expect(ask.style.color).toBe('var(--text-primary)')
    for (const lead of group.querySelectorAll('[data-testid="remote-consent-lead"]')) expect((lead as HTMLElement).style.color).toBe('var(--text-muted)')
    // The buttons 12 px under the group; Details 12 px under the buttons, in the line's size.
    const buttons = q('[data-testid="remote-consent-buttons"]', question)!
    expect(buttons.previousElementSibling).toBe(group)
    expect(classes(buttons)).toContain('mt-3')
    const details = q('[data-testid="remote-consent-details"]', question)!
    expect(details.previousElementSibling).toBe(buttons)
    expect(classes(details)).toEqual(expect.arrayContaining(['mt-3', 'text-[12px]', 'leading-5']))
    expect((details as HTMLDetailsElement).open).toBe(false)
    // Each Details line its own paragraph; the folder's name in the mono face the page gives a path.
    expect([...details.querySelectorAll('p')].map(text)).toEqual(FIRST.details)
    const path = q('[data-testid="remote-consent-path"]', details)!
    expect(path.textContent).toBe('AppData\\Local')
    expect(classes(path)).toContain('font-mono')
    expect(q('[data-testid="remote-consent-again"]', card)).toBeNull()
  })

  it('asked again: the machine\'s mark and system line, the sentence why before the question, the new token, and no notice', async () => {
    const remote = install(state())
    await mount()
    await click(button('Add a machine'))
    await click(button('Install'))
    expect(remote.add).toHaveBeenCalledWith(TOKEN)
    const card = q('[data-testid="remote-consent"]')!
    expect(q('[data-testid="machine-mark"]', card)!.getAttribute('data-kind')).toBe('windows')
    expect([...q('[data-testid="remote-consent-system"]', card)!.children].map(text)).toEqual(['Windows 11 24H2', 'x86-64'])
    const again = q('[data-testid="remote-consent-again"]', card)!
    expect(text(again)).toBe(APPROVED.again)
    // The sentence why is the group's first line, before the question, 4 px above it.
    const group = q('[data-testid="remote-consent-text"]', card)!
    expect(again.parentElement).toBe(group)
    expect(group.firstElementChild).toBe(again)
    expect(again.nextElementSibling).toBe(q('[data-testid="remote-consent-ask"]', card))
    expect(again.style.color).toBe('var(--text-secondary)')
    expect(text(q('[data-testid="remote-notice"]'))).toBe('')
    await click(button('Install'))
    expect(remote.add).toHaveBeenLastCalledWith(AGAIN_TOKEN)
    expect(q('[data-testid="remote-consent"]')).toBeNull()
    expect(text(q('[data-testid="remote-notice"]'))).toBe('Added render-box.')
  })
})
