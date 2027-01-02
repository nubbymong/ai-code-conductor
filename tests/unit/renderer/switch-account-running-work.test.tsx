// @vitest-environment jsdom
// Before a Switch account ends running work: while a tab's turn runs, or its
// assistant keeps background work running, the app asks first (Wait for it,
// Switch now, Cancel), then the switch's own question. A wait holds the switch
// until the work has ended, ends with Cancel or with the tab, and the card's
// menu says Switch waiting meanwhile. Both assistants, here and on another
// machine.
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({ sign: { kind: 'live', working: false, background: 0, screen: true } as Record<string, unknown>, real: false }))
vi.mock('../../../src/renderer/lib/sessionSign', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/renderer/lib/sessionSign')>()
  // What runs in the tab is `h.sign`, or the app's own read of the tab's screen (`h.real`).
  return { ...actual, readSign: (...a: Parameters<typeof actual.readSign>) => (h.real ? actual.readSign(...a) : h.sign) }
})
vi.mock('../../../src/renderer/hooks/useThroughHelper', () => ({ useThroughHelper: () => true }))

const kill = vi.fn()
;(window as any).electronAPI = {
  ...((window as any).electronAPI ?? {}),
  session: { save: vi.fn(async () => true) },
  pty: { kill },
  machines: { remote: { endTab: vi.fn(async () => ({ ok: true })) } },
}

const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useSwitchAccount, useSwitchChoiceStore, answerSwitchChoice, answerSwitchWork, cancelSwitchWait, switchHelperTabAfterWork, switchClaudeTabBack } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { openSwitchMenu, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { default: SessionContextMenu, sessionMenu } = await import('../../../src/renderer/components/sidebar/SessionContextMenu')
const { switchAccountItems } = await import('../../../src/renderer/utils/switchAccountItems')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const claudeScreens = await import('../shared/claude-screens')
const codexScreens = await import('./codex-composer-screens')
import type { Session } from '../../../src/renderer/stores/sessionStore'

const KINDS = [
  { name: 'Claude Code here', provider: 'claude', ssh: false },
  { name: 'Codex here', provider: 'codex', ssh: false },
  { name: 'Claude Code on another machine', provider: 'claude', ssh: true },
  { name: 'Codex on another machine', provider: 'codex', ssh: true },
] as const
type Kind = (typeof KINDS)[number]

const tab = (k: Kind): Session => ({
  id: 's1', label: 's1', workingDirectory: 'C:/work', model: '', color: '#89b4fa', status: 'idle', createdAt: 1, provider: k.provider,
  sessionType: k.ssh ? 'ssh' : 'local',
  ...(k.ssh ? { sshConfig: { host: 'build-box', port: 22, username: 'dev', remotePath: '~' } } : {}),
  ...(k.provider === 'codex' ? { providerAccountId: 'a1' } : { profileId: 'p1' }),
}) as Session
const nextAccount = (k: Kind) => (k.provider === 'codex' ? 'a2' : 'p2')
const accountOf = () => {
  const s = useSessionStore.getState().getSession('s1')
  return s?.provider === 'codex' ? s?.providerAccountId : s?.profileId
}

let root: Root
let el: HTMLElement
let switchTo: (id: string, next: string) => void

function Driver({ k }: { k: Kind }) {
  const session = useSessionStore((s) => s.sessions.find((x) => x.id === 's1'))
  switchTo = useSwitchAccount(session)
  return React.createElement(SwitchAccountTabHost, { sessionId: 's1', shown: true, key: k.name })
}

async function start(k: Kind): Promise<void> {
  useSessionStore.setState({ sessions: [tab(k)], activeSessionId: 's1' } as never)
  await act(async () => { root.render(app(React.createElement(Driver, { k }))) })
}
/** As the app mounts them: the tab's host, and the window's one list. */
const app = (...of: React.ReactNode[]) => React.createElement(React.Fragment, null, ...of, React.createElement(SwitchMenuHost, { notice: null, key: 'list' }))
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
const press = async (k: Kind) => { await act(async () => { switchTo('s1', nextAccount(k)) }); await flush() }
const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
/** A press, past the moment presses are ignored for after what is under it changed. */
const click = async (id: string) => { vi.setSystemTime(Date.now() + 500); await act(async () => { byTest(id)!.click() }); await flush() }
/** The one panel's answer about running work: its own buttons, or, where it asks about the conversation too, when to switch and then Carry conversation. */
const answerWork = async (choice: 'wait' | 'now') => {
  if (!byTest('switch-when')) { await click(`switch-ask-${choice}`); return }
  await click(`switch-when-${choice}`)
  await click('switch-ask-carry')
}
/** Whether the panel asks about the conversation too (a Claude Code tab that has started, on another machine). */
const asksBoth = (k: Kind) => k.ssh && k.provider === 'claude'
const buttons = () => [...byTest('switch-ask')!.querySelectorAll('button')].map((b) => b.textContent)
const BOTH = ['Wait for it', 'Switch now', 'Cancel', 'New conversation', 'Carry conversation']
const WORK_ONLY = ['Cancel', 'Wait for it', 'Switch now']
/** A tab on another machine asks its own question after the work one: carry, or new. */
const answerCarry = async () => { if (useSwitchChoiceStore.getState().request) { await act(async () => { answerSwitchChoice('carry') }); await flush() } }
const work = (working: boolean, background = 0) => { h.sign = { kind: 'live', working, background, screen: true } }

const G = String.fromCharCode(0x203a)
const rows = (...text: string[]) => text.map((t) => ({ text: t, typed: t }))
const CODEX_APPROVAL = rows(`${G} remove the stale file`, '', '  Would you like to run the following command?', '', '  $ rm stale.txt', '',
  `${G} 1. Yes, proceed (y)`, '  2. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm or esc to cancel')
// Each assistant's screens, by its id: at work, asking, at rest.
const SCREENS = {
  'claude': { busy: claudeScreens.BUSY, asks: claudeScreens.TOOL_QUESTION, atRest: claudeScreens.READY },
  'codex': { busy: codexScreens.WORKING_NOW, asks: CODEX_APPROVAL, atRest: codexScreens.READY },
}

beforeEach(() => {
  vi.useFakeTimers()
  kill.mockClear()
  work(false)
  h.real = false
  useTabLinkStore.setState({ links: {} } as never)
  useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'One', isPrimary: true, accountEmail: '' }, { id: 'p2', name: 'Two', accountEmail: '' }] } as never)
  useProviderAccountsStore.setState({ snapshot: { registry: { mode: 'ready' }, providers: [], identities: [], accounts: ['a1', 'a2'].map((id) => ({ id, providerId: 'codex', lifecycle: 'active', operationalState: 'ready', label: id })) } } as never)
  el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
})
afterEach(async () => {
  cancelSwitchWait('s1')
  useSwitchChoiceStore.setState({ request: null, work: null })
  useSwitchMenuStore.getState().close()
  await act(async () => { root.unmount() })
  el.remove()
  vi.useRealTimers()
})

