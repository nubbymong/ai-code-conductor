// @vitest-environment jsdom
/**
 * The words a tab kept by the session helper gets (plan 2.1.3-beta.19 section
 * 1.2): the close question, the persistence chip and the header's connection
 * pill name the helper, not tmux; a tmux tab's keep their words.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const ssh = vi.hoisted(() => ({
  pending: null as null | { sessionId: string; label: string; host?: string; helper?: boolean },
  clear: () => {},
}))
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({
  useSshCloseStore: (sel: (s: { pending: typeof ssh.pending; clear: () => void }) => unknown) => sel({ pending: ssh.pending, clear: ssh.clear }),
  endRemoteAndClose: async () => {},
  leaveRunningAndClose: () => {},
}))

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))

const { default: SshCloseDialog } = await import('../../../src/renderer/components/SshCloseDialog')
const { TransportBadge, PERSISTENT_TITLE, throughHelperTitle } = await import('../../../src/renderer/components/sidebar/Badges')
const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
import type { Session } from '../../../src/renderer/stores/sessionStore'

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

// 2.1.3-beta.34 lane ND (the approved "Notices and dialogs" mockup v1,
// dlg-close): the close question is the same few words for a tab the session
// helper keeps and a tmux tab, naming neither: the two choices say what each
// does there (Leave running, reattach later; End session, stops it there).
describe('the close question', () => {
  const words = () => [...container.querySelectorAll('[role="radio"]')].map((r) => (r.textContent ?? '').replace(/\s+/g, ' '))
  it('for a kept tab: the two choices, and neither the helper nor tmux', () => {
    ssh.pending = { sessionId: 'kept-1', label: 'Pi', host: 'dev@pi.lan', helper: true }
    act(() => { root.render(<SshCloseDialog />) })
    expect(words()).toEqual(['Leave runningreattach later', 'End sessionstops it there'])
    const text = container.textContent ?? ''
    expect(text).not.toContain('tmux')
    expect(text).not.toContain('session helper')
    expect(container.querySelector('[data-testid="ssh-close-body"]')).toBeNull()
  })
  it('in the mockup\'s 380 px panel, with its two buttons', () => {
    ssh.pending = { sessionId: 'kept-1', label: 'Pi', host: 'dev@pi.lan', helper: true }
    act(() => { root.render(<SshCloseDialog />) })
    const panel = container.querySelector('[role="dialog"]')
    expect(panel?.className).toContain('w-[380px]')
    expect(panel?.className).not.toContain('w-[480px]')
    expect([...panel!.querySelectorAll('button:not([role="radio"])')].map((b) => b.textContent)).toEqual(['Cancel', 'Close tab'])
  })
  it('for a tmux tab: the same words', () => {
    ssh.pending = { sessionId: 'tmux-1', label: 'Pi', host: 'dev@pi.lan' }
    act(() => { root.render(<SshCloseDialog />) })
    expect(words()).toEqual(['Leave runningreattach later', 'End sessionstops it there'])
    expect(container.textContent).not.toContain('tmux')
    expect(container.textContent).not.toContain('session helper')
  })
})

describe('the persistence chip', () => {
  it('names the helper for a kept tab, and tmux for any other persistent one', () => {
    act(() => { root.render(<><TransportBadge kind="persistent" keeper="helper" /><TransportBadge kind="persistent" /></>) })
    const titles = [...container.querySelectorAll('[data-testid="ssh-persistent-badge"]')].map((b) => b.getAttribute('title'))
    expect(titles[0]).toContain('kept by the session helper on its machine until you end it')
    expect(titles[1]).toContain('tmux')
  })

  // planning #489's review (MINOR): a config whose tab goes through the helper not kept.
  it('says not kept, and never kept, tmux or reattaches, for a config whose sessions its machine does not keep', () => {
    act(() => { root.render(<TransportBadge kind="persistent" keeper="notKept" />) })
    const title = container.querySelector('[data-testid="ssh-persistent-badge"]')?.getAttribute('title') ?? ''
    expect(title).toBe(PERSISTENT_TITLE.notKept)
    expect(title).toContain('not kept on its machine (no re-attach')
    expect(title).toContain('its next start carries on with its conversation')
    expect(title).not.toMatch(/tmux|reattaches|until you end it|\u2014/)
  })
})

describe("the header's connection pill", () => {
  const sshTab = (over: Partial<Session>): Session => ({
    id: 'kept-h', label: 'Pi', workingDirectory: '~/work', model: 'sonnet', color: '#ff0000', status: 'idle',
    createdAt: 0, sessionType: 'ssh', configId: 'cfg-pi', provider: 'claude',
    sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' },
    ...over,
  }) as Session
  const pill = () => container.querySelector('[data-testid="ssh-connection-pill"]')
  beforeEach(() => {
    // The header's auth pills read this on mount; answer it so it never errors.
    ;(globalThis as any).window.electronAPI = {
      accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) },
    }
  })

  it("for a kept tab reads SSH-Persistent and carries the Saved badge's helper title, not tmux", () => {
    act(() => { root.render(<SessionHeader session={sshTab({ remoteVia: 'helper' })} />) })
    // Lane V3 (the approved mockup v8): the group says SSH-Persistent by its
    // green link mark, and to a reader by its name.
    expect(pill()?.getAttribute('aria-label')).toBe('SSH-Persistent')
    expect(pill()?.querySelector('[data-conn]')?.getAttribute('data-conn')).toBe('pssh')
    // The machine by its name (its host until the machines are read), the address on hover.
    expect(pill()?.querySelector('[data-testid="ssh-machine"]')?.textContent).toBe('pi.lan')
    expect(pill()?.querySelector('[data-testid="ssh-machine"]')?.getAttribute('title')).toContain('dev@pi.lan')
    const title = pill()?.getAttribute('title') ?? ''
    expect(title).toContain('kept by the session helper on its machine until you end it')
    expect(title).toContain('a dropped connection or a quit reattaches')
    expect(title).toBe(PERSISTENT_TITLE.helper)
    expect(title).not.toContain('tmux')
    expect(title).not.toContain('ends it and')
    expect(container.querySelector('[data-testid="ssh-persistent-pill"]')).not.toBeNull()
  })

  // planning #489's review (MINOR): a tab through the helper that is held by
  // a connection kept open for it, or not kept, says so; the pill of one
  // that is neither keeps its words.
  describe('through the helper', () => {
    const through = async (session: Session): Promise<string> => {
      ;(globalThis as any).window.electronAPI = {
        accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) },
        ssh: { onFlowState: () => () => {}, getState: vi.fn(async () => ({ state: 'through-helper' })) },
      }
      await act(async () => { root.render(<SessionHeader session={session} />) })
      await act(async () => { await Promise.resolve() })
      expect(pill()?.getAttribute('aria-label')).toBe('SSH')
      return pill()?.getAttribute('title') ?? ''
    }
    it('an SSH Persistent tab its machine does not keep, held by a connection: not kept, ends with that connection', async () => {
      const title = await through(sshTab({ remoteAnchored: true, remoteNotKept: true }))
      expect(title).toContain('SSH Persistent, but not kept on its machine, which ends your processes when you log out (no re-attach)')
      expect(title).toContain('it ends with that connection, when you close the tab or when you quit')
      expect(title).toContain('its next start carries on with its conversation')
      expect(title).not.toContain('comes back within two minutes')
    })
    it('a Codex one there whose machine gave the Check no answer: not kept, a dropped connection still comes back', async () => {
      const title = await through(sshTab({ remoteNotKept: true }))
      expect(title).toContain('SSH Persistent, but not kept on its machine (no re-attach')
      expect(title).toContain('a dropped connection comes back within two minutes')
      expect(title).toContain('closing the tab or quitting ends it')
    })
    it('a tab whose Connection is SSH, held by a connection: a lost connection ends it', async () => {
      const title = await through(sshTab({ remoteAnchored: true }))
      expect(title).toContain('held by a connection kept open for it, because its machine ends your processes when you log out: a lost connection ends it')
      expect(title).not.toContain('comes back within two minutes')
      expect(title).not.toContain('SSH Persistent')
    })
    it('neither: as before', async () => {
      const title = await through(sshTab({}))
      expect(title).toBe('Remote session over SSH through the session helper on its machine: a dropped connection comes back within two minutes with what you missed; closing the tab ends it.')
      expect(title).toBe(throughHelperTitle({ anchored: false, notKept: false }))
    })
  })

  it('for a tmux tab keeps the tmux title, and a plain SSH tab keeps SSH', () => {
    act(() => { root.render(<SessionHeader session={sshTab({ sshTmuxPersistent: true })} />) })
    // Lane V3 (the approved mockup v8): the group says SSH-Persistent by its
    // green link mark, and to a reader by its name.
    expect(pill()?.getAttribute('aria-label')).toBe('SSH-Persistent')
    expect(pill()?.querySelector('[data-conn]')?.getAttribute('data-conn')).toBe('pssh')
    expect(pill()?.getAttribute('title')).toContain('runs inside tmux')
    expect(pill()?.getAttribute('title')).not.toContain('session helper')
    act(() => { root.render(<SessionHeader session={sshTab({})} />) })
    expect(pill()?.getAttribute('aria-label')).toBe('SSH')
    expect(pill()?.getAttribute('title')).toContain('a dropped connection ends it')
  })
})
