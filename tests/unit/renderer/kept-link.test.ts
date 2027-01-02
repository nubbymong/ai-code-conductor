// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (issue 805; the approved "Notices and dialogs" mockup v1 and
 * "Restart session" mockup v2): a tab on another machine, kept by the session
 * helper, whose re-attach gave up (pty:linkRetry `gaveup`) is Disconnected:
 * the tab's link reads off, its toast says Disconnected with Reconnect, and
 * Reconnect is the one control that takes a press (utils/keptLink.ts).
 *
 * - `gaveup` on a kept far tab: the link off, the toast (error, off mark, no
 *   time, the reason on its hover, one action: Reconnect).
 * - Not for a tab that is not kept on its machine, a tab on this computer, a
 *   Terminal only tab, or one the store does not know.
 * - `back` or `retrying` (of the same terminal or a later one) ends it: no
 *   toast, and the link goes only if this set it (a helper update's off is
 *   not this's).
 * - A word of an earlier terminal of the tab never overrides a later one's.
 * - Reconnect (the toast's or the status line's) goes to main's door once (2.1.3-beta.42, REACH41 PR 3): `restart` runs the
 *   tab's own Restart keeping its partner terminal, `started`, `linked` and `ended` run no Restart (the tab's words come from main's
 *   view), `gone` changes nothing and leaves it Disconnected with Reconnect live; a second press does nothing once the tab
 *   is not Disconnected. A Reconnect that finds the machine still down ends at Disconnected again (a later terminal's `gaveup`).
 * - The exit of the terminal whose `gaveup` set the tab off writes no line, whatever
 *   its code (a NoticePty of main's, naming the steps, ends with 1; a lost
 *   link ends with -1), while the tab is Disconnected and in the session run
 *   it said so in: a restart that is none of this module's (the title bar's
 *   Reconnect, a start that says no word) moves the run on, and the exit of
 *   that run is written as any exit is (recheck NIT 1).
 * - The toast is said on the tab's session run alone (created at, session
 *   generation): a restart of its partner terminal does not resolve it.
 *
 * Mutants this must catch: `gaveup` taken for a tab that is not kept, a local
 * one or a Terminal only one; the toast without Reconnect or with a time; the
 * link not set; `back` that leaves the toast or the link; `back` that clears
 * a link it did not set; an earlier terminal's word taken; a press that asks
 * twice or drops the partner's keep; a refused Restart that loses Reconnect;
 * a stale off entry taking a press; an exit taken as the loss only when its
 * code is -1; the exit of a tab that is not Disconnected taken as quiet; the
 * toast stamped with the partners' runs too; a quiet exit that outlives a
 * restart of the tab, or that a partner's restart ends, or one that never
 * stores the run.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Session } from '../../../src/renderer/stores/sessionStore'

const restartSessionNow = vi.fn((..._a: unknown[]) => true)
const reconnectHeld = vi.fn(async (_id: string): Promise<string> => 'restart')
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow: (...a: unknown[]) => restartSessionNow(...a) }))

const { keptLinkWord, reconnectKeptTab, keptLinkEndsExit, listenForKeptLinks, useKeptLinkStore, KEPT_LINK_WHY, KEPT_LINK_ORIGIN, _resetKeptLinksForTest } = await import('../../../src/renderer/utils/keptLink')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { tabRunStamp } = await import('../../../src/renderer/components/TabToast')

const ID = 'kl1'
function farTab(over: Partial<Session> = {}): Session {
  return {
    id: ID, label: 'far', workingDirectory: '~/work', model: '', color: '#ff0000', status: 'idle', createdAt: 1,
    sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' }, remoteVia: 'helper', ...over,
  } as Session
}

type Say = 'retrying' | 'back' | 'gaveup'
const say = (word: Say, terminal = 1, sessionId = ID) => keptLinkWord({ sessionId, terminal, word })
const toast = (id = ID) => usePasteHintStore.getState().held[id] ?? usePasteHintStore.getState().notices[id]
const link = (id = ID) => useTabLinkStore.getState().links[id]