for (const k of KINDS) {
  describe(`${k.name}: Switch account while work runs`, () => {
    it('a turn at work: asks first, with its state, and nothing is ended; Switch now switches', async () => {
      await start(k)
      work(true)
      await press(k)
      expect(byTest('switch-ask-work-line')!.textContent).toBe('Work is still running')
      expect(buttons()).toEqual(asksBoth(k) ? BOTH : WORK_ONLY)
      expect(document.activeElement).toBe(byTest(asksBoth(k) ? 'switch-ask-carry' : 'switch-ask-wait'))
      expect(kill).not.toHaveBeenCalled()
      expect(useSwitchChoiceStore.getState().request).toBeNull()
      await answerWork('now')
      await answerCarry()
      expect(accountOf()).toBe(nextAccount(k))
      expect(kill).toHaveBeenCalledWith('s1', 'restart')
    })

    it('background work: asks first, and Cancel changes nothing', async () => {
      await start(k)
      work(false, 2)
      await press(k)
      expect(byTest('switch-ask-work-tasks')!.textContent).toBe('2 background tasks')
      await click('switch-ask-cancel')
      expect(byTest('switch-ask-work')).toBeNull()
      expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
      // The work ends: Cancel left nothing that would switch then.
      work(false)
      await flush(20_000)
      expect(kill).not.toHaveBeenCalled()
      expect(accountOf()).toBe(k.provider === 'codex' ? 'a1' : 'p1')
    })

    it('nothing at work: no question', async () => {
      await start(k)
      await press(k)
      expect(byTest('switch-ask-work')).toBeNull()
      await answerCarry()
      expect(accountOf()).toBe(nextAccount(k))
    })

    it('Wait for it: the switch is held until the work has ended', async () => {
      await start(k)
      work(true)
      await press(k)
      await answerWork('wait')
      expect(useSwitchChoiceStore.getState().waiting.s1).toBe(nextAccount(k))
      await flush(10_000)
      expect(kill).not.toHaveBeenCalled()
      work(false)
      await flush(3000)
      expect(kill).not.toHaveBeenCalled()
      await flush(3000)
      await answerCarry()
      expect(accountOf()).toBe(nextAccount(k))
      expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
    })

    it('Wait for it, then Cancel: nothing switches when the work ends', async () => {
      await start(k)
      work(true)
      await press(k)
      await answerWork('wait')
      await act(async () => { cancelSwitchWait('s1') })
      work(false)
      await flush(20_000)
      expect(kill).not.toHaveBeenCalled()
      expect(accountOf()).toBe(k.provider === 'codex' ? 'a1' : 'p1')
    })

    it('Wait for it, then the tab is closed: the wait ends with it', async () => {
      await start(k)
      work(true)
      await press(k)
      await answerWork('wait')
      await act(async () => { useSessionStore.getState().removeSession('s1') })
      work(false)
      await flush(20_000)
      expect(kill).not.toHaveBeenCalled()
      expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
    })
  })
}

