// @vitest-environment jsdom
/**
 * The partner terminals of a session and their header.
 *
 * #86: the partner of an SSH session runs where the session runs: a plain
 * shell on the session's own host, its ssh block the session's own as a plain
 * connection (no post-connect command, no container runtime, persistence
 * off); main takes it to the config's remote folder there. A local session's
 * is a plain shell on this computer, in the session's folder. Main recognises
 * exactly what the pane sends as the session's partner (isPartnerSshOf).
 *
 * Command buttons v1 (approved 2026-12-11; ADR-040, PART 2.4): which terminal
 * am I in? The header answers it, with no sentence: the PARTNER logo, then
 * where it runs. A far tab (a session on another machine) has two partners,
 * and the header is the switch between them: the machine by its own name and
 * This computer, each a button with a dot (open: filled, data-s ok; not open:
 * off), the one in view pressed, pressing one not open opens it. A This
 * computer tab has its one, named This computer, which is no button. Then the
 * folder (the session's remote folder; the home folder for This computer's on
 * a far tab; the session's folder on a local tab), then the way back.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const views = vi.hoisted(() => ({ props: [] as Array<Record<string, unknown>>, mounts: [] as string[] }))
vi.mock('../../../src/renderer/components/TerminalView', async () => {
  const { useEffect } = await import('react')
  return {
    default: (p: Record<string, unknown>) => {
      views.props.push(p)
      // Each mount of a partner's terminal (a new key mounts it again).
      useEffect(() => { views.mounts.push(String(p.sessionId)) }, [])
      return null
    },
  }
})

const HOME = 'C:\\home\\user'
const homeDir = vi.fn(async () => HOME)
;(window as unknown as { electronAPI: unknown }).electronAPI = { appHomeDir: homeDir }

const { default: PartnerTerminalPane } = await import('../../../src/renderer/components/PartnerTerminalPane')
const { isPartnerSshOf } = await import('../../../src/shared/multi-spawn-rule')
const { _resetHomeFolderForTest } = await import('../../../src/renderer/utils/homeFolder')

const SSH = {
  host: 'build-box', port: 2222, username: 'dev', remotePath: '~/proj',
  postCommand: 'sudo docker exec -it app bash', runtime: { type: 'container' as const, container: 'app' },
  dockerContainer: 'app', detachable: true, hasPassword: true, remoteOs: 'unix' as const,
}
const local = { id: 's1', configId: 'cfg-local', createdAt: 7, sessionType: 'local' as const, workingDirectory: 'C:\\work\\app' }
const ssh = { id: 's1', configId: 'cfg-ssh', createdAt: 9, sessionType: 'ssh' as const, workingDirectory: '~/proj', sshConfig: SSH }

type Place = 'session' | 'here'
let container: HTMLDivElement
let root: Root
beforeEach(() => {
  views.props.length = 0
  views.mounts.length = 0
  homeDir.mockClear()
  _resetHomeFolderForTest()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

function render(session: Record<string, unknown>, opts: { inView?: Place | null; open?: Place[]; agentName?: string; isActive?: boolean } = {}) {
  const onShow = vi.fn()
  const onBack = vi.fn()
  const inView = opts.inView === undefined ? 'session' : opts.inView
  const open = opts.open ?? (inView ? [inView] : [])
  act(() => {
    root.render(<PartnerTerminalPane session={session as never} inView={inView} open={open} agentName={opts.agentName ?? 'Claude'} isActive={opts.isActive ?? true} onShow={onShow} onBack={onBack} />)
  })
  return { onShow, onBack }
}
const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const lastViewOf = (ptyId: string) => [...views.props].reverse().find((p) => p.sessionId === ptyId)
async function settle() { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

describe('the header of a far tab: the switch between its two partners', () => {
  it('the PARTNER logo, then two buttons: the machine by its own name and This computer', () => {
    render(ssh)
    expect(q('partner-switch-logo')!.textContent).toBe('Partner')
    expect(q('partner-switch-logo')!.hasAttribute('data-partner')).toBe(true)
    const machine = q('partner-switch-machine')!
    const here = q('partner-switch-this-computer')!
    expect(machine.tagName).toBe('BUTTON')
    expect(here.tagName).toBe('BUTTON')
    expect(machine.textContent).toBe('build-box')
    expect(here.textContent).toBe('This computer')
  })

  it('a dot per partner: filled (ok) when open, off when not; the one in view pressed', () => {
    render(ssh, { inView: 'session', open: ['session'] })
    expect(q('partner-switch-machine')!.getAttribute('data-s')).toBe('ok')
    expect(q('partner-switch-machine')!.getAttribute('aria-pressed')).toBe('true')
    expect(q('partner-switch-this-computer')!.getAttribute('data-s')).toBe('off')
    expect(q('partner-switch-this-computer')!.getAttribute('aria-pressed')).toBe('false')
    render(ssh, { inView: 'here', open: ['session', 'here'] })
    expect(q('partner-switch-machine')!.getAttribute('data-s')).toBe('ok')
    expect(q('partner-switch-machine')!.getAttribute('aria-pressed')).toBe('false')
    expect(q('partner-switch-this-computer')!.getAttribute('data-s')).toBe('ok')
    expect(q('partner-switch-this-computer')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('pressing a place shows it (one not open opens it)', () => {
    const { onShow } = render(ssh, { inView: 'session', open: ['session'] })
    act(() => { q('partner-switch-this-computer')!.click() })
    expect(onShow).toHaveBeenCalledWith('here')
    act(() => { q('partner-switch-machine')!.click() })
    expect(onShow).toHaveBeenCalledWith('session')
  })

  it('the folder: the session\'s remote folder for its machine\'s; the home folder for This computer\'s', async () => {
    render(ssh, { inView: 'session', open: ['session'] })
    expect(q('partner-folder')!.textContent).toBe('~/proj')
    expect(homeDir).not.toHaveBeenCalled() // asked only when shown
    render(ssh, { inView: 'here', open: ['session', 'here'] })
    await settle()
    expect(q('partner-folder')!.textContent).toBe(HOME)
    expect(homeDir).toHaveBeenCalledTimes(1)
    render(ssh, { inView: 'session', open: ['session', 'here'] })
    render(ssh, { inView: 'here', open: ['session', 'here'] })
    await settle()
    expect(homeDir).toHaveBeenCalledTimes(1) // asked once, kept
  })

  it('both partners stay mounted; only the one in view is shown and active', () => {
    render(ssh, { inView: 'here', open: ['session', 'here'] })
    const panes = [...container.querySelectorAll<HTMLElement>('[data-place]')]
    expect(panes.map((p) => p.dataset.place)).toEqual(['session', 'here'])
    expect(panes.map((p) => p.style.display)).toEqual(['none', 'flex'])
    expect(lastViewOf('s1-partner')!.isActive).toBe(false)
    expect(lastViewOf('s1-partner-here')!.isActive).toBe(true)
  })

  it('This computer\'s partner is a plain shell here: no ssh block, no folder (main starts it at home), the session\'s config', () => {
    render(ssh, { inView: 'here', open: ['here'] })
    const view = lastViewOf('s1-partner-here')!
    expect(view).toMatchObject({ sessionId: 's1-partner-here', configId: 'cfg-ssh', shellOnly: true })
    expect(view.ssh).toBeUndefined()
    expect(view.cwd).toBeUndefined()
    expect(lastViewOf('s1-partner')).toBeUndefined() // not opened: not mounted
  })

  it('the session\'s machine\'s partner connects to the session\'s own host as a plain connection (#86)', () => {
    render(ssh)
    const view = lastViewOf('s1-partner')!
    expect(view).toMatchObject({ sessionId: 's1-partner', configId: 'cfg-ssh', shellOnly: true })
    expect(view.cwd).toBeUndefined()
    expect(view.ssh).toEqual({ host: 'build-box', port: 2222, username: 'dev', remotePath: '~/proj', hasPassword: true, remoteOs: 'unix', detachable: false })
    // What each pane's TerminalView sends: its ssh prop plus the reconnect flag
    // it adds from the tab's own history (a partner has none).
    expect(isPartnerSshOf({ ...SSH, reconnect: true }, { ...(view.ssh as object), reconnect: false })).toBe(true)
  })

  it('the machine\'s name is the user\'s text made safe: no control or bidi characters reach the header', () => {
    render({ ...ssh, sshConfig: { ...SSH, host: 'odd' + String.fromCharCode(0x202e) + 'xob' + String.fromCharCode(27) + '[2J' } })
    const name = q('partner-switch-machine')!.textContent ?? ''
    expect(name).not.toMatch(new RegExp('[\\x00-\\x1f' + String.fromCharCode(0x202e) + ']'))
    expect(name).toContain('odd')
  })
})

describe('the header of a This computer tab', () => {
  it('one part, This computer, which is no button; the session\'s folder', () => {
    render(local)
    const here = q('partner-switch-this-computer')!
    expect(here.tagName).not.toBe('BUTTON')
    expect(here.textContent).toBe('This computer')
    expect(here.getAttribute('data-s')).toBe('ok')
    // The approved mockup names this part cb-partner-switch-local in both
    // forms: a button on a far tab, a span on a This computer tab.
    expect(here.getAttribute('data-ux-id')).toBe('cb-partner-switch-local')
    expect(q('partner-switch-machine')).toBeNull()
    expect(q('partner-folder')!.textContent).toBe('C:\\work\\app')
  })

  it('its partner is a plain shell on this computer, in the session\'s folder', () => {
    render(local)
    const view = lastViewOf('s1-partner')!
    expect(view).toMatchObject({ sessionId: 's1-partner', configId: 'cfg-local', cwd: 'C:\\work\\app', shellOnly: true, isActive: true })
    expect(view.ssh).toBeUndefined()
  })

  it('a place only a far tab has is never mounted on a This computer tab', () => {
    render(local, { inView: 'session', open: ['session', 'here'] })
    expect(lastViewOf('s1-partner-here')).toBeUndefined()
  })

  it('an SSH tab with no ssh block gets what it always got: one partner on this computer, at home', async () => {
    render({ ...ssh, sshConfig: undefined })
    await settle()
    expect(q('partner-switch-machine')).toBeNull()
    expect(q('partner-switch-this-computer')!.tagName).not.toBe('BUTTON')
    const view = lastViewOf('s1-partner')!
    expect(view.ssh).toBeUndefined()
    expect(view.cwd).toBeUndefined()
    expect(q('partner-folder')!.textContent).toBe(HOME)
  })
})

describe('the approved mockup\'s names (data-ux-id), where the header has them', () => {
  it('the group, its two buttons, the folder, the back button and the header', () => {
    render(ssh, { inView: 'here', open: ['session', 'here'] })
    const ux = (id: string) => container.querySelector(`[data-ux-id="${id}"]`) as HTMLElement | null
    expect(ux('cb-partner-header')).not.toBeNull()
    expect(ux('cb-partner-switch')!.getAttribute('role')).toBe('group')
    expect(ux('cb-partner-switch-remote')!.textContent).toBe('build-box')
    expect(ux('cb-partner-switch-local')!.textContent).toBe('This computer')
    expect(ux('cb-partner-folder')).not.toBeNull()
    expect(ux('cb-partner-back')).not.toBeNull()
    // Each partner's terminal, by the place it is on.
    expect(ux('cb-partner-terminal-remote')!.getAttribute('data-place')).toBe('session')
    expect(ux('cb-partner-terminal-local')!.getAttribute('data-place')).toBe('here')
  })
})

describe('no sentence, and the way back', () => {
  it('the header says no sentence: its words are the logo, the places, the folder and the agent', () => {
    render(ssh, { inView: 'here', open: ['session', 'here'] })
    const head = q('partner-header')!
    expect(q('partner-strip-note')).toBeNull()
    expect(head.textContent).not.toMatch(/plain shell|not Claude|this PC/)
    render(local)
    expect(q('partner-header')!.textContent).toBe('PartnerThis computerC:\\work\\appClaude')
  })

  it('the back button names the tab\'s own assistant; its title is Back to it', () => {
    const { onBack } = render(local, { agentName: 'Helper', isActive: false })
    const back = q('partner-back')!
    expect(back.textContent).toBe('Helper')
    expect(back.getAttribute('title')).toBe('Back to Helper')
    act(() => { back.click() })
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(lastViewOf('s1-partner')!.isActive).toBe(false)
  })

  // The session record is replaced on every statusline tick; a new ssh block
  // each render would make the partner's terminal drop and take again its
  // subscriptions keyed on it.
  it('the ssh block it hands its terminal keeps its identity while the session\'s block is the same', () => {
    render(ssh)
    const first = lastViewOf('s1-partner')!.ssh
    render({ ...ssh, contextPercent: 41 })
    expect(lastViewOf('s1-partner')!.ssh).toBe(first)
    render({ ...ssh, sshConfig: { ...SSH, host: 'new-box' } })
    const moved = lastViewOf('s1-partner')!.ssh
    expect(moved).not.toBe(first)
    expect((moved as { host: string }).host).toBe('new-box')
  })
})

describe('each partner\'s terminal mounted again on its own (ADR-040)', () => {
  it('by its own count alone; with the tab too; never by a statusline tick', () => {
    const both = { inView: 'session' as const, open: ['session', 'here'] as Place[] }
    render(ssh, both)
    expect(views.mounts.sort()).toEqual(['s1-partner', 's1-partner-here'])
    render({ ...ssh, contextPercent: 41 }, both)
    expect(views.mounts).toHaveLength(2)
    render({ ...ssh, partnerGeneration: 1 }, both)
    expect(views.mounts.slice(2)).toEqual(['s1-partner'])
    render({ ...ssh, partnerGeneration: 1, herePartnerGeneration: 1 }, both)
    expect(views.mounts.slice(3)).toEqual(['s1-partner-here'])
    render({ ...ssh, partnerGeneration: 1, herePartnerGeneration: 1, contextPercent: 42 }, both)
    expect(views.mounts).toHaveLength(4)
    render({ ...ssh, partnerGeneration: 1, herePartnerGeneration: 1, createdAt: 10 }, both)
    expect(views.mounts.slice(4).sort()).toEqual(['s1-partner', 's1-partner-here'])
  })
})