beforeEach(() => {
  _resetKeptLinksForTest()
  restartSessionNow.mockReset()
  restartSessionNow.mockImplementation(() => true)
  reconnectHeld.mockReset()
  reconnectHeld.mockImplementation(async () => 'restart')
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { pty: { reconnectHeld: (id: string) => reconnectHeld(id) } }
  useTabLinkStore.setState({ links: {} })
  usePasteHintStore.setState({ notices: {}, held: {}, hints: {}, queued: {} })
  useSessionStore.setState({ sessions: [farTab()], activeSessionId: ID, isRestoring: false })
})

describe('a kept far tab whose re-attach gave up', () => {
  it('is Disconnected: its link off, its toast Disconnected with the reason and Reconnect, no time, the error tone and the off mark', () => {
    say('gaveup')
    expect(link()).toBe('off')
    expect(useKeptLinkStore.getState().off[ID]).toMatchObject({ terminal: 1 })
    expect(toast()).toMatchObject({ text: 'Disconnected', title: KEPT_LINK_WHY, tone: 'error', icon: 'off', ms: null, origin: KEPT_LINK_ORIGIN, action: { label: 'Reconnect' } })
    expect(KEPT_LINK_ORIGIN).toBe('kept-link')
  })

  it('says it once: the same word again raises nothing new', () => {
    say('gaveup')
    const first = toast()
    say('gaveup')
    expect(toast()).toBe(first)
  })

  for (const [what, tab] of [
    ['a tab its machine does not keep (away or clock)', farTab({ remoteNotKept: true })],
    ['a tab on this computer', farTab({ sessionType: 'local', sshConfig: undefined, remoteVia: undefined })],
    ['an SSH tab that does not run through the helper', farTab({ remoteVia: undefined })],
    ['a Terminal only tab', farTab({ shellOnly: true })],
    ['a tab that cannot detach', farTab({ sshConfig: { host: 'pi.lan', port: 22, username: 'dev', detachable: false } as Session['sshConfig'] })],
  ] as const) {
    it(`says nothing for ${what}`, () => {
      useSessionStore.setState({ sessions: [tab] })
      say('gaveup')
      expect(toast()).toBeUndefined()
      expect(link()).toBeUndefined()
      expect(useKeptLinkStore.getState().off[ID]).toBeUndefined()
    })
  }

  it('says nothing for a tab the store does not know', () => {
    say('gaveup', 1, 'nobody')
    expect(toast('nobody')).toBeUndefined()
    expect(link('nobody')).toBeUndefined()
  })

  it('a word of an earlier terminal never overrides a later one\'s', () => {
    say('gaveup', 2)
    say('back', 1)
    expect(link()).toBe('off')
    expect(toast()).toBeDefined()
    say('retrying', 1)
    expect(link()).toBe('off')
    useSessionStore.setState({ sessions: [farTab()] })
    say('gaveup', 1)
    expect(useKeptLinkStore.getState().off[ID]).toMatchObject({ terminal: 2 })
  })
})

describe('its link back', () => {
  for (const word of ['back', 'retrying'] as const) {
    it(`${word}: no toast, no off, and the link it set goes`, () => {
      say('gaveup')
      say(word, 2)
      expect(toast()).toBeUndefined()
      expect(link()).toBeUndefined()
      expect(useKeptLinkStore.getState().off[ID]).toBeUndefined()
    })
  }

  it('back of the same terminal ends it too (the machine answered and holds no session: no lost link)', () => {
    say('gaveup', 3)
    say('back', 3)
    expect(toast()).toBeUndefined()
    expect(link()).toBeUndefined()
  })

  it('leaves a link it did not set: a helper update\'s off stays', () => {
    useTabLinkStore.getState().set(ID, 'off')
    say('gaveup')
    say('back', 2)
    expect(toast()).toBeUndefined()
    expect(link()).toBe('off')
  })

  it('leaves a link that is something else by then (a Restart\'s restarting, a re-attach)', () => {
    say('gaveup')
    useTabLinkStore.getState().set(ID, 'attaching')
    say('back', 2)
    expect(link()).toBe('attaching')
  })

  it('with no gaveup before it, says nothing and touches nothing', () => {
    useTabLinkStore.getState().set(ID, 'attaching')
    say('back')
    say('retrying')
    expect(toast()).toBeUndefined()
    expect(link()).toBe('attaching')
  })
})