describe('other ways a switch comes to run', () => {
  const k = KINDS[2]

  const otherTab = () => ({ ...tab(KINDS[0]), id: 'another' })
  const askOfAnother = async () => {
    await act(async () => {
      useSessionStore.setState((s) => ({ sessions: [...s.sessions, otherTab()] }) as never)
      useSwitchChoiceStore.getState().ask({ sessionId: 'another', proceed: () => {} })
    })
  }

  // Only where going on would ask: its question and another's have one place.
  it('a wait with a conversation still to ask about holds while another tab\'s switch question is up', async () => {
    ;(window as any).electronAPI.logsdb = { getResumeTarget: async () => null }
    try {
      await start(KINDS[0])
      work(true)
      await press(KINDS[0])
      await answerWork('wait')
      work(false)
      await askOfAnother()
      await flush(20_000)
      expect(kill).not.toHaveBeenCalled()
      expect(useSwitchChoiceStore.getState().waitingFor.s1).toBe('switch')
      await act(async () => { useSwitchChoiceStore.getState().clear() })
      await flush(3000)
      expect(accountOf()).toBe('p2')
    } finally {
      delete (window as any).electronAPI.logsdb
    }
  })

  for (const quiet of [KINDS[1], KINDS[2]]) {
    it(`${quiet.name}: a wait that asks nothing more goes while another tab's question is up`, async () => {
      await start(quiet)
      work(true)
      await press(quiet)
      await answerWork('wait')
      work(false)
      await askOfAnother()
      await flush(20_000)
      expect(accountOf()).toBe(nextAccount(quiet))
      expect(useSwitchChoiceStore.getState().request?.sessionId).toBe('another')
    })
  }

  // Such a wait was never asked about the conversation: going at once asks,
  // at the card or in the list it was pressed in.
  for (const from of ['card', 'list'] as const) {
    it(`Switch now of a wait that has still to ask, from the ${from}: the question comes up there`, async () => {
      await start(k)
      await askOfAnother()
      work(true)
      await press(k)
      expect(useSwitchChoiceStore.getState().waiting.s1).toBe(nextAccount(k))
      if (from === 'card') {
        const card = React.createElement(SessionContextMenu, { key: 'card', x: 10, y: 10, session: useSessionStore.getState().getSession('s1')!, hasGroup: false, onDismiss: () => {}, onRename: () => {}, onRemoveFromGroup: () => {}, onClose: () => {} })
        await act(async () => { root.render(app(React.createElement(Driver, { k }), card)) })
        await click('session-ctx-switch-now')
      } else {
        // The list at the card of a tab that is not shown: no host of its own
        // would bring a closed list back for the question.
        await act(async () => { root.render(app()) })
        await act(async () => { openSwitchMenu('s1', 'card', el, false) })
        await flush()
        await click('switch-wait-now')
      }
      expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
      expect(useSwitchChoiceStore.getState().request?.sessionId).toBe('s1')
      expect(useSwitchMenuStore.getState().open).toMatchObject({ sessionId: 's1', from: 'card' })
      expect(byTest('switch-ask')).not.toBeNull()
      expect(kill).not.toHaveBeenCalled()
    })
  }

  /** The tab's host and switch hook, in a tab that is not the one shown. */
  function Hidden() {
    switchTo = useSwitchAccount(useSessionStore((s) => s.sessions.find((x) => x.id === 's1')))
    return React.createElement(SwitchAccountTabHost, { sessionId: 's1', shown: false })
  }

  // A Claude Code tab here on a conversation asks about it only once main has answered, and a tab that is not
  // shown brings no list up of its own for the question.
  for (const from of ['card', 'list'] as const) {
    it(`Switch now of a hidden tab's wait whose conversation has still to be read, from the ${from}: the question comes up there`, async () => {
      ;(window as any).electronAPI.logsdb = { getResumeTarget: async () => ({ uuid: 'u1' }) }
      try {
        await start(KINDS[0])
        const hidden = React.createElement(TabOnScreen, { key: 'tab', shown: false, children: React.createElement(Hidden) })
        await act(async () => { root.render(app(hidden)) })
        await askOfAnother()
        work(true)
        await press(KINDS[0])
        expect(useSwitchChoiceStore.getState().waiting.s1).toBe('p2')
        if (from === 'card') {
          const card = React.createElement(SessionContextMenu, { key: 'card', x: 10, y: 10, session: useSessionStore.getState().getSession('s1')!, hasGroup: false, onDismiss: () => {}, onRename: () => {}, onRemoveFromGroup: () => {}, onClose: () => {} })
          await act(async () => { root.render(app(hidden, card)) })
          await click('session-ctx-switch-now')
        } else {
          await act(async () => { openSwitchMenu('s1', 'card', el, false) })
          await flush()
          await click('switch-wait-now')
        }
        await flush()
        expect(useSwitchChoiceStore.getState().request?.sessionId).toBe('s1')
        expect(useSwitchMenuStore.getState().open).toMatchObject({ sessionId: 's1', from: 'card' })
        expect(byTest('switch-ask')).not.toBeNull()
        expect(accountOf()).toBe('p1')
        expect(kill).not.toHaveBeenCalled()
      } finally {
        delete (window as any).electronAPI.logsdb
      }
    })
  }

  it('a switch to the default account that waits counts as waiting, as any other does', async () => {
    await start(KINDS[0])
    work(true)
    await act(async () => { switchTo('s1', undefined) })
    await flush()
    await answerWork('wait')
    expect(useSwitchChoiceStore.getState().waiting.s1).toBe('')
  })

  it('a switch that comes while another tab\'s question is up waits, and leaves that question as it is', async () => {
    await start(KINDS[1])
    await askOfAnother()
    work(true)
    await press(KINDS[1])
    expect(useSwitchChoiceStore.getState().work).toBeNull()
    expect(useSwitchChoiceStore.getState().request?.sessionId).toBe('another')
    expect(useSwitchChoiceStore.getState().waiting.s1).toBe(nextAccount(KINDS[1]))
    expect(kill).not.toHaveBeenCalled()
  })

  // A tab that cannot say its work has ended goes on waiting: what its screen
  // shows then is not what its session does.
  for (const far of [KINDS[2], KINDS[3]]) {
    it(`${far.name}: a wait goes on while the tab has no link, and while its connection has ended`, async () => {
      await start(far)
      work(true)
      await press(far)
      await answerWork('wait')
      work(false)
      const stillWaits = async () => {
        await flush(20_000)
        expect(kill).not.toHaveBeenCalled()
        expect(useSwitchChoiceStore.getState().waiting.s1).toBe(nextAccount(far))
      }
      await act(async () => { useTabLinkStore.setState({ links: { s1: 'off' } } as never) })
      await stillWaits()
      await act(async () => { useTabLinkStore.setState({ links: {} } as never); useSessionStore.getState().updateSession('s1', { ptyExited: true }) })
      await stillWaits()
      await act(async () => { useSessionStore.getState().updateSession('s1', { ptyExited: false }) })
      await flush(6000)
      await answerCarry()
      expect(accountOf()).toBe(nextAccount(far))
    })
  }

  // A tab's switch that goes on after its wait asks main about its
  // conversation before it asks the user: that is a question on its way.
  it('two tabs whose work ends at the same moment: each is asked about, one after the other', async () => {
    const reads: Array<(on?: boolean) => void> = []
    ;(window as any).electronAPI.logsdb = { getResumeTarget: () => new Promise((r) => { reads.push((on = true) => r(on ? { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: 'C:/work' } : null)) }) }
    try {
      const here = KINDS[0]
      let second: (id: string, next: string) => void = () => {}
      function Second() { second = useSwitchAccount(useSessionStore((s) => s.sessions.find((x) => x.id === 's2'))); return null }
      useSessionStore.setState({ sessions: [tab(here), { ...tab(here), id: 's2' }], activeSessionId: 's1' } as never)
      await act(async () => { root.render(app(React.createElement(Driver, { k: here, key: 'first' }), React.createElement(Second, { key: 'second' }))) })
      work(true)
      await press(here)
      // No conversation yet as the pick is made: the panel asks about the work alone.
      await act(async () => { reads[0](false) })
      await flush()
      await answerWork('wait')
      await act(async () => { second('s2', 'p2') })
      await act(async () => { answerSwitchWork('wait') })
      work(false)
      const account = (id: string) => useSessionStore.getState().getSession(id)?.profileId
      const asked = () => useSwitchChoiceStore.getState().request?.sessionId
      for (const [n, id] of [[2, 's1'], [3, 's2']] as const) {
        await flush(6000)
        expect(reads).toHaveLength(n + 1)
        await act(async () => { reads[n]() })
        await flush(6000)
        expect(asked()).toBe(id)
        await act(async () => { answerSwitchChoice('carry') })
        await flush()
      }
      expect([account('s1'), account('s2')]).toEqual(['p2', 'p2'])
    } finally {
      cancelSwitchWait('s2')
      delete (window as any).electronAPI.logsdb
    }
  })

  it('the switch a not-signed-in notice goes on to asks too, while work runs', async () => {
    await start(k)
    work(true)
    const restart = vi.fn(() => true)
    await act(async () => { switchHelperTabAfterWork(useSessionStore.getState().getSession('s1')!, 'p2', restart, { carry: true }) })
    await flush()
    expect(byTest('switch-ask-work')).not.toBeNull()
    expect(restart).not.toHaveBeenCalled()
    await answerWork('now')
    expect(restart).toHaveBeenCalledTimes(1)
  })
})

