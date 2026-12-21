// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): what the window does with main's two new words on a tab's helper update.
 *
 * - `waiting`: the update did not reach the tab's machine, and the tab waits for it on main's owner of the tries: the Updating helper
 *   notice is let go of (the tab's own reach words take over), the screen stays held back, and nothing is restarted;
 * - `updated` with `attachOnly`: the tab starts again by its own Restart, and that start can only attach (utils/attachOnly.ts), so a
 *   machine that comes back minutes later is never given a program the user did not see start. Without it, the Restart is as it was
 *   (the first round: the user's own start goes on). Retry after a failure is the user's own press and never carries it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const kill = vi.fn()
;(window as any).electronAPI = { pty: { kill, write: vi.fn() } }

const { helperUpdateNotice, HELPER_UPDATE_ORIGIN } = await import('../../../src/renderer/utils/helperUpdate')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { takeAttachOnly, forgetAttachOnly } = await import('../../../src/renderer/utils/attachOnly')
const { clearSpawned } = await import('../../../src/renderer/ptyTracker')

const tab = () => ({ id: 's-1', label: 'Pi', workingDirectory: '/work', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', sshConfig: { host: 'pi.lan' } }) as never

beforeEach(() => {
  kill.mockClear()
  forgetAttachOnly('s-1')
  clearSpawned('s-1')
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} } as never)
  useTabLinkStore.setState({ links: {} })
  useSessionStore.setState({ sessions: [tab()], activeSessionId: 's-1' } as never)
})

describe('main\'s `waiting`', () => {
  it('lets go of the Updating helper notice, keeps the screen held back, and restarts nothing', () => {
    helperUpdateNotice({ sessionId: 's-1', state: 'updating' })
    expect(usePasteHintStore.getState().held['s-1']?.origin).toBe(HELPER_UPDATE_ORIGIN)
    helperUpdateNotice({ sessionId: 's-1', state: 'waiting' })
    expect(usePasteHintStore.getState().held['s-1']?.origin).not.toBe(HELPER_UPDATE_ORIGIN)
    expect(useTabLinkStore.getState().links['s-1']).toBe('attaching')
    expect(kill).not.toHaveBeenCalled()
    expect(takeAttachOnly('s-1')).toBe(false)
  })
})

describe('main\'s `updated`', () => {
  it('with attachOnly: the tab starts again by its own Restart, and that start can only attach', () => {
    helperUpdateNotice({ sessionId: 's-1', state: 'updated', attachOnly: true })
    expect(kill).toHaveBeenCalledTimes(1)
    expect(takeAttachOnly('s-1')).toBe(true)
  })

  it('without it (the first round): the Restart is as it was, and launches where nothing is kept', () => {
    helperUpdateNotice({ sessionId: 's-1', state: 'updated' })
    expect(kill).toHaveBeenCalledTimes(1)
    expect(takeAttachOnly('s-1')).toBe(false)
  })

  it('a mark an earlier start left is let go of by the Restart the notice makes without it', () => {
    forgetAttachOnly('s-1')
    helperUpdateNotice({ sessionId: 's-1', state: 'updated', attachOnly: true })
    helperUpdateNotice({ sessionId: 's-1', state: 'updated' })
    expect(takeAttachOnly('s-1')).toBe(false)
  })
})

describe('Retry after a failure', () => {
  it('is the user\'s own press: its Restart never carries attachOnly', () => {
    helperUpdateNotice({ sessionId: 's-1', state: 'failed', unreachable: true })
    const notice = usePasteHintStore.getState().held['s-1']
    expect(notice?.action?.label).toBe('Retry')
    notice?.action?.run()
    expect(kill).toHaveBeenCalledTimes(1)
    expect(takeAttachOnly('s-1')).toBe(false)
  })
})