describe('Reconnect', () => {
  it('the toast\'s action asks main\'s door once; restart runs the tab\'s own Restart keeping its partner terminal; the toast goes and a second press does nothing', async () => {
    say('gaveup')
    toast()!.action!.run()
    await flush()
    expect(reconnectHeld).toHaveBeenCalledTimes(1)
    expect(reconnectHeld).toHaveBeenCalledWith(ID)
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
    const [tab, overrides, options] = restartSessionNow.mock.calls[0]
    expect(tab).toMatchObject({ id: ID })
    expect(overrides).toBeUndefined()
    expect(options).toEqual({ keepPartner: true })
    expect(toast()).toBeUndefined()
    expect(useKeptLinkStore.getState().off[ID]).toBeUndefined()
    reconnectKeptTab(ID)
    await flush()
    expect(reconnectHeld).toHaveBeenCalledTimes(1)
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
  })

  for (const answer of ['started', 'linked', 'ended'] as const) {
    it(`the door says ${answer}: no Restart runs, and the tab is not Disconnected any more (its words are main's view)`, async () => {
      say('gaveup')
      reconnectHeld.mockImplementation(async () => answer)
      reconnectKeptTab(ID)
      await flush()
      expect(restartSessionNow).not.toHaveBeenCalled()
      expect(toast()).toBeUndefined()
      expect(useKeptLinkStore.getState().off[ID]).toBeUndefined()
      expect(link()).toBeUndefined()
    })
  }

  it('does nothing for a tab that is not Disconnected', async () => {
    reconnectKeptTab(ID)
    await flush()
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(restartSessionNow).not.toHaveBeenCalled()
  })

  it('does nothing, and forgets the loss, when the link is no longer off (another Reconnect started it again)', async () => {
    say('gaveup')
    useTabLinkStore.getState().set(ID, 'attaching')
    reconnectKeptTab(ID)
    await flush()
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(restartSessionNow).not.toHaveBeenCalled()
    expect(useKeptLinkStore.getState().off[ID]).toBeUndefined()
    expect(toast()).toBeUndefined()
  })

  it('a door that says gone, or cannot be reached, changes nothing: the tab stays Disconnected, Reconnect live and its toast', async () => {
    say('gaveup')
    reconnectHeld.mockImplementationOnce(async () => 'gone')
    reconnectKeptTab(ID)
    await flush()
    expect(restartSessionNow).not.toHaveBeenCalled()
    expect(useKeptLinkStore.getState().off[ID]).toMatchObject({ terminal: 1 })
    expect(link()).toBe('off')
    expect(toast()).toMatchObject({ text: 'Disconnected', action: { label: 'Reconnect' } })
    reconnectHeld.mockImplementationOnce(async () => { throw new Error('no door') })
    reconnectKeptTab(ID)
    await flush()
    expect(reconnectHeld).toHaveBeenCalledTimes(2)
    expect(link()).toBe('off')
    expect(restartSessionNow).not.toHaveBeenCalled()
  })

  it('with its machine still down, the next terminal gives up again: Disconnected again, Reconnect live', async () => {
    say('gaveup', 1)
    reconnectKeptTab(ID)
    await flush()
    expect(toast()).toBeUndefined()
    // The new terminal's own first attach failed.
    say('gaveup', 2)
    expect(link()).toBe('off')
    expect(useKeptLinkStore.getState().off[ID]).toMatchObject({ terminal: 2 })
    expect(toast()).toMatchObject({ text: 'Disconnected', action: { label: 'Reconnect' } })
    toast()!.action!.run()
    await flush()
    expect(reconnectHeld).toHaveBeenCalledTimes(2)
  })

  it('the toast is said on the tab\'s session run alone (created at, session generation), so its partner terminal\'s restart does not resolve it', () => {
    useSessionStore.setState({ sessions: [farTab({ sessionGeneration: 3, partnerGeneration: 2, herePartnerGeneration: 1 })] })
    say('gaveup')
    expect(toast()!.run).toBe('1/3')
    expect(tabRunStamp(farTab({ sessionGeneration: 3, partnerGeneration: 2 })).startsWith(`${toast()!.run}/`)).toBe(true)
  })
})