// A tab has at most one switch question or wait: a second switch asked for on
// it (a sign-in that finishes on that machine while the question is up, or
// another pick) takes the earlier one's place.
describe('a second switch of the same tab', () => {
  const k = KINDS[2]
  const live = () => useSessionStore.getState().getSession('s1')!
  const threeAccounts = () => useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'One', isPrimary: true, accountEmail: '' }, { id: 'p2', name: 'Two', accountEmail: '' }, { id: 'p3', name: 'Three', accountEmail: '' }] } as never)
  const restarts = () => vi.fn((o?: Partial<Session>) => { useSessionStore.getState().updateSession('s1', { ...(o ?? {}) }); return true })
  /** The timers of an open tab with no switch waiting (its host's own). */
  let idle = 0
  async function open(): Promise<void> {
    await start(k)
    idle = vi.getTimerCount()
  }
  /** The pick of p2 is asked about; then the sign-in for p3 finishes there. */
  async function askedTwice(): Promise<ReturnType<typeof restarts>> {
    threeAccounts()
    await open()
    work(true)
    await press(k)
    const restart = restarts()
    await act(async () => { switchHelperTabAfterWork(live(), 'p3', restart as never, { carry: true }) })
    await flush()
    expect(byTest('switch-ask-work')).not.toBeNull()
    expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
    return restart
  }
  /** The work ends, and a long time goes by: no switch, and no timer left. */
  async function nothingSwitches(restart: ReturnType<typeof restarts>, account = 'p1'): Promise<void> {
    work(false)
    await flush(20_000)
    expect(restart).not.toHaveBeenCalled()
    expect(kill).not.toHaveBeenCalled()
    expect(accountOf()).toBe(account)
    expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
    expect(vi.getTimerCount()).toBe(idle)
  }

  it('the newer switch takes the question\'s place: Switch now goes where it was asked', async () => {
    const restart = await askedTwice()
    await answerWork('now')
    expect(restart).toHaveBeenCalledTimes(1)
    expect(accountOf()).toBe('p3')
    await flush(20_000)
    expect(restart).toHaveBeenCalledTimes(1)
  })

  it('Cancel: nothing switches when the work ends', async () => {
    const restart = await askedTwice()
    await click('switch-ask-cancel')
    await nothingSwitches(restart)
  })

  it('Wait for it, then Cancel in the menu: nothing switches when the work ends', async () => {
    const restart = await askedTwice()
    await answerWork('wait')
    await act(async () => { cancelSwitchWait('s1') })
    await nothingSwitches(restart)
  })

  it('Cancel, then the tab is put on another account by hand: nothing moves it later', async () => {
    const restart = await askedTwice()
    await click('switch-ask-cancel')
    await act(async () => { useSessionStore.getState().updateSession('s1', { profileId: 'p2' }) })
    await nothingSwitches(restart, 'p2')
  })

  it('a newer switch ends the earlier wait: nothing moves the tab later', async () => {
    threeAccounts()
    await open()
    work(true)
    await press(k)
    await answerWork('wait')
    work(false)
    const restart = restarts()
    await act(async () => { switchHelperTabAfterWork(live(), 'p3', restart as never, { carry: true }) })
    expect(accountOf()).toBe('p3')
    await flush(20_000)
    expect(restart).toHaveBeenCalledTimes(1)
    expect(accountOf()).toBe('p3')
    expect(useSwitchChoiceStore.getState().request).toBeNull()
    expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
    expect(vi.getTimerCount()).toBe(idle)
  })

  it('a newer switch takes the place of the question about the conversation too', async () => {
    threeAccounts()
    await open()
    await press(k)
    expect(useSwitchChoiceStore.getState().request?.toId).toBe('p2')
    const restart = restarts()
    await act(async () => { switchHelperTabAfterWork(live(), 'p3', restart as never, { carry: true }) })
    await flush()
    expect(accountOf()).toBe('p3')
    expect(useSwitchChoiceStore.getState().request).toBeNull()
  })

  it('an answer ends the tab\'s wait before it acts', async () => {
    await open()
    const restart = restarts()
    for (const answer of ['work', 'choice'] as const) {
      work(true)
      await act(async () => { switchHelperTabAfterWork(live(), 'p2', restart as never, { carry: true }) })
      await answerWork('wait')
      expect(useSwitchChoiceStore.getState().waiting.s1).toBe('p2')
      await act(async () => {
        if (answer === 'work') useSwitchChoiceStore.setState({ work: { sessionId: 's1', go: () => {} } })
        else useSwitchChoiceStore.getState().ask({ sessionId: 's1', proceed: () => {} })
      })
      await act(async () => { if (answer === 'work') answerSwitchWork('cancel'); else answerSwitchChoice('cancel') })
      await nothingSwitches(restart)
    }
  })

  it('a pick while main is still asked about the conversation takes its place: one question, for the newer account', async () => {
    threeAccounts()
    const reads: Array<() => void> = []
    ;(window as any).electronAPI.logsdb = { getResumeTarget: () => new Promise((r) => { reads.push(() => r({ uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: 'C:/work' })) }) }
    try {
      await start(KINDS[0])
      await act(async () => { switchTo('s1', 'p2') })
      await flush()
      await act(async () => { switchTo('s1', 'p3') })
      await flush()
      expect(reads).toHaveLength(2)
      await act(async () => { reads[0]() })
      await flush()
      expect(useSwitchChoiceStore.getState().request).toBeNull()
      await act(async () => { reads[1]() })
      await flush()
      expect(useSwitchChoiceStore.getState().request?.toId).toBe('p3')
    } finally {
      delete (window as any).electronAPI.logsdb
    }
  })
})

