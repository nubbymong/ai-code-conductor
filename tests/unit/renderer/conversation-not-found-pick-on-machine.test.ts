// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (PARI42 PR 4, D4): Pick one on a tab on a machine takes the Restart menu's door.
 *
 * A tab on a machine whose start was meant to carry on and had no conversation to carry on with says
 * Conversation not found with Pick one (conversation-word-start.test.ts). Pick one is a Restart that opens the CLI's own
 * list there. It used to be the tab's plain restart (restartSessionNow), which on a tab its machine keeps would have
 * attached to the session kept there, with the list never opening. It is now the Restart menu's own: main is asked first to
 * end the CLI on its machine (machines.remote.restartProgram), so the kept session is over and the next launch carries the
 * pick and does not attach (remote-helper/restart-program.test.ts); only on its ok does the tab restart, its partner terminal
 * kept; a refusal changes nothing and says Not restarted on the tab. A tab on this computer restarts as before.
 *
 * Mutants this must catch: the pick restarting the tab at once (the kept session never ended); main not asked; main's refusal
 * ignored (the tab restarts anyway) or not said; the pick lost on the way (a plain restart); the tab on this computer
 * asked of main.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { appConversationNotFoundDeps } from '../../../src/renderer/lib/conversationNotFoundToast'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'

const { restartSessionNow } = vi.hoisted(() => ({ restartSessionNow: vi.fn(() => true) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow, refuseRestart: () => false }))

const restartProgram = vi.fn()
;(globalThis as any).window.electronAPI = { ...(globalThis as any).window.electronAPI, machines: { remote: { restartProgram } } }

const FAR = { id: 'tab-1', createdAt: 1, sessionGeneration: 2, sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } } as never
const HERE = { id: 'tab-1', createdAt: 1, sessionGeneration: 2, sessionType: 'local', provider: 'claude' } as never

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }

beforeEach(() => {
  restartSessionNow.mockClear()
  restartProgram.mockReset()
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
})

describe('Pick one on a tab on a machine', () => {
  it('asks main to end the CLI there first; only on its ok does the tab restart with its list open, its partner terminal kept', async () => {
    useSessionStore.setState({ sessions: [FAR] })
    let answer!: (r: { ok: boolean; message: string }) => void
    restartProgram.mockReturnValue(new Promise((r) => { answer = r }))
    expect(appConversationNotFoundDeps().pick(FAR)).toBe(true)
    await flush()
    expect(restartProgram).toHaveBeenCalledWith('tab-1')
    // Nothing restarts while the CLI there is still to be ended.
    expect(restartSessionNow).not.toHaveBeenCalled()
    answer({ ok: true, message: 'Restarting Claude Code on its machine.' })
    await flush()
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
    // #852: the CLI there was ended, so this start replaces the kept session.
    expect(restartSessionNow).toHaveBeenCalledWith(FAR, { replacesKept: true }, { pickConversation: true, keepPartner: true })
    expect(restartProgram.mock.invocationCallOrder[0]).toBeLessThan(restartSessionNow.mock.invocationCallOrder[0])
  })

  it('a refusal changes nothing: the tab does not restart, and it says Not restarted with main\'s own words', async () => {
    useSessionStore.setState({ sessions: [FAR] })
    restartProgram.mockResolvedValue({ ok: false, message: 'a session the app could not end still runs for this tab' })
    expect(appConversationNotFoundDeps().pick(FAR)).toBe(true)
    await flush()
    expect(restartSessionNow).not.toHaveBeenCalled()
    const shown = usePasteHintStore.getState().notices['tab-1']
    expect(shown?.text).toBe('Not restarted')
    expect(shown?.title).toBe('a session the app could not end still runs for this tab')
  })

  it('a tab on this computer restarts as before: its list open, its partner terminal kept, and main is not asked', async () => {
    useSessionStore.setState({ sessions: [HERE] })
    expect(appConversationNotFoundDeps().pick(HERE)).toBe(true)
    await flush()
    expect(restartProgram).not.toHaveBeenCalled()
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
    expect(restartSessionNow).toHaveBeenCalledWith(HERE, undefined, { pickConversation: true, keepPartner: true })
  })
})
