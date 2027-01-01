// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): the window's one-shot mark for a start that can only attach (utils/attachOnly.ts).
 *
 * - a Re-attach on the Machines page and a press on a left-running card (the two launches that pass `keptOn`) mark the tab's next
 *   spawn; a launch with no `keptOn` never does;
 * - a Restart the user presses lets go of the mark (their own start launches), and only the start after a helper update the app's
 *   own try ran (RestartOptions.attachOnly) sets it;
 * - the spawn spends the mark once, and sends `attachOnly` only where the door takes it: a tab on another machine with the kept mark,
 *   not a Terminal only tab, not a sign-in tab of either kind.
 */
import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
const kill = vi.fn()
;(window as any).electronAPI = { pty: { kill, write: vi.fn() } }

const { useLaunchSessionAction } = await import('../../../src/renderer/hooks/useLaunchConfig')
const { restartSessionNow } = await import('../../../src/renderer/hooks/useRestartSession')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { clearSpawned } = await import('../../../src/renderer/ptyTracker')
const { markAttachOnly, forgetAttachOnly, takeAttachOnly, attachOnlyOption } = await import('../../../src/renderer/utils/attachOnly')

const sshCfg: any = {
  id: 'cfg-1', label: 'Pi', workingDirectory: '', color: '#fff', sessionType: 'ssh', provider: 'claude',
  sshConfig: { host: 'pi.local', port: 22, username: 'dev', remotePath: '~/work' },
}

/** The resume surfaces' path: the raw launch action, with the original id. Returns the id it made. */
function launchWith(config: any, opts: Record<string, unknown>): string {
  let id = ''
  function Harness() {
    const launch = useLaunchSessionAction()
    React.useEffect(() => { id = launch(config, opts) }, [])
    return null
  }
  const container = document.createElement('div')
  const root: Root = createRoot(container)
  act(() => { root.render(React.createElement(Harness)) })
  act(() => { root.unmount() })
  return id
}

beforeEach(() => {
  kill.mockClear()
  for (const id of ['det-1', 's-1']) { forgetAttachOnly(id); clearSpawned(id) }
  useSessionStore.setState({ sessions: [], activeSessionId: null } as never)
})

describe('the mark a start that brings a kept session back leaves', () => {
  it('a Re-attach or a card press (it passes keptOn) marks the tab\'s next spawn, once', () => {
    const id = launchWith(sshCfg, { sessionId: 'det-1', reconnect: true, keptOn: 'did-1' })
    expect(id).toBe('det-1')
    expect(takeAttachOnly('det-1')).toBe(true)
    // Spent by the spawn: the next one (a Restart's) is the user's own.
    expect(takeAttachOnly('det-1')).toBe(false)
  })

  it('a launch with no keptOn (a plain launch, a tmux entry\'s reattach) never marks', () => {
    launchWith(sshCfg, { sessionId: 'det-1', reconnect: true })
    expect(takeAttachOnly('det-1')).toBe(false)
  })

  it('a config that is not on another machine takes no kept mark, so it takes no flag either', () => {
    launchWith({ ...sshCfg, sessionType: 'local', sshConfig: undefined }, { sessionId: 'det-1', reconnect: true, keptOn: 'did-1' })
    expect(takeAttachOnly('det-1')).toBe(false)
  })
})

describe('a Restart', () => {
  const tab = () => ({ id: 's-1', label: 'Pi', workingDirectory: '/work', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', sshConfig: { host: 'pi.local' } }) as never
  const live = () => useSessionStore.getState().getSession('s-1')!

  it('the user\'s own Restart lets go of a mark no spawn spent: it launches', () => {
    useSessionStore.setState({ sessions: [tab()], activeSessionId: 's-1' } as never)
    markAttachOnly('s-1')
    expect(restartSessionNow(live())).toBe(true)
    expect(takeAttachOnly('s-1')).toBe(false)
  })

  it('the start after a helper update the app ran (attachOnly) marks the spawn that follows', () => {
    useSessionStore.setState({ sessions: [tab()], activeSessionId: 's-1' } as never)
    expect(restartSessionNow(live(), undefined, { attachOnly: true, keepPartner: true })).toBe(true)
    expect(takeAttachOnly('s-1')).toBe(true)
    // And a later Restart is the user's own again.
    expect(restartSessionNow(live())).toBe(true)
    expect(takeAttachOnly('s-1')).toBe(false)
  })

  it('a Restart that says attachOnly:false is the user\'s own too', () => {
    useSessionStore.setState({ sessions: [tab()], activeSessionId: 's-1' } as never)
    markAttachOnly('s-1')
    expect(restartSessionNow(live(), undefined, { attachOnly: false })).toBe(true)
    expect(takeAttachOnly('s-1')).toBe(false)
  })
})

describe('the spawn option, where the door takes it', () => {
  const kept = { keptOnMachine: true, shellOnly: false, signIn: false }
  it('is sent for a marked tab on another machine with the kept mark', () => {
    expect(attachOnlyOption(true, kept)).toEqual({ attachOnly: true })
  })
  it('is never sent without the mark', () => {
    expect(attachOnlyOption(false, kept)).toEqual({})
  })
  it('is never sent for a tab with no kept mark, a Terminal only tab or a sign-in tab', () => {
    expect(attachOnlyOption(true, { ...kept, keptOnMachine: false })).toEqual({})
    expect(attachOnlyOption(true, { ...kept, shellOnly: true })).toEqual({})
    expect(attachOnlyOption(true, { ...kept, signIn: true })).toEqual({})
  })
})

describe('the terminal view\'s spawn', () => {
  const src = (p: string) => require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../../..', p), 'utf8').replace(/\r\n/g, '\n') as string
  it('spends the mark in the one place the spawn is made, and spreads the option the door takes', () => {
    const view = src('src/renderer/components/TerminalView.tsx')
    expect(view.match(/takeAttachOnly\(sessionId\)/g)).toHaveLength(1)
    expect(view).toContain('...attachOnlyOption(attachOnlyMark, ')
  })
})