// A question the assistant asks in the middle of its turn: its screen reads no
// turn at work, and a waiting switch must not take that for the turn's end. The
// app's own reader over the assistant's own screens.
describe('a waiting switch, and the assistant asks', () => {
  for (const k of [KINDS[0], KINDS[1]]) {
    it(`${k.name}: the wait goes on while the question is open, and after a yes; after a no that ends the turn the switch comes`, async () => {
      h.real = true
      const s = SCREENS[k.provider]
      let screen = s.busy
      const off = registerScreenReader('s1', () => screen, () => null)
      try {
        await start(k)
        const shows = async (next: typeof screen, asking: boolean) => {
          screen = next
          await act(async () => { useSessionStore.getState().updateSession('s1', { needsAttention: asking, openQuestion: asking }) })
        }
        const stillWaits = async () => {
          await flush(30_000)
          expect(kill).not.toHaveBeenCalled()
          expect(useSwitchChoiceStore.getState().waiting.s1).toBe(nextAccount(k))
        }
        await press(k)
        await answerWork('wait')
        await shows(s.asks, true)
        await stillWaits()
        // Answered yes: the turn goes on, and then it asks again.
        await shows(s.busy, false)
        await stillWaits()
        await shows(s.asks, true)
        await stillWaits()
        // Answered no: the turn ends, and two reads later the switch comes.
        await shows(s.atRest, false)
        await flush(3000)
        expect(kill).not.toHaveBeenCalled()
        await flush(3000)
        await answerCarry()
        expect(accountOf()).toBe(nextAccount(k))
        expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
      } finally {
        off()
      }
    })
  }
})

