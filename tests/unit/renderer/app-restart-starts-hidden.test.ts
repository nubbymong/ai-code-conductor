// @vitest-environment jsdom
/**
 * #877: a tab the app itself starts again starts whether it is shown or not.
 *
 * A tab's view builds its terminal and starts only once its pane has a size, and a tab that is not the one shown has none (App gives it display:
 * none). The restart the app makes after a machine's helper was updated mounts a new view, so it waited there until the user clicked the tab. The
 * restart itself now asks for the start (useStartNowStore), and App lays the tab out behind the shown one while the new view waits. A tab that
 * would ask the user something keeps waiting for its click.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import '../../helpers/window-providers'

const kill = vi.fn()
;(window as unknown as { electronAPI: unknown }).electronAPI = { pty: { kill, write: vi.fn() } }

const { helperUpdateNotice } = await import('../../../src/renderer/utils/helperUpdate')
const { restartSessionNow } = await import('../../../src/renderer/hooks/useRestartSession')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useStartNowStore, useTerminalSizeWaitStore, tabStartsNow } = await import('../../../src/renderer/components/terminal/coveredPane')

const front = { id: 'front', label: 'Front', workingDirectory: '/w', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude' }
const far = { id: 'far', label: 'Far', workingDirectory: '/w', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', sshConfig: { host: 'box', port: 22, username: 'me' } }
const session = (id: string) => useSessionStore.getState().getSession(id)!

/** The tab's new view waits for a size, as it does while its tab is hidden: whether App would lay the tab out behind the shown one. */
function laidOutBehind(id: string): boolean {
  useTerminalSizeWaitStore.getState().set(id, true)
  return tabStartsNow(id, false, useStartNowStore.getState().ids, useTerminalSizeWaitStore.getState().waiting)
}

/** What the restore run did for the tab: asked for it, and its first view fitted, which took the ask away. */
function startedByTheRestoreRun(id: string): void {
  useStartNowStore.getState().start([id])
  useTerminalSizeWaitStore.getState().set(id, true)
  useTerminalSizeWaitStore.getState().set(id, false)
}

beforeEach(() => {
  kill.mockClear()
  useStartNowStore.setState({ ids: {} })
  useTerminalSizeWaitStore.setState({ waiting: {} })
  useAccountGateStore.setState({ queue: [], notNowIds: [], askAgainIds: [], predetermined: [] })
  useAccountProfilesStore.setState({ profiles: [] } as never)
  useSessionStore.setState({ sessions: [front, far] as never, activeSessionId: 'front' })
})

describe('a tab of another machine that is not shown, after its helper was updated', () => {
  it.each([
    ['updated', { state: 'updated' as const }],
    ['updated, attaching only', { state: 'updated' as const, attachOnly: true as const }],
    ['again (the machine had no session to attach to)', { state: 'again' as const }],
  ])('%s: the new view is laid out behind the shown tab and starts, though the restore run\'s ask went with the first view', (_name, word) => {
    startedByTheRestoreRun('far')
    expect(useStartNowStore.getState().ids).toEqual({})
    helperUpdateNotice({ sessionId: 'far', ...word })
    expect(kill).toHaveBeenCalledTimes(1)
    expect(laidOutBehind('far')).toBe(true)
  })

  it('and any restart the app makes, not only that one: a lost terminal, a program that was updated', () => {
    expect(restartSessionNow(session('far'), undefined, { keepPartner: true })).toBe(true)
    expect(laidOutBehind('far')).toBe(true)
  })

  it('a tab whose restart would ask the user for an account waits for its click', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1' }, { id: 'p2' }] } as never)
    useSessionStore.setState({ sessions: [front, { ...far, id: 'local', sessionType: 'local', sshConfig: undefined, remoteVia: undefined }] as never, activeSessionId: 'front' })
    useAccountGateStore.setState({ notNowIds: ['local'] })
    restartSessionNow(session('local'), undefined, { keepPartner: true })
    expect(useStartNowStore.getState().ids).toEqual({})
  })

  it('a tab closed meanwhile is not started again', () => {
    useSessionStore.setState({ sessions: [front] as never })
    helperUpdateNotice({ sessionId: 'far', state: 'updated' })
    expect(kill).not.toHaveBeenCalled()
    expect(useStartNowStore.getState().ids).toEqual({})
  })
})

describe('App lays a tab that starts now out whatever is in front of its terminal', () => {
  it('its partner terminal too, the shown tab as well as a hidden one: the session\'s own view is the one that waits', () => {
    const app = readFileSync(join(process.cwd(), 'src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(app).toContain('const mainStartsBehind = sizeWaits[session.id] === true && (startNow[session.id] === true || (altPaneShowing && !isShowingPartner))')
  })
})
