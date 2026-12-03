// @vitest-environment jsdom
// [host] The chatgpt.com store a Codex account's line follows
// (nubbymong/aicc_planning#499, lane 1.2). These were the Settings row's
// tests (codex-web-account-row.test.tsx); the row is gone, and what they
// proved is the store's: which account's sign-in is running (the line's
// words and Cancel read it, accounts-line-parity.test.tsx), one at a time,
// picked up again when the page opens, and let go when another account's
// run is the one in flight.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const A = 'acct-0123456789abcdef'
const P = 'acct-aaaaaaaaaaaaaaaa'
const ok = () => Promise.resolve({ ok: true })

const codexWeb = {
  status: vi.fn((id: string) => Promise.resolve({ ok: true, web: { accountId: id, status: 'none' } })),
  signIn: vi.fn((id: string): Promise<unknown> => Promise.resolve({ ok: true, state: { phase: 'done', accountId: id } })),
  signInState: vi.fn((): Promise<unknown> => Promise.resolve({ ok: true, state: { phase: 'idle', accountId: null } })),
  cancel: vi.fn(ok),
  signOut: vi.fn(ok),
}
;(window as any).electronAPI = { codexWeb }

const { useCodexWebStore } = await import('../../../src/renderer/stores/codexWebStore')
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }

beforeEach(() => {
  for (const f of Object.values(codexWeb)) f.mockClear()
  codexWeb.signInState.mockImplementation(() => Promise.resolve({ ok: true, state: { phase: 'idle', accountId: null } }))
  useCodexWebStore.setState({ byAccount: {}, signingIn: null, errors: {} })
})
afterEach(() => { vi.useRealTimers() })

describe('[host] one chatgpt.com sign-in at a time', () => {
  it("a second sign-in main refuses never takes over the running one's line", async () => {
    let finishA: (v: unknown) => void = () => {}
    codexWeb.signIn.mockImplementationOnce(() => new Promise((r) => { finishA = r }))
    codexWeb.signIn.mockImplementationOnce((id: string) => Promise.resolve({ ok: true, state: { phase: 'failed', accountId: id, error: 'A sign-in is already in progress. Finish or cancel it first.' } }))
    const running = useCodexWebStore.getState().signIn(A)
    expect(useCodexWebStore.getState().signingIn).toBe(A)
    await useCodexWebStore.getState().signIn(P)
    expect(useCodexWebStore.getState().signingIn).toBe(A)
    expect(useCodexWebStore.getState().errors[P]).toBe('A sign-in is already in progress. Finish or cancel it first.')
    finishA({ ok: true, state: { phase: 'done', accountId: A } })
    await running
    expect(useCodexWebStore.getState().signingIn).toBeNull()
    expect(codexWeb.status).toHaveBeenCalledWith(A)
  })

  it('Cancel is for that account', async () => {
    await useCodexWebStore.getState().cancel(A)
    expect(codexWeb.cancel).toHaveBeenCalledWith(A)
  })
})

describe('[host] a sign-in main is already running', () => {
  it('is picked up when the page opens, and let go when it ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    codexWeb.signInState.mockImplementation(() => Promise.resolve({ ok: true, state: { phase: 'awaiting-user', accountId: A } }))
    const following = useCodexWebStore.getState().restore()
    await settle()
    expect(useCodexWebStore.getState().signingIn).toBe(A)
    codexWeb.signInState.mockImplementation(() => Promise.resolve({ ok: true, state: { phase: 'failed', accountId: A, error: 'Sign-in cancelled.' } }))
    await vi.advanceTimersByTimeAsync(1600)
    await following
    expect(useCodexWebStore.getState().signingIn).toBeNull()
    expect(codexWeb.status).toHaveBeenCalledWith(A)
  })

  it("when another account's run is the one in flight at the next look, the first account's line goes", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    let next = { phase: 'awaiting-user', accountId: A }
    codexWeb.signInState.mockImplementation(() => Promise.resolve({ ok: true, state: next }))
    const following = useCodexWebStore.getState().restore()
    await settle()
    expect(useCodexWebStore.getState().signingIn).toBe(A)
    // A's run ended and P's started within one look.
    next = { phase: 'awaiting-user', accountId: P }
    await vi.advanceTimersByTimeAsync(1600)
    await following
    expect(useCodexWebStore.getState().signingIn).not.toBe(A)
  })

  it('a renderer already following a run does not follow a second', async () => {
    useCodexWebStore.setState({ signingIn: P })
    codexWeb.signInState.mockImplementation(() => Promise.resolve({ ok: true, state: { phase: 'awaiting-user', accountId: A } }))
    await useCodexWebStore.getState().restore()
    expect(useCodexWebStore.getState().signingIn).toBe(P)
  })
})