// A switch picked while the assistant's own question is open would end the turn
// it asks in, though its screen shows none at work: it asks first. The app's own
// reader over the assistant's own screens.
describe('a switch asked for while the assistant\'s own question is open', () => {
  const account = (k: Kind, n: number) => (k.provider === 'codex' ? `a${n}` : `p${n}`)

  for (const k of KINDS) {
    const s = SCREENS[k.provider]
    let screen = s.asks
    let off = () => {}
    /** The tab shows `next`, with the card's question mark as the app sets it. */
    const shows = async (next: typeof screen, asking: boolean) => {
      screen = next
      await act(async () => { useSessionStore.getState().updateSession('s1', { needsAttention: asking, openQuestion: asking }) })
    }

    describe(k.name, () => {
      beforeEach(async () => {
        h.real = true
        screen = s.asks
        off = registerScreenReader('s1', () => screen, () => null)
        await start(k)
      })
      afterEach(() => { off() })

      it('asks, saying a question is open, and ends nothing before the answer', async () => {
        await shows(s.asks, true)
        await press(k)
        expect(byTest('switch-ask-work-line')!.textContent).toBe('A question is open')
        expect(byTest('switch-ask-work-tasks')).toBeNull()
        // The frame says the machine, once.
        expect(byTest('switch-list-machine')?.textContent ?? '').toBe(k.ssh ? 'dev@build-box:22' : '')
        expect(buttons()).toEqual(asksBoth(k) ? BOTH : WORK_ONLY)
        expect(document.activeElement).toBe(byTest(asksBoth(k) ? 'switch-ask-carry' : 'switch-ask-wait'))
        expect(useSwitchChoiceStore.getState().request).toBeNull()
        await flush(30_000)
        expect(kill).not.toHaveBeenCalled()
        expect(accountOf()).toBe(account(k, 1))
      })

      it('Switch now switches', async () => {
        await shows(s.asks, true)
        await press(k)
        await answerWork('now')
        await answerCarry()
        expect(accountOf()).toBe(nextAccount(k))
        expect(kill).toHaveBeenCalledWith('s1', 'restart')
      })

      it('Cancel changes nothing, after the question is answered too', async () => {
        await shows(s.asks, true)
        await press(k)
        await click('switch-ask-cancel')
        expect(byTest('switch-ask-work')).toBeNull()
        await shows(s.atRest, false)
        await flush(20_000)
        expect(kill).not.toHaveBeenCalled()
        expect(accountOf()).toBe(account(k, 1))
        expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
      })

      it('Wait for it goes only after the answer and the end of the turn', async () => {
        await shows(s.asks, true)
        await press(k)
        await answerWork('wait')
        await flush(30_000)
        expect(kill).not.toHaveBeenCalled()
        await shows(s.busy, false)
        await flush(30_000)
        expect(kill).not.toHaveBeenCalled()
        await shows(s.atRest, false)
        await flush(3000)
        expect(kill).not.toHaveBeenCalled()
        await flush(3000)
        await answerCarry()
        expect(accountOf()).toBe(nextAccount(k))
        expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
      })

      it('a second pick while the wait is held by the question asks again', async () => {
        useAccountProfilesStore.setState({ profiles: [1, 2, 3].map((n) => ({ id: `p${n}`, name: `P${n}`, isPrimary: n === 1, accountEmail: '' })) } as never)
        useProviderAccountsStore.setState({ snapshot: { registry: { mode: 'ready' }, providers: [], identities: [], accounts: ['a1', 'a2', 'a3'].map((id) => ({ id, providerId: 'codex', lifecycle: 'active', operationalState: 'ready', label: id })) } } as never)
        await shows(s.asks, true)
        await press(k)
        await answerWork('wait')
        await act(async () => { switchTo('s1', account(k, 3)) })
        await flush()
        expect(byTest('switch-ask-work-line')!.textContent).toBe('A question is open')
        expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
        expect(kill).not.toHaveBeenCalled()
        await click('switch-ask-cancel')
        await shows(s.atRest, false)
        await flush(20_000)
        expect(kill).not.toHaveBeenCalled()
        expect(accountOf()).toBe(account(k, 1))
      })

      it('no question open and nothing at work: the switch goes at once', async () => {
        await shows(s.atRest, false)
        await press(k)
        expect(byTest('switch-ask-work')).toBeNull()
        await answerCarry()
        expect(accountOf()).toBe(nextAccount(k))
      })
    })
  }

  it('work that runs too: the panel says work is still running', async () => {
    await start(KINDS[0])
    await act(async () => { useSessionStore.getState().updateSession('s1', { needsAttention: true, openQuestion: true }) })
    work(false, 2)
    await press(KINDS[0])
    expect(byTest('switch-ask-work-line')!.textContent).toBe('Work is still running')
    expect(byTest('switch-ask-work-tasks')!.textContent).toBe('2 background tasks')
    expect(byTest('switch-ask')!.textContent).not.toContain('A question is open')
  })
})