describe('the exit of the loss', () => {
  it('is quiet, whatever its code, for a tab that is Disconnected here, and for no other', () => {
    expect(keptLinkEndsExit(ID)).toBe(false)
    say('gaveup')
    // Its first loss ends with -1; a Reconnect that finds the machine down ends with the notice's 1.
    expect(keptLinkEndsExit(ID)).toBe(true)
    expect(keptLinkEndsExit('other')).toBe(false)
  })

  it('is an exit like any other once the tab is not Disconnected: a press, or its link back', async () => {
    say('gaveup')
    reconnectKeptTab(ID)
    await flush()
    expect(keptLinkEndsExit(ID)).toBe(false)
    say('gaveup', 2)
    expect(keptLinkEndsExit(ID)).toBe(true)
    say('back', 3)
    expect(keptLinkEndsExit(ID)).toBe(false)
  })

  // 2.1.3-beta.40 (issue 805, recheck NIT 1): the entry is of the tab's session run. A restart that is
  // not this module's press (the title bar's Reconnect, then Check, then restartSessionNow) moves the
  // run on and says no word when its start starts nothing, so the entry it leaves is of an earlier run.
  it('is of the run the loss was said in: a restart that is not its press (the title bar\'s Reconnect) ends the quiet, with no word since', () => {
    say('gaveup')
    expect(useKeptLinkStore.getState().off[ID]).toMatchObject({ terminal: 1, run: '1/0' })
    expect(keptLinkEndsExit(ID)).toBe(true)
    // restartSessionNow of the tab keeping its partner: its session generation moves on.
    useSessionStore.setState({ sessions: [farTab({ sessionGeneration: 1 })] })
    expect(keptLinkEndsExit(ID)).toBe(false)
    // A whole Restart (a new createdAt) ends it as well.
    say('gaveup', 2)
    expect(keptLinkEndsExit(ID)).toBe(true)
    useSessionStore.setState({ sessions: [farTab({ sessionGeneration: 1, createdAt: 2 })] })
    expect(keptLinkEndsExit(ID)).toBe(false)
  })

  it('stays quiet through a restart of its partner terminal alone: the run of the terminal that gave up has not moved', () => {
    say('gaveup')
    useSessionStore.setState({ sessions: [farTab({ partnerGeneration: 1, herePartnerGeneration: 1 })] })
    expect(keptLinkEndsExit(ID)).toBe(true)
  })

  it('both real paths stay quiet in their own run: the exit of the terminal that gave up, and after a press the next terminal\'s gaveup then its exit', () => {
    say('gaveup', 1)
    expect(keptLinkEndsExit(ID)).toBe(true)
    // The press: the tab starts again (its run moves on), and the new terminal gives up too.
    reconnectKeptTab(ID)
    useSessionStore.setState({ sessions: [farTab({ sessionGeneration: 1 })] })
    expect(keptLinkEndsExit(ID)).toBe(false)
    say('gaveup', 2)
    expect(useKeptLinkStore.getState().off[ID]).toMatchObject({ terminal: 2, run: '1/1' })
    expect(keptLinkEndsExit(ID)).toBe(true)
  })

  it('is no exit of a tab the store no longer knows', () => {
    say('gaveup')
    useSessionStore.setState({ sessions: [] })
    expect(keptLinkEndsExit(ID)).toBe(false)
  })
})

describe('listening', () => {
  it('hears pty:linkRetry once for the app and routes every word', () => {
    let cb: ((w: { sessionId: string; terminal: number; word: Say }) => void) | undefined
    const onLinkRetry = vi.fn((f: typeof cb) => { cb = f; return () => {} })
    listenForKeptLinks({ onLinkRetry: onLinkRetry as never })
    listenForKeptLinks({ onLinkRetry: onLinkRetry as never })
    expect(onLinkRetry).toHaveBeenCalledTimes(1)
    cb!({ sessionId: ID, terminal: 1, word: 'gaveup' })
    expect(link()).toBe('off')
    cb!({ sessionId: ID, terminal: 2, word: 'back' })
    expect(link()).toBeUndefined()
  })

  it('does nothing where the bridge has no such channel, and tries again later', () => {
    listenForKeptLinks({})
    const onLinkRetry = vi.fn(() => () => {})
    listenForKeptLinks({ onLinkRetry: onLinkRetry as never })
    expect(onLinkRetry).toHaveBeenCalledTimes(1)
  })
})
