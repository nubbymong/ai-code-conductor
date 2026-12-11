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
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')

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

  // 2.1.3-beta.34 lane ND (the approved "Notices and dialogs" mockup v1,
  // dlg-close): the title, where the session runs, the two choices, Cancel
  // and the action. Leave running is picked and the action says Close tab;
  // End session picked, the action is a red End session. No sentence.
  const kept = { id: 's1', sessionType: 'ssh', sshTmuxPersistent: true, provider: 'claude', label: 'build box', sshConfig: { host: 'h.example', port: 22, username: 'dev' } }
  const seed = (sessions: unknown[]) => useSessionStore.setState({ sessions: sessions as never })
  afterEach(() => { seed([]) })
  const rows = () => Array.from(byTest('ssh-close-choices')!.querySelectorAll<HTMLElement>('[role="radio"]'))
  const action = () => byTest('ssh-close-action')!

  it('is the raised panel by token; its title, the where-chip, the two choices, Cancel and Close tab; no palette class', () => {
    seed([kept])
    ssh.pending = { sessionId: 's1', label: 'build box', host: 'h.example', remoteAccount: 'dev' }
    render()
    const panel = container.querySelector<HTMLElement>('[role="dialog"]')
    expectRaisedPanel(panel)
    expect(panel!.className.split(' ')).toContain('nd-dlg')
    expect(panel!.querySelector('h2')!.textContent).toBe('Close build box?')
    // Where it runs: the harness logo, SSH with the link mark (kept there, so
    // green), the machine by its own name (here, its host: no machine added).
    const where = byTest('ssh-close-where')!
    expect(where.getAttribute('aria-label')).toBe('Claude Code, SSH Persistent, h.example')
    expect(where.querySelector('.hpill')!.getAttribute('data-harness')).toBe('claude')
    expect(byTest('ssh-close-where-conn')!.getAttribute('data-conn')).toBe('pssh')
    expect(byTest('ssh-close-where-conn')!.textContent).toBe('SSH')
    expect(byTest('ssh-close-where-conn')!.querySelector('svg')).not.toBeNull()
    expect(byTest('ssh-close-where-machine')!.textContent).toBe('h.example')
    // The choices: a radio group named The session, Leave running picked.
    expect(byTest('ssh-close-choices')!.getAttribute('role')).toBe('radiogroup')
    expect(byTest('ssh-close-choices')!.getAttribute('aria-label')).toBe('The session')
    expect(rows().map((r) => [r.getAttribute('data-testid'), r.querySelector('.nd-row-n')!.textContent, r.querySelector('.nd-row-s')!.textContent, r.getAttribute('aria-checked')]))
      .toEqual([['ssh-close-leave', 'Leave running', 'reattach later', 'true'], ['ssh-close-end', 'End session', 'stops it there', 'false']])
    // Cancel, then the action, on the right; the action has the focus and does the safe choice.
    const buttons = Array.from(byTest('ssh-close-dialog')!.querySelectorAll('button')).filter((b) => b.getAttribute('role') !== 'radio')
    expect(buttons.map((b) => [b.getAttribute('data-testid'), b.textContent])).toEqual([['ssh-close-cancel', 'Cancel'], ['ssh-close-action', 'Close tab']])
    expect(action().className.split(' ')).toEqual(expect.arrayContaining(['kr-btn', 'kr-btn--go']))
    expect(action().hasAttribute('data-danger')).toBe(false)
    expect(document.activeElement).toBe(action())
    expect(paletteSurvivors(byTest('ssh-close-dialog')!)).toEqual([])
    // No sentence of the old dialog.
    for (const old of ['persistently', 'remote host', 'signed in as', 'End it to', 'tmux', 'Leave running (reattach later)', 'End remote session']) {
      expect(container.textContent, old).not.toContain(old)
    }
  })

  it('a plain SSH tab: SSH without the link mark; a tab the store does not hold: no where-chip', () => {
    seed([{ ...kept, sshTmuxPersistent: false, remoteVia: 'helper' }])
    ssh.pending = { sessionId: 's1', label: 'build box' }
    render()
    expect(byTest('ssh-close-where-conn')!.getAttribute('data-conn')).toBe('pssh')
    act(() => { root.unmount() }); root = createRoot(container)
    seed([{ ...kept, sshTmuxPersistent: false }])
    render()
    expect(byTest('ssh-close-where-conn')!.getAttribute('data-conn')).toBe('ssh')
    expect(byTest('ssh-close-where-conn')!.querySelector('svg')).toBeNull()
    act(() => { root.unmount() }); root = createRoot(container)
    seed([])
    render()
    expect(byTest('ssh-close-where')).toBeNull()
    expect(container.querySelector('h2')!.textContent).toBe('Close build box?')
  })

  it('picking End session turns the action into a red End session; picking Leave running turns it back', () => {
    ssh.pending = { sessionId: 's1', label: 'build box' }
    render()
    click(byTest('ssh-close-end'))
    expect(rows().map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true'])
    expect(action().textContent).toBe('End session')
    expect(action().hasAttribute('data-danger')).toBe(true)
    expect(action().className.split(' ')).not.toContain('kr-btn--go')
    // Only the picked row is a Tab stop, as a radio group's.
    expect(rows().map((r) => r.tabIndex)).toEqual([-1, 0])
    click(byTest('ssh-close-leave'))
    expect(action().textContent).toBe('Close tab')
    expect(action().hasAttribute('data-danger')).toBe(false)
    expect(ssh.leaveRunningAndClose).not.toHaveBeenCalled()
    expect(ssh.endRemoteAndClose).not.toHaveBeenCalled()
  })

  // Review finding (MAJOR): the dialog stays mounted between questions, so a
  // pick that outlived its question reopened the same tab's close with the
  // red End session picked and focused, one Enter from ending it there. Every
  // question opens on Leave running, Close tab focused.
  it('every question opens on Leave running: End session picked, then Cancel, Escape or a new question, the next opens safe', () => {
    const opensSafe = (why: string) => {
      expect(rows().map((r) => r.getAttribute('aria-checked')), why).toEqual(['true', 'false'])
      expect(action().textContent, why).toBe('Close tab')
      expect(action().hasAttribute('data-danger'), why).toBe(false)
      expect(action().getAttribute('data-choice'), why).toBe('leave')
      expect(document.activeElement, why).toBe(action())
    }
    // The store's clear, for this mock: the question goes.
    const closed = () => { ssh.pending = null; render(); expect(byTest('ssh-close-dialog')).toBeNull() }
    ssh.pending = { sessionId: 's1', label: 'build box' }
    render()
    click(byTest('ssh-close-end'))
    expect(action().textContent).toBe('End session')
    // Cancel, then the same tab closed again (the store asks a new question).
    click(byTest('ssh-close-cancel'))
    closed()
    ssh.pending = { sessionId: 's1', label: 'build box' }
    render()
    opensSafe('after Cancel')
    // Escape, then the very same question shown again.
    const same = ssh.pending
    click(byTest('ssh-close-end'))
    pressEscape()
    closed()
    ssh.pending = same
    render()
    opensSafe('after Escape')
    // A new question for the same tab, while one is up.
    click(byTest('ssh-close-end'))
    ssh.pending = { sessionId: 's1', label: 'build box' }
    render()
    expect(rows().map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    expect(action().textContent).toBe('Close tab')
    expect(action().hasAttribute('data-danger')).toBe(false)
    expect(ssh.leaveRunningAndClose).not.toHaveBeenCalled()
    expect(ssh.endRemoteAndClose).not.toHaveBeenCalled()
  })

  it('the arrow keys move the pick between the two rows', () => {
    ssh.pending = { sessionId: 's1', label: 'build box' }
    render()
    const key = (k: string) => act(() => { byTest('ssh-close-leave')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
    key('ArrowDown')
    expect(action().textContent).toBe('End session')
    expect(document.activeElement).toBe(byTest('ssh-close-end'))
    key('ArrowUp')
    expect(action().textContent).toBe('Close tab')
    expect(document.activeElement).toBe(byTest('ssh-close-leave'))
  })

  it('the overlay has no click-to-close; Escape clears; each choice does what it did before', async () => {
    ssh.pending = { sessionId: 's1', label: 'build box' }
    render()
    expectNoBackdropClose(byTest('ssh-close-dialog'), () => ssh.clear.mock.calls.length === 0)
    pressEscape()
    expect(ssh.clear).toHaveBeenCalledTimes(1)
    // Leave running (as it opens): Close tab leaves it running and closes the tab.
    click(action())
    expect(ssh.leaveRunningAndClose).toHaveBeenCalledWith('s1')
    expect(ssh.endRemoteAndClose).not.toHaveBeenCalled()
    // End session: the action ends it there and closes the tab.
    click(byTest('ssh-close-end'))
    await act(async () => { action().click() })
    expect(ssh.endRemoteAndClose).toHaveBeenCalledWith('s1')
    expect(ssh.leaveRunningAndClose).toHaveBeenCalledTimes(1)
    click(byTest('ssh-close-cancel')); expect(ssh.clear).toHaveBeenCalledTimes(2)
  })

  it('while it ends, the action says Ending and nothing takes a press', async () => {
    let done!: () => void
    ssh.endRemoteAndClose.mockImplementationOnce(() => new Promise<void>((r) => { done = r }))
    ssh.pending = { sessionId: 's1', label: 'build box' }
    render()
    click(byTest('ssh-close-end'))
    await act(async () => { action().click() })
    expect(action().textContent).toBe('Ending')
    expect((action() as HTMLButtonElement).disabled).toBe(true)
    expect((byTest('ssh-close-cancel') as HTMLButtonElement).disabled).toBe(true)
    expect(rows().every((r) => (r as HTMLButtonElement).disabled)).toBe(true)
    await act(async () => { done() })
    expect(action().textContent).toBe('End session')
  })
})