// Switch back is a switch of the tab too: it takes the place of a wait, and of
// a read that is still out.
describe('Switch back, and an earlier switch of the tab', () => {
  const k = KINDS[0]
  const live = () => useSessionStore.getState().getSession('s1')!
  const restarts = () => vi.fn((o?: Partial<Session>) => { useSessionStore.getState().updateSession('s1', { ...(o ?? {}) }); return true })
  /** The tab, switched from p1 to p2 with its conversation: Switch back is offered. */
  async function switched(): Promise<void> {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'One', isPrimary: true, accountEmail: '' }, { id: 'p2', name: 'Two', accountEmail: '' }, { id: 'p3', name: 'Three', accountEmail: '' }] } as never)
    await start(k)
    await press(k)
    expect(accountOf()).toBe('p2')
    kill.mockClear()
  }

  it('while a wait runs: the wait ends, and nothing moves the tab later', async () => {
    await switched()
    work(true)
    await act(async () => { switchTo('s1', 'p3') })
    await answerWork('wait')
    expect(useSwitchChoiceStore.getState().waiting.s1).toBe('p3')
    const restart = restarts()
    await act(async () => { expect(switchClaudeTabBack(live(), restart as never)).toBe(true) })
    expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
    work(false)
    await flush(20_000)
    expect(restart).toHaveBeenCalledTimes(1)
    expect(kill).not.toHaveBeenCalled()
    expect(accountOf()).toBe('p1')
    expect(useSwitchChoiceStore.getState().request).toBeNull()
  })

  it('while main is still asked about the conversation: its answer brings no question', async () => {
    await switched()
    const reads: Array<() => void> = []
    ;(window as any).electronAPI.logsdb = { getResumeTarget: () => new Promise((r) => { reads.push(() => r({ uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: 'C:/work' })) }) }
    try {
      await act(async () => { switchTo('s1', 'p3') })
      await flush()
      expect(reads).toHaveLength(1)
      const restart = restarts()
      await act(async () => { expect(switchClaudeTabBack(live(), restart as never)).toBe(true) })
      await act(async () => { reads[0]() })
      await flush()
      expect(useSwitchChoiceStore.getState().request).toBeNull()
      expect(accountOf()).toBe('p1')
    } finally {
      delete (window as any).electronAPI.logsdb
    }
  })
})

// A closed tab's switch ends as the tab goes, not at the wait's next read: the
// same id can be back before it (Re-attach on a card left running).
describe('a closed tab whose id comes back within a read', () => {
  it('has no wait and no question left from before', async () => {
    const k = KINDS[2]
    // As the app mounts it: a tab's surfaces are drawn while the tab is open.
    function WhileOpen() {
      const open = useSessionStore((s) => s.sessions.some((x) => x.id === 's1'))
      return open ? React.createElement(Driver, { k }) : null
    }
    useSessionStore.setState({ sessions: [tab(k)], activeSessionId: 's1' } as never)
    await act(async () => { root.render(app(React.createElement(WhileOpen, { key: 'tab' }))) })
    const closedAndBack = async () => {
      await act(async () => { useSessionStore.getState().removeSession('s1') })
      await flush(1000)
      await act(async () => { useSessionStore.setState({ sessions: [{ ...tab(k), createdAt: 99 }], activeSessionId: 's1' } as never) })
      await flush()
    }
    // A wait.
    work(true)
    await press(k)
    await answerWork('wait')
    await closedAndBack()
    expect(useSwitchChoiceStore.getState().waiting.s1).toBeUndefined()
    // The question about running work.
    await press(k)
    expect(byTest('switch-ask-work')).not.toBeNull()
    await closedAndBack()
    expect(byTest('switch-ask-work')).toBeNull()
    // The question about the conversation.
    work(false)
    await press(k)
    expect(byTest('switch-ask')).not.toBeNull()
    expect(byTest('switch-ask-work')).toBeNull()
    await closedAndBack()
    expect(byTest('switch-ask')).toBeNull()
    await flush(20_000)
    expect(kill).not.toHaveBeenCalled()
    expect(accountOf()).toBe('p1')
  })
})

