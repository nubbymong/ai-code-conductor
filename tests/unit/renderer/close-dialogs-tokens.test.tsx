// @vitest-environment jsdom
/**
 * #360 — CloseDialog and SshCloseDialog on the E5 dialog primitives.
 *
 * The two "are you sure" dialogs a user sees most: closing the app with live
 * sessions, and closing a persistent SSH tab. Both were `bg-surface0
 * border-surface1 text-overlay1 bg-blue text-crust` soup. Now: the shared
 * frame, token colours only, no click-to-close on the backdrop, Escape
 * cancels, and the behaviour (which button calls what) is unchanged.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { paletteSurvivors, expectRaisedPanel, expectNoBackdropClose, expectBrandButton, pressEscape } from './dialog-tokens-harness'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const ssh = vi.hoisted(() => ({
  pending: null as null | { sessionId: string; label: string; host?: string; remoteAccount?: string },
  clear: vi.fn(),
  endRemoteAndClose: vi.fn(async () => {}),
  leaveRunningAndClose: vi.fn(),
}))
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({
  useSshCloseStore: (sel: (s: { pending: typeof ssh.pending; clear: () => void }) => unknown) => sel({ pending: ssh.pending, clear: ssh.clear }),
  endRemoteAndClose: ssh.endRemoteAndClose,
  leaveRunningAndClose: ssh.leaveRunningAndClose,
}))

const { default: CloseDialog } = await import('../../../src/renderer/components/CloseDialog')
const { default: SshCloseDialog } = await import('../../../src/renderer/components/SshCloseDialog')

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  ssh.pending = null
  ssh.clear.mockClear(); ssh.endRemoteAndClose.mockClear(); ssh.leaveRunningAndClose.mockClear()
})
afterEach(() => { act(() => { root.unmount() }); container.remove() })

const byTest = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const click = (el: HTMLElement | null) => act(() => { el!.click() })

describe('CloseDialog', () => {
  function render(mode: 'close' | 'update' = 'close') {
    const props = { onSaveAndClose: vi.fn(), onCloseWithoutSaving: vi.fn(), onCancel: vi.fn() }
    act(() => { root.render(React.createElement(CloseDialog, { mode, tabs: [{ id: 'a', sessionType: 'local' }, { id: 'b', sessionType: 'local' }], ...props })) })
    return props
  }

  it('is the raised panel by token, with a brand primary and no palette class', () => {
    render()
    expectRaisedPanel(container.querySelector('[role="dialog"]'))
    expectBrandButton(byTest('close-dialog-save'))
    expect(paletteSurvivors(byTest('close-dialog')!)).toEqual([])
  })

  it('the overlay has no click-to-close; Escape cancels', () => {
    const p = render()
    expectNoBackdropClose(byTest('close-dialog'), () => byTest('close-dialog') !== null && !p.onCancel.mock.calls.length)
    pressEscape()
    expect(p.onCancel).toHaveBeenCalledTimes(1)
  })

  it('the three buttons still call the three handlers', () => {
    const p = render('update')
    expect(container.textContent).toContain('Update and restart')
    click(byTest('close-dialog-save')); expect(p.onSaveAndClose).toHaveBeenCalledTimes(1)
    click(byTest('close-dialog-discard')); expect(p.onCloseWithoutSaving).toHaveBeenCalledTimes(1)
    click(byTest('close-dialog-cancel')); expect(p.onCancel).toHaveBeenCalledTimes(1)
  })
})

describe('CloseDialog says what each choice does to the tabs open (aicc_planning#514)', () => {
  type Tab = { id: string; sessionType: 'local' | 'ssh'; shellOnly?: boolean; transient?: boolean; neverStarted?: boolean; sshConfig?: { detachable?: boolean } }
  const tabs: Tab[] = [
    { id: 'a1', sessionType: 'local' }, { id: 'a2', sessionType: 'local' }, { id: 'a3', sessionType: 'local' },
    { id: 't1', sessionType: 'local', shellOnly: true },
    { id: 's1', sessionType: 'ssh', sshConfig: {} }, { id: 's2', sessionType: 'ssh', sshConfig: {} },
    { id: 'x1', sessionType: 'local', shellOnly: true, transient: true },
  ]
  const lines = () => Array.from(byTest('close-dialog-lines')?.querySelectorAll('p') ?? []).map((p) => p.textContent)
  const sessionsKept = vi.fn<(q: unknown) => Promise<unknown>>()
  beforeEach(() => {
    sessionsKept.mockReset()
    ;(window as any).electronAPI = { update: { sessionsKept } }
  })
  afterEach(() => { delete (window as any).electronAPI })
  async function show(mode: 'close' | 'update', open: Tab[] = tabs) {
    const props = { onSaveAndClose: vi.fn(), onCloseWithoutSaving: vi.fn(), onCancel: vi.fn() }
    await act(async () => { root.render(React.createElement(CloseDialog, { mode, tabs: open, ...props })) })
    await act(async () => { await Promise.resolve() })
  }

  it('update: asks main once, about the local saved tabs by id only, and shows a line per kind with its count', async () => {
    sessionsKept.mockResolvedValue({ agents: 2, terminals: 1 })
    await show('update')
    expect(sessionsKept).toHaveBeenCalledTimes(1)
    expect(sessionsKept).toHaveBeenCalledWith({ agents: ['a1', 'a2', 'a3'], terminals: ['t1'] })
    expect(container.textContent).toContain('You have 7 active sessions.')
    expect(lines()).toEqual([
      'With Save sessions:',
      '3 keep running through the update and come back in the same tabs.',
      '2 SSH sessions keep running on their hosts and reconnect.',
      '1 restarts and picks up its conversation.',
      '1 tab the app opened to sign in on a machine you added, or to install or update a program, closes and does not come back.',
      'Close sessions ends 5 and closes every tab; the 2 SSH sessions keep running on their hosts.',
    ])
    expect(byTest('close-dialog-lead')?.textContent).toBe('With Save sessions:')
    expect(container.textContent).not.toContain('Save them and they come back')
  })

  it('update: shows no line until main has answered (never a guess that it then takes back)', async () => {
    let answer: (v: unknown) => void = () => {}
    sessionsKept.mockReturnValue(new Promise((r) => { answer = r }))
    await show('update')
    expect(byTest('close-dialog-lines')).toBeNull()
    await act(async () => { answer({ agents: 0, terminals: 0 }) })
    expect(lines().slice(0, 2)).toEqual(['With Save sessions:', '2 SSH sessions keep running on their hosts and reconnect.'])
  })

  it('update: an answer that does not read, or a failed question, reads as nothing kept', async () => {
    sessionsKept.mockResolvedValue({ agents: 'all', terminals: 1 })
    await show('update')
    expect(lines()).not.toContain('3 keep running through the update and come back in the same tabs.')
    expect(lines()).toContain('3 restart and pick up their conversations.')
    act(() => { root.unmount() })
    root = createRoot(container)
    sessionsKept.mockRejectedValue(new Error('gone'))
    await show('update')
    expect(lines()).toContain('3 restart and pick up their conversations.')
    expect(lines()).toContain('1 terminal restarts as a new terminal.')
  })

  it('update with no local tab: main is not asked', async () => {
    await show('update', [{ id: 's1', sessionType: 'ssh', sshConfig: {} }])
    expect(sessionsKept).not.toHaveBeenCalled()
    expect(lines()).toEqual([
      'With Save sessions:',
      'It keeps running on its host and reconnects.',
      'Close sessions closes its tab; the SSH session keeps running on its host.',
    ])
  })

  it('quit: main is not asked, held sessions end, and the wording is for the next launch', async () => {
    await show('close')
    expect(sessionsKept).not.toHaveBeenCalled()
    expect(lines()).toEqual([
      'With Save sessions:',
      '2 SSH sessions keep running on their hosts and reconnect at the next launch.',
      '3 stop now and pick up their conversations at the next launch.',
      '1 terminal closes and opens again as a new terminal at the next launch.',
      '1 tab the app opened to sign in on a machine you added, or to install or update a program, closes and does not come back.',
      'Close sessions ends 5 and closes every tab; the 2 SSH sessions keep running on their hosts.',
    ])
  })

  it('a tab that has not started: main is not asked about it, and each dialog says it comes back as it is', async () => {
    const open: Tab[] = [
      { id: 'a1', sessionType: 'local' },
      { id: 'n1', sessionType: 'local', neverStarted: true }, { id: 'n2', sessionType: 'local', neverStarted: true },
    ]
    sessionsKept.mockResolvedValue({ agents: 0, terminals: 0 })
    await show('update', open)
    expect(sessionsKept).toHaveBeenCalledWith({ agents: ['a1'], terminals: [] })
    expect(lines()).toEqual([
      'With Save sessions:',
      '1 restarts and picks up its conversation.',
      '2 tabs that have not started come back as they are.',
      'Close sessions ends 1 and closes every tab.',
    ])
    act(() => { root.unmount() })
    root = createRoot(container)
    await show('close', open)
    expect(lines()).toEqual([
      'With Save sessions:',
      '1 stops now and picks up its conversation at the next launch.',
      '2 tabs that have not started come back as they are at the next launch.',
      'Close sessions ends 1 and closes every tab.',
    ])
  })

  it('no kind with none open: two Claude Code tabs at a quit read the lead-in, one line and the Close sessions line', async () => {
    await show('close', [{ id: 'a1', sessionType: 'local' }, { id: 'a2', sessionType: 'local' }])
    expect(lines()).toEqual(['With Save sessions:', 'All 2 stop now and pick up their conversations at the next launch.', 'Close sessions ends all 2 and closes their tabs.'])
  })
})

describe('SshCloseDialog', () => {
  function render() {
    act(() => { root.render(React.createElement(SshCloseDialog)) })
  }

  it('renders nothing when nothing is pending', () => {
    render()
    expect(byTest('ssh-close-dialog')).toBeNull()
  })

  it('is the raised panel by token; "End remote session" is the danger tone; no palette class', () => {
    ssh.pending = { sessionId: 's1', label: 'build box', host: 'h.example', remoteAccount: 'dev' }
    render()
    expectRaisedPanel(container.querySelector('[role="dialog"]'))
    const end = byTest('ssh-close-end')!
    // A SOLID danger fill, not a tint -- it kills the remote tmux session.
    expect(end.style.background).toBe('var(--status-danger)')
    // …and it must not sit in the rightmost (confirm/default) slot, which is
    // where every other confirm puts its SAFE action. "Leave running" is last
    // and holds the focus, so Enter and muscle memory cannot end the remote.
    const buttons = Array.from(byTest('ssh-close-dialog')!.querySelectorAll('button'))
    expect(buttons.indexOf(end)).toBeLessThan(buttons.indexOf(byTest('ssh-close-leave')!))
    expect(buttons[buttons.length - 1]).toBe(byTest('ssh-close-leave'))
    expect(paletteSurvivors(byTest('ssh-close-dialog')!)).toEqual([])
    expect(container.textContent).toContain('h.example')
    expect(container.textContent).toContain('signed in as dev')
  })

  it('the overlay has no click-to-close; Escape clears; the buttons keep their test ids and actions', async () => {
    ssh.pending = { sessionId: 's1', label: 'build box' }
    render()
    expectNoBackdropClose(byTest('ssh-close-dialog'), () => ssh.clear.mock.calls.length === 0)
    pressEscape()
    expect(ssh.clear).toHaveBeenCalledTimes(1)
    click(byTest('ssh-close-leave')); expect(ssh.leaveRunningAndClose).toHaveBeenCalledWith('s1')
    await act(async () => { byTest('ssh-close-end')!.click() })
    expect(ssh.endRemoteAndClose).toHaveBeenCalledWith('s1')
    click(byTest('ssh-close-cancel')); expect(ssh.clear).toHaveBeenCalledTimes(2)
  })
})