describe('a card whose switch waits', () => {
  /** The card's own menu, as the sidebar mounts it. */
  const cardProps = () => ({ x: 10, y: 10, session: useSessionStore.getState().getSession('s1')!, hasGroup: false, onDismiss: () => {}, onRename: () => {}, onRemoveFromGroup: () => {}, onClose: () => {} })

  it('says what it waits for on a line of its own, then Switch now and Cancel switch, in place of Switch account', () => {
    const now = vi.fn()
    const cancel = vi.fn()
    const items = sessionMenu({ provider: 'claude', onRename: () => {}, onRemoveFromGroup: () => {}, onClose: () => {}, hasGroup: false, switchAccount: { open: () => {} }, switchWaiting: { why: 'the current reply', now, cancel } } as never)
    // The rule above them has the id of the last: the items are the ones with words.
    const item = (id: string) => items.find((e) => (e as { id?: string }).id === id && 'label' in e) as { label: string; run?: () => void; end?: React.ReactElement<{ children: string }>; red?: boolean }
    expect(items.find((e) => (e as { kind?: string }).kind === 'label')).toMatchObject({ label: 'Waiting: the current reply' })
    expect(item('switch-now')).toMatchObject({ label: 'Switch now', red: true })
    expect(item('switch-now').end).toBeUndefined()
    expect(item('switch').label).toBe('Cancel switch')
    expect(item('switch').end).toBeUndefined()
    item('switch-now').run!()
    expect(now).toHaveBeenCalledTimes(1)
    expect(cancel).not.toHaveBeenCalled()
    item('switch').run!()
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  /** Each reason a wait is said with, in words. */
  const HOLDS = [[5, '5 background tasks'], ['turn', 'the current reply'], ['question', 'an open question'], ['link', 'no connection'], ['switch', 'another session\'s switch']] as const

  /** The card's menu over a wait for `hold`, as the sidebar mounts it. */
  async function menuOfWait(k: Kind, hold: (typeof HOLDS)[number][0]): Promise<void> {
    await start(k)
    const switchItems = switchAccountItems(useSessionStore.getState().getSession('s1'), { profiles: useAccountProfilesStore.getState().profiles, aliases: {}, snapshot: useProviderAccountsStore.getState().snapshot })
    await act(async () => { useSwitchChoiceStore.setState({ waiting: { s1: nextAccount(k) }, waitingFor: { s1: hold } }) })
    await act(async () => { root.render(app(React.createElement(SessionContextMenu, { key: 'card', ...cardProps(), canSwitchAccount: true, switchItems }))) })
  }

  it.each(HOLDS)('the line over the two ways on says what the wait is for: %s', async (hold, words) => {
    await menuOfWait(KINDS[0], hold)
    const line = byTest('session-ctx-switch-why')!
    expect(line.className).toBe('svc-ml')
    expect(line.textContent).toBe(`Waiting: ${words}`)
    expect(line.nextElementSibling).toBe(byTest('session-ctx-switch-now'))
    expect(byTest('session-ctx-switch-now')!.querySelector('.svc-mi-l')!.textContent).toBe('Switch now')
  })

  it.each(KINDS)('$name: Switch now ends with the account the switch goes to', async (k) => {
    await menuOfWait(k, 'turn')
    // A registry account with no name of its own is said as the app says it everywhere.
    const name = k.provider === 'codex' ? 'Unnamed account' : 'Two'
    expect(byTest('session-ctx-switch-to')!.textContent).toBe(`to ${name}`)
    expect(byTest('session-ctx-switch-to')!.parentElement!.className).toBe('svc-mi-end')
    // Cut with an ellipsis where it is long, and the whole name on hover.
    expect(byTest('session-ctx-switch-to')!.className).toBe('svc-to')
    expect(byTest('session-ctx-switch-to')!.getAttribute('title')).toBe(name)
  })

  it.each(HOLDS)('Switch now is red where it ends what is waited for: %s', async (hold) => {
    await menuOfWait(KINDS[0], hold)
    // Another tab's question holds this one back: nothing of this tab's work is ended.
    expect(byTest('session-ctx-switch-now')!.hasAttribute('data-red')).toBe(hold !== 'switch')
  })

  it('two accounts of one name are told apart by the address, and an account that is not listed ends nothing', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'One', isPrimary: true, accountEmail: 'one@example.test' }, { id: 'p2', name: 'One', accountEmail: 'two@example.test' }] } as never)
    await menuOfWait(KINDS[0], 'turn')
    expect(byTest('session-ctx-switch-to')!.textContent).toBe('to two@example.test')
    await act(async () => { useSwitchChoiceStore.setState({ waiting: { s1: 'gone' } }) })
    expect(byTest('session-ctx-switch-to')).toBeNull()
    expect(byTest('session-ctx-switch-now')!.textContent).toBe('Switch now')
  })

  for (const k of KINDS) {
    it(`${k.name}: Switch now on the card's menu goes to the picked account at once, and nothing is asked again`, async () => {
      work(true)
      await start(k)
      await press(k)
      await answerWork('wait')
      await answerCarry()
      expect(useSwitchChoiceStore.getState().waiting.s1).toBe(nextAccount(k))
      await act(async () => { root.render(app(React.createElement(Driver, { k }), React.createElement(SessionContextMenu, { key: 'card', ...cardProps() }))) })
      expect(byTest('session-ctx-switch-why')!.textContent).toBe('Waiting: the current reply')
      await click('session-ctx-switch-now')
      expect(accountOf()).toBe(nextAccount(k))
      expect(useSwitchChoiceStore.getState().waiting).toEqual({})
      expect(useSwitchChoiceStore.getState().waitingFor).toEqual({})
      expect(useSwitchChoiceStore.getState().request).toBeNull()
      expect(useSwitchChoiceStore.getState().work).toBeNull()
      await flush(20_000)
      expect(accountOf()).toBe(nextAccount(k))
    })
  }
})
