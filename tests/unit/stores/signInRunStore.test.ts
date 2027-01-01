// @vitest-environment jsdom
// The run of a sign-in (stores/signInRunStore.ts), driven with the preload's
// door faked: every step after a wait checks that the run is still there and
// not being ended, Cancel is the only thing that stops one, one sign-in of a
// provider runs at a time (an account signed in already may still be added
// beside it), what the form asked is sent once and kept, and the API key is in
// no store.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { AccountView, AccountsSnapshot, PendingSetupView, SignInOutputEvent } from '../../../src/shared/providers'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import {
  ADOPTED_STOP_MS, _resetSignInRunStoreForTest, busySignIn, useSignInRunStore,
  type SignInChoice, type SignInRun, type StartSignIn,
} from '../../../src/renderer/stores/signInRunStore'
import '../../helpers/window-providers'

const KEY = 'sk-proj-' + 'Q'.repeat(40) + '7788'
const HANDLE = 'h'.repeat(43)
const OK = { ok: true as const }
const refused = (code: string, message = 'No.') => ({ ok: false as const, code, message })

let emit: ((e: SignInOutputEvent) => void) | null = null
const pa = {
  snapshot: vi.fn(),
  onChanged: vi.fn(() => () => {}),
  setEnabled: vi.fn(),
  beginSetup: vi.fn(),
  issueSecretHandle: vi.fn(),
  sendSecret: vi.fn(),
  signIn: vi.fn(),
  signInAgain: vi.fn(),
  onSignInOutput: vi.fn((cb: (e: SignInOutputEvent) => void) => { emit = cb; return () => { emit = null } }),
  cancelSignIn: vi.fn(),
  completeSetup: vi.fn(),
  abandonSetup: vi.fn(),
}
const setThrowaway = vi.fn()
;(window as unknown as { electronAPI: unknown }).electronAPI = {
  providerAccounts: pa,
  accounts: { usageHistory: vi.fn(), setThrowaway, sessions: vi.fn() },
  config: { save: vi.fn(async () => true) },
}

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)) }

const cap = { enabled: true, labelExperimental: false }
const provider = (providerId: string, displayName: string, preference = 'on') => ({
  providerId, displayName, enabled: true, preference, discoveryState: 'found', version: '1.0.0', compatibility: 'supported',
  managedAccounts: true, signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
})
const account = (id: string, over: Partial<AccountView> = {}): AccountView => ({
  id, providerId: 'codex', identityId: `id-${id}`, lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false,
  authMethod: 'browser', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted',
  realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
  ...over,
} as AccountView)
const setup = (accountId: string, over: Partial<PendingSetupView> = {}): PendingSetupView => ({
  accountId, providerId: 'codex', method: 'browser', state: 'pending', external: false, createdAt: 1, signingIn: false, ...over,
})

let revision = 0
let shown: AccountsSnapshot
function show(over: Partial<AccountsSnapshot> = {}, preference = 'on') {
  shown = {
    revision: ++revision,
    registry: { mode: 'ready' },
    providers: [provider('claude', 'Claude Code'), provider('codex', 'Codex', preference)] as AccountsSnapshot['providers'],
    identities: [], groups: [], accounts: [], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
    ...over,
  }
  useProviderAccountsStore.setState({ snapshot: shown, loaded: true })
}

beforeEach(() => {
  _resetSignInRunStoreForTest()
  for (const fn of Object.values(pa)) if (fn !== pa.onSignInOutput) fn.mockReset()
  pa.onSignInOutput.mockClear()
  pa.onChanged.mockImplementation(() => () => {})
  pa.snapshot.mockImplementation(async () => shown)
  pa.setEnabled.mockResolvedValue(OK)
  pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acct-1' })
  pa.issueSecretHandle.mockResolvedValue({ ok: true, handle: HANDLE })
  // As main does it: a sign-in answers when it is cancelled.
  const answers = new Map<string, (v: unknown) => void>()
  const running = (r: { accountId: string }) => new Promise((resolve) => { answers.set(r.accountId, resolve) })
  pa.signIn.mockImplementation(running)
  pa.signInAgain.mockImplementation(running)
  pa.cancelSignIn.mockImplementation(async (id: string) => { answers.get(id)?.(refused('cancelled')); return OK })
  pa.completeSetup.mockResolvedValue({ ok: true, accountId: 'acct-1' })
  pa.abandonSetup.mockResolvedValue(OK)
  setThrowaway.mockReset()
  setThrowaway.mockResolvedValue(OK)
  show()
})
afterEach(() => { vi.useRealTimers() })

const store = () => useSignInRunStore.getState()
const runs = () => store().runs
const only = (): SignInRun => { expect(runs()).toHaveLength(1); return runs()[0] }
const addInput = (over: Partial<Extract<StartSignIn, { kind: 'add' }>> = {}): StartSignIn => ({ kind: 'add', providerId: 'codex', method: 'browser', ...over })
const againInput = (over: Partial<Extract<StartSignIn, { kind: 'again' }>> = {}): StartSignIn => ({ kind: 'again', providerId: 'codex', accountId: 'acct-1', method: 'browser', sameAccount: true, ...over })
function started(input: StartSignIn): string {
  const answer = store().start(input)
  if (!answer.ok) throw new Error('refused: ' + JSON.stringify(answer))
  return answer.runId
}
const CHOICE: SignInChoice = { name: 'Work 2', colourKey: 'pink', throwaway: true, until: '2027-01-31' }
const field = (value = KEY) => { const el = document.createElement('input'); el.type = 'password'; el.value = value; return el }

describe('output', () => {
  it('of another account never reaches a run', async () => {
    started(addInput())
    await settle()

    emit!({ accountId: 'acct-other', text: 'https://auth.example/other\n' })
    expect(only().lines).toEqual([])
    emit!({ accountId: 'acct-1', text: 'Starting\nhttps://auth.example/mine\n' })

    expect(only().lines).toEqual(['Starting', 'https://auth.example/mine'])
  })

  it('is listened for once, however many runs there are', async () => {
    pa.signIn.mockResolvedValue(refused('provider-refused'))
    started(addInput())
    await settle()
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acct-2' })
    started(addInput())
    await settle()

    expect(pa.onSignInOutput).toHaveBeenCalledTimes(1)
  })

  it('that says the run moved on shows it as moving', async () => {
    show({ accounts: [account('acct-1')] })
    started(againInput())
    await settle()

    emit!({ accountId: 'acct-1', text: '', phase: 'carrying-history' })

    expect(only()).toMatchObject({ state: 'moving', phase: 'carrying-history' })
  })
})

describe('the steps of a start', () => {
  it('record the yes first where the provider is not answered, then make the setup, then sign in', async () => {
    show({}, 'undecided')
    const order: string[] = []
    pa.setEnabled.mockImplementation(async () => { order.push('yes'); return OK })
    pa.beginSetup.mockImplementation(async () => { order.push('setup'); return { ok: true, accountId: 'acct-1' } })
    pa.signIn.mockImplementation(async () => { order.push('sign-in'); return refused('provider-refused') })

    started(addInput())
    await settle()

    expect(order).toEqual(['yes', 'setup', 'sign-in'])
  })

  it('end as failed with main\'s own answer, at each step', async () => {
    pa.beginSetup.mockResolvedValue(refused('capability-disabled', 'Not here.'))
    started(addInput())
    await settle()
    expect(only()).toMatchObject({ state: 'failed', why: { code: 'capability-disabled', message: 'Not here.' }, accountId: null })

    await store().cancel(only().id)
    expect(runs()).toEqual([])
    expect(pa.abandonSetup).not.toHaveBeenCalled()

    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acct-1' })
    pa.signIn.mockResolvedValue(refused('provider-disabled', 'This provider is turned off.'))
    started(addInput())
    await settle()
    expect(only()).toMatchObject({ state: 'failed', why: { code: 'provider-disabled', message: 'This provider is turned off.' } })
  })

  it('end as failed with no reason where main said the sign-in did not sign in', async () => {
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-out' })
    started(addInput())
    await settle()

    expect(only()).toMatchObject({ state: 'failed', why: null })
  })

  it.each([
    ['beginSetup', () => pa.beginSetup.mockRejectedValue(new Error('gone'))],
    ['signIn', () => pa.signIn.mockRejectedValue(new Error('gone'))],
    ['setEnabled', () => { show({}, 'undecided'); pa.setEnabled.mockRejectedValue(new Error('gone')) }],
  ])('end as failed, never busy, where %s rejects', async (_name, breakIt) => {
    breakIt()
    started(addInput())
    await settle()

    expect(only().state).toBe('failed')
  })
})

describe('one busy run of a provider', () => {
  it.each(['browser', 'device', 'apiKey'] as const)('keeps a second start out while a %s run is busy', async (method) => {
    started(addInput({ method }))
    await settle()

    const second = store().start(addInput({ method: 'device' }))

    expect(second).toEqual({ ok: false, busy: { runId: only().id, accountId: 'acct-1' } })
    expect(pa.beginSetup).toHaveBeenCalledTimes(1)
  })

  it('keeps the second of two starts in one tick out', () => {
    const first = store().start(addInput())
    const second = store().start(againInput({ accountId: 'acct-7' }))

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(false)
    expect(runs()).toHaveLength(1)
  })

  it('counts a sign-in only main\'s snapshot shows', () => {
    show({ accounts: [account('acct-3', { signingIn: true })] })
    expect(store().start(addInput())).toEqual({ ok: false, busy: { runId: null, accountId: 'acct-3' } })

    show({ pendingSetups: [setup('acct-4', { signingIn: true })] })
    expect(store().start(addInput())).toEqual({ ok: false, busy: { runId: null, accountId: 'acct-4' } })

    show({ pendingSetups: [setup('acct-5', { signingIn: true, replacesAccountId: 'acct-6' })] })
    expect(store().start(addInput())).toEqual({ ok: false, busy: { runId: null, accountId: 'acct-6' } })
    expect(pa.beginSetup).not.toHaveBeenCalled()
  })

  it('leaves another provider alone, and a run that is over', async () => {
    pa.signIn.mockResolvedValue(refused('provider-refused'))
    started(addInput())
    await settle()
    expect(busySignIn(runs(), shown, 'codex')).toBeNull()

    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acct-2' })
    pa.signIn.mockReturnValue(new Promise(() => {}))
    started(addInput())
    await settle()

    expect(busySignIn(runs(), shown, 'claude')).toBeNull()
    expect(busySignIn(runs(), shown, 'codex')).not.toBeNull()
  })

  it('names the run that is signing in, not one that is only being added', async () => {
    pa.signIn.mockResolvedValueOnce({ ok: true, state: 'signed-in' })
    const first = started(addInput())
    await settle()
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acct-2' })
    const second = started(addInput())
    await settle()
    pa.completeSetup.mockReturnValue(new Promise(() => {}))
    void store().finish(first, CHOICE)
    await settle()

    expect(store().start(addInput())).toEqual({ ok: false, busy: { runId: second, accountId: 'acct-2' } })

    // An account still being added keeps a new sign-in out too.
    await store().cancel(second)
    expect(store().start(addInput())).toEqual({ ok: false, busy: { runId: first, accountId: 'acct-1' } })
  })

  it('replaces the finished run of an account that is signed in again', async () => {
    show({ accounts: [account('acct-1')] })
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    started(againInput())
    await settle()
    expect(only().state).toBe('done')

    pa.signInAgain.mockReturnValue(new Promise(() => {}))
    const id = started(againInput())

    expect(only().id).toBe(id)
  })
})

describe('Cancel', () => {
  it('during beginSetup abandons the setup made and never signs in', async () => {
    const made = deferred<{ ok: true; accountId: string }>()
    pa.beginSetup.mockReturnValue(made.promise)
    const id = started(addInput())
    await settle()

    const cancelled = store().cancel(id)
    expect(only().state).toBe('stopping')
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    made.resolve({ ok: true, accountId: 'acct-1' })
    await cancelled

    expect(pa.abandonSetup).toHaveBeenCalledWith('acct-1')
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(runs()).toEqual([])
  })

  it('of an add waits for the sign-in and abandons also when it succeeded, adding nothing', async () => {
    const signed = deferred<unknown>()
    pa.signIn.mockReturnValue(signed.promise)
    const id = started(addInput({ choice: CHOICE }))
    await settle()

    const cancelled = store().cancel(id)
    await settle()
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acct-1')
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    signed.resolve({ ok: true, state: 'signed-in' })
    await cancelled

    expect(pa.abandonSetup).toHaveBeenCalledWith('acct-1')
    expect(pa.completeSetup).not.toHaveBeenCalled()
    expect(runs()).toEqual([])
  })

  it('of a sign in again never abandons', async () => {
    show({ accounts: [account('acct-1')] })
    const signed = deferred<unknown>()
    pa.signInAgain.mockReturnValue(signed.promise)
    const id = started(againInput())
    await settle()

    const cancelled = store().cancel(id)
    signed.resolve({ ok: true, state: 'signed-in' })
    await cancelled

    expect(pa.abandonSetup).not.toHaveBeenCalled()
    expect(runs()).toEqual([])
  })

  it.each([
    ['as main answers the cancel', false],
    ['before main has answered the cancel', true],
  ])('of a sign in again that ended as another person %s discards that person\'s setup, never the account', async (_name, early) => {
    show({ accounts: [account('acct-1')] })
    const signed = deferred<unknown>()
    const asked = deferred<unknown>()
    pa.signInAgain.mockReturnValue(signed.promise)
    pa.cancelSignIn.mockReturnValue(asked.promise)
    const id = started(againInput())
    await settle()

    const cancelled = store().cancel(id)
    if (early) { signed.resolve({ ok: true, state: 'signed-in', separateAccountId: 'acct-9' }); await settle(); asked.resolve(OK) }
    else { asked.resolve(OK); await settle(); signed.resolve({ ok: true, state: 'signed-in', separateAccountId: 'acct-9' }) }
    await cancelled

    expect(pa.abandonSetup).toHaveBeenCalledExactlyOnceWith('acct-9')
    expect(runs()).toEqual([])
  })

  it('pressed twice is one cancel', async () => {
    const signed = deferred<unknown>()
    pa.signIn.mockReturnValue(signed.promise)
    const id = started(addInput())
    await settle()

    const first = store().cancel(id)
    const second = store().cancel(id)
    signed.resolve(refused('cancelled'))
    await Promise.all([first, second])

    expect(second).toBe(first)
    expect(pa.cancelSignIn).toHaveBeenCalledTimes(1)
    expect(pa.abandonSetup).toHaveBeenCalledTimes(1)
  })

  it('that main cannot take ends the run as failed, without waiting, and can be pressed again', async () => {
    pa.cancelSignIn.mockRejectedValueOnce(new Error('gone'))
    const id = started(addInput())
    await settle()

    await store().cancel(id)

    expect(only()).toMatchObject({ state: 'failed', why: { code: 'internal' } })
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    // The sign-in still runs: no second one is started beside it.
    expect(store().retry(id)).toBe(false)
    await store().cancel(id)
    expect(pa.cancelSignIn).toHaveBeenCalledTimes(2)
    expect(pa.abandonSetup).toHaveBeenCalledWith('acct-1')
    expect(runs()).toEqual([])
  })

  it('that main cannot take on a taken-up sign-in: not retried while the list shows it signing in', async () => {
    show({ pendingSetups: [setup('acct-1', { signingIn: true })] })
    pa.cancelSignIn.mockRejectedValueOnce(new Error('gone'))
    const id = store().open('acct-1')!

    await store().cancel(id)

    expect(only().state).toBe('failed')
    expect(store().retry(id)).toBe(false)
    expect(pa.signIn).not.toHaveBeenCalled()
  })

  it.each([
    ['refuses', () => pa.abandonSetup.mockResolvedValueOnce(refused('provider-disabled', 'This provider is turned off.')), 'provider-disabled'],
    ['rejects', () => pa.abandonSetup.mockRejectedValueOnce(new Error('gone')), 'internal'],
  ])('of an add whose abandon main %s ends as failed, choice kept, and can be pressed again', async (_name, breakIt, code) => {
    breakIt()
    const id = started(addInput({ choice: CHOICE }))
    await settle()

    await store().cancel(id)

    expect(only()).toMatchObject({ state: 'failed', choice: CHOICE, why: { code } })
    await store().cancel(id)
    expect(pa.abandonSetup).toHaveBeenCalledTimes(2)
    expect(runs()).toEqual([])
  })

  it('a run whose setup main would not remove may be let go of; the mark goes with a new try or a new Cancel', async () => {
    const removal = deferred<unknown>()
    pa.abandonSetup.mockResolvedValueOnce(refused('io-failed')).mockReturnValueOnce(removal.promise)
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    await store().cancel(id)
    expect(only().removeRefused).toBe(true)

    expect(store().retry(id)).toBe(true)
    expect(only().removeRefused).toBe(false)
    await settle()
    store().dismiss(id)
    expect(runs()).toHaveLength(1)

    const again = store().cancel(id)
    expect(only()).toMatchObject({ state: 'stopping', removeRefused: false })
    removal.resolve(refused('io-failed'))
    await again
    expect(only().removeRefused).toBe(true)
    // Let go of at once; what held the setup may be gone by now, so main is asked once more.
    store().dismiss(id)
    expect(runs()).toEqual([])
    expect(pa.abandonSetup).toHaveBeenCalledTimes(3)
    await settle()
    expect(runs()).toEqual([])
  })

  it('a second Cancel after a refused removal is under way as the first was, and drops the run once main removes the setup', async () => {
    pa.abandonSetup.mockResolvedValueOnce(refused('io-failed'))
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    await store().cancel(id)
    const again = store().cancel(id)
    expect(only()).toMatchObject({ state: 'stopping', removeRefused: false })
    await again
    expect(runs()).toEqual([])
    expect(pa.abandonSetup).toHaveBeenCalledTimes(2)
  })

  it('a setup named after all, once its Discard was refused, is kept when the run is let go of', async () => {
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    pa.abandonSetup.mockResolvedValueOnce(refused('io-failed'))
    const id = started(addInput())
    await settle()
    expect(only().state).toBe('named')
    await store().discard(id)
    expect(only()).toMatchObject({ state: 'named', removeRefused: true })
    store().setNaming(id, { name: 'Kept' })
    expect(only()).toMatchObject({ state: 'named', removeRefused: false, naming: { name: 'Kept' } })
    store().dismiss(id)
    await settle()
    expect(runs()).toHaveLength(1)
    expect(pa.abandonSetup).toHaveBeenCalledTimes(1)
  })

  it('a setup gone back to after its removal was refused stays when the run is let go of', async () => {
    pa.abandonSetup.mockResolvedValueOnce(refused('io-failed'))
    const id = started(addInput())
    await settle()
    await store().cancel(id)
    expect(only()).toMatchObject({ state: 'failed', removeRefused: true })
    expect(store().open('acct-1')).toBe(id)
    store().dismiss(id)
    await settle()
    expect(runs()).toEqual([])
    expect(pa.abandonSetup).toHaveBeenCalledTimes(1)
  })

  it('another person\'s setup main would not remove is not asked for again once a run of its own names it', async () => {
    show({ accounts: [account('acct-1')] })
    const signed = deferred<unknown>()
    pa.signInAgain.mockReturnValue(signed.promise)
    pa.abandonSetup.mockResolvedValueOnce(refused('io-failed'))
    const first = started(againInput())
    await settle()
    const cancelled = store().cancel(first)
    signed.resolve({ ok: true, state: 'signed-in', separateAccountId: 'acct-9' })
    await cancelled
    expect(only()).toMatchObject({ id: first, state: 'failed', removeRefused: true })
    show({ accounts: [account('acct-1')], pendingSetups: [setup('acct-9', { state: 'credentials-written' })] })
    const own = store().open('acct-9')
    expect(own).not.toBe(first)
    store().dismiss(first)
    await settle()
    expect(only()).toMatchObject({ id: own, state: 'named' })
    expect(pa.abandonSetup).toHaveBeenCalledTimes(1)
  })

  it('the mark of a refused Discard goes with a second one, and with an add main refuses: that setup stays', async () => {
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    pa.abandonSetup.mockResolvedValueOnce(refused('io-failed')).mockResolvedValueOnce(refused('io-failed'))
    const id = started(addInput())
    await settle()
    await store().discard(id)
    expect(only().removeRefused).toBe(true)
    const again = store().discard(id)
    expect(only()).toMatchObject({ state: 'stopping', removeRefused: false })
    await again
    expect(only()).toMatchObject({ state: 'named', removeRefused: true })
    pa.completeSetup.mockResolvedValueOnce(refused('io-failed'))
    await store().finish(id, CHOICE)
    expect(only()).toMatchObject({ state: 'named', removeRefused: false })
    store().dismiss(id)
    await settle()
    expect(runs()).toHaveLength(1)
    expect(pa.abandonSetup).toHaveBeenCalledTimes(2)
  })

  it('the mark goes from a run taken up from the list once its sign-in runs again', async () => {
    show({ pendingSetups: [setup('acct-1')] })
    pa.abandonSetup.mockResolvedValueOnce(refused('io-failed'))
    const id = store().open('acct-1')!
    await store().cancel(id)
    expect(only()).toMatchObject({ state: 'failed', removeRefused: true })
    show({ pendingSetups: [setup('acct-1', { signingIn: true })] })
    expect(only()).toMatchObject({ state: 'waiting', removeRefused: false })
  })

  it('a run let go of with nothing refused asks main for no removal', async () => {
    pa.signInAgain.mockResolvedValue({ ok: false, code: 'timed-out', message: 'x' })
    show({ accounts: [account('acct-1')] })
    const id = started(againInput())
    await settle()
    expect(only().state).toBe('failed')
    store().dismiss(id)
    expect(runs()).toEqual([])
    expect(pa.abandonSetup).not.toHaveBeenCalled()
  })

  it('of an add whose setup is gone already drops the run', async () => {
    pa.abandonSetup.mockResolvedValueOnce(refused('not-found'))
    const id = started(addInput())
    await settle()

    await store().cancel(id)

    expect(runs()).toEqual([])
  })

  it('while the account is being added leaves the added account alone', async () => {
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    const added = deferred<unknown>()
    pa.completeSetup.mockReturnValue(added.promise)
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    expect(only().state).toBe('checking')

    const cancelled = store().cancel(id)
    added.resolve({ ok: true, accountId: 'acct-1' })
    await cancelled

    expect(pa.abandonSetup).not.toHaveBeenCalled()
    expect(setThrowaway).toHaveBeenCalledTimes(1)
    expect(only().state).toBe('done')
  })

  it('of a run whose account cannot be added abandons it', async () => {
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    const added = deferred<unknown>()
    pa.completeSetup.mockReturnValue(added.promise)
    const id = started(addInput({ choice: CHOICE }))
    await settle()

    const cancelled = store().cancel(id)
    added.resolve(refused('invalid-value'))
    await cancelled

    expect(pa.abandonSetup).toHaveBeenCalledWith('acct-1')
    expect(runs()).toEqual([])
  })
})

describe('what the form asked', () => {
  it('is sent once, after the sign-in: the name and colour, then the throwaway and its day', async () => {
    const signed = deferred<unknown>()
    pa.signIn.mockReturnValue(signed.promise)
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    expect(pa.completeSetup).not.toHaveBeenCalled()
    expect(setThrowaway).not.toHaveBeenCalled()

    signed.resolve({ ok: true, state: 'signed-in' })
    await settle()

    expect(pa.completeSetup).toHaveBeenCalledTimes(1)
    expect(pa.completeSetup).toHaveBeenCalledWith({ accountId: 'acct-1', identity: { mode: 'new', colourKey: 'pink', friendlyName: 'Work 2' } })
    expect(setThrowaway).toHaveBeenCalledWith({ source: 'registry', id: 'acct-1', throwaway: true, throwawayUntil: '2027-01-31' })
    expect(only()).toMatchObject({ state: 'done', markFailed: null })
    await store().finish(id)
    expect(pa.completeSetup).toHaveBeenCalledTimes(1)
  })

  it('is kept when main refuses it, and the next finish is taken once', async () => {
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    pa.completeSetup.mockResolvedValueOnce(refused('invalid-value', 'That colour is not available.'))
    const id = started(addInput({ choice: CHOICE }))
    await settle()

    expect(only()).toMatchObject({ state: 'named', choice: CHOICE, why: { message: 'That colour is not available.' } })
    expect(setThrowaway).not.toHaveBeenCalled()

    const first = store().finish(id, { ...CHOICE, colourKey: 'rose', throwaway: false })
    const second = store().finish(id, CHOICE)
    await Promise.all([first, second])

    expect(pa.completeSetup).toHaveBeenCalledTimes(2)
    expect(pa.completeSetup).toHaveBeenLastCalledWith({ accountId: 'acct-1', identity: { mode: 'new', colourKey: 'rose', friendlyName: 'Work 2' } })
    expect(setThrowaway).not.toHaveBeenCalled()
    expect(only().state).toBe('done')
  })

  it('ends a run that asked no name in the small state that asks', async () => {
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    const id = started(addInput())
    await settle()

    expect(only()).toMatchObject({ state: 'named', choice: null })
    expect(pa.completeSetup).not.toHaveBeenCalled()
    await store().finish(id)
    expect(pa.completeSetup).not.toHaveBeenCalled()
  })

  it('says so when the account is added and its throwaway mark is not', async () => {
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    setThrowaway.mockResolvedValue({ ok: false, error: 'The change could not be saved. Try again.' })
    started(addInput({ choice: CHOICE }))
    await settle()

    expect(only()).toMatchObject({ state: 'done', markFailed: { why: 'The change could not be saved. Try again.' } })
  })

  it('is kept when main cannot be asked at all', async () => {
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    pa.completeSetup.mockRejectedValue(new Error('gone'))
    started(addInput({ choice: CHOICE }))
    await settle()

    expect(only()).toMatchObject({ state: 'named', choice: CHOICE, why: { code: 'internal' } })
  })
})

describe('a sign in again', () => {
  beforeEach(() => { show({ accounts: [account('acct-1')] }) })

  it('runs with the user\'s answer, asks no yes and makes no setup', async () => {
    started(againInput())
    await settle()

    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acct-1', method: 'browser', sameAccount: true })
    expect(pa.beginSetup).not.toHaveBeenCalled()
    expect(pa.setEnabled).not.toHaveBeenCalled()
  })

  it('that main finds to be another person becomes a named add; the old account gets no call', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in', separateAccountId: 'acct-9' })
    const id = started(againInput())
    await settle()

    expect(only()).toMatchObject({ kind: 'add', accountId: 'acct-9', state: 'named', separate: true, choice: null })
    await store().finish(id, CHOICE)

    expect(pa.completeSetup).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'acct-9' }))
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    for (const call of [...pa.completeSetup.mock.calls, ...pa.abandonSetup.mock.calls, ...setThrowaway.mock.calls]) {
      expect(JSON.stringify(call)).not.toContain('acct-1')
    }
  })

  it('leaves files behind as a state of its own, and ends done without them', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in', notCarriedOver: 3 })
    const id = started(againInput())
    await settle()
    expect(only()).toMatchObject({ state: 'left', notCarriedOver: 3 })

    store().dismiss(id)

    expect(runs()).toEqual([])
  })

  it.each([
    ['sign-in-changed', 'signed-in'],
    ['subject-conflict', undefined],
    ['busy', undefined],
  ])('that main refuses (%s) ends as failed with that answer', async (code) => {
    pa.signInAgain.mockResolvedValue(refused(code))
    started(againInput())
    await settle()

    expect(only()).toMatchObject({ state: 'failed', why: { code } })
  })
})

describe('the API key', () => {
  const keyRun = async (input: StartSignIn = addInput({ method: 'apiKey' })) => {
    const id = started(input)
    await settle()
    expect(only().state).toBe('key')
    return id
  }

  it('is read, emptied, sent one way under a handle and the sign-in gets the handle', async () => {
    const id = await keyRun()
    const input = field()

    void store().sendKey(id, input)
    await settle()

    expect(input.value).toBe('')
    expect(pa.issueSecretHandle).toHaveBeenCalledWith('acct-1')
    expect(pa.sendSecret).toHaveBeenCalledWith({ handle: HANDLE, secret: KEY })
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acct-1', method: 'apiKey', secretHandle: HANDLE })
    expect(only().state).toBe('checking')
  })

  it('pressed twice is sent once', async () => {
    const id = await keyRun()
    const input = field()

    void store().sendKey(id, input)
    void store().sendKey(id, input)
    await settle()

    expect(pa.issueSecretHandle).toHaveBeenCalledTimes(1)
    expect(pa.sendSecret).toHaveBeenCalledTimes(1)
  })

  it('is never sent where the run was cancelled while its handle was issued', async () => {
    const handle = deferred<unknown>()
    pa.issueSecretHandle.mockReturnValue(handle.promise)
    const id = await keyRun()
    void store().sendKey(id, field())
    await settle()

    const cancelled = store().cancel(id)
    handle.resolve({ ok: true, handle: HANDLE })
    await cancelled

    expect(pa.sendSecret).not.toHaveBeenCalled()
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(pa.abandonSetup).toHaveBeenCalledWith('acct-1')
    expect(runs()).toEqual([])
  })

  it('stays in the field where the yes is refused', async () => {
    const id = await keyRun()
    show({}, 'undecided')
    pa.setEnabled.mockResolvedValue(refused('consumers'))
    const input = field()

    await store().sendKey(id, input)

    expect(input.value).toBe(KEY)
    expect(only()).toMatchObject({ state: 'key', keyGone: false, why: { code: 'consumers' } })
    expect(pa.issueSecretHandle).not.toHaveBeenCalled()
  })

  it('has to be typed again where no handle is issued or main cannot be reached', async () => {
    const id = await keyRun()
    pa.issueSecretHandle.mockRejectedValue(new Error('gone'))
    const input = field()

    await store().sendKey(id, input)

    expect(input.value).toBe('')
    expect(only()).toMatchObject({ state: 'key', keyGone: true, why: { code: 'internal' } })
    expect(pa.sendSecret).not.toHaveBeenCalled()
  })

  it('does nothing for an empty field', async () => {
    const id = await keyRun()

    await store().sendKey(id, field(''))

    expect(pa.issueSecretHandle).not.toHaveBeenCalled()
    expect(only().state).toBe('key')
  })

  it('signs an account in again with no yes and no setup', async () => {
    show({ accounts: [account('acct-1', { authMethod: 'apiKey' })] })
    const id = await keyRun(againInput({ method: 'apiKey' }))

    void store().sendKey(id, field())
    await settle()

    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acct-1', method: 'apiKey', secretHandle: HANDLE, sameAccount: true })
    expect(pa.beginSetup).not.toHaveBeenCalled()
  })

  it('is in no store after a sign-in, a failed one and a cancelled one', async () => {
    const stores = import.meta.glob('../../../src/renderer/stores/*.ts')
    const loaded = await Promise.all(Object.values(stores).map((load) => load()))
    const hooks = loaded.flatMap((m) => Object.values(m as Record<string, unknown>))
      .filter((v): v is { getState: () => unknown } => typeof v === 'function' && typeof (v as { getState?: unknown }).getState === 'function')
    expect(hooks.length).toBeGreaterThan(20)
    const asText = () => JSON.stringify(hooks.map((h) => h.getState()), (_k, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v))
    const logged = ['log', 'info', 'warn', 'error', 'debug'].map((m) => vi.spyOn(console, m as 'log').mockImplementation(() => {}))
    const check = (holdsRun = true) => {
      const text = asText()
      if (holdsRun) expect(text).toContain('"sign-in-run-')
      for (const secret of [KEY, HANDLE]) {
        expect(text).not.toContain(secret)
        expect(JSON.stringify(logged.map((s) => s.mock.calls))).not.toContain(secret)
      }
    }
    try {
      for (const [n, answer] of [
        [1, { ok: true, state: 'signed-in' }],
        [2, refused('provider-refused')],
        [3, null],
      ] as const) {
        pa.beginSetup.mockResolvedValue({ ok: true, accountId: `acct-${n}` })
        const signed = deferred<unknown>()
        pa.signIn.mockReturnValue(signed.promise)
        const id = started(addInput({ method: 'apiKey' }))
        await settle()
        void store().sendKey(id, field())
        await settle()
        check()
        if (answer) signed.resolve(answer)
        else { const cancelled = store().cancel(id); signed.resolve(refused('cancelled')); await cancelled }
        await settle()
        check(answer !== null)
        await store().cancel(id)
      }
    } finally {
      for (const s of logged) s.mockRestore()
    }
  })
})

describe('an add main answers as failed though its account is signed in', () => {
  const signedInAnyway = { ...refused('timed-out', 'The sign-in ran out of time.'), state: 'signed-in' }
  const written = () => setup('acct-1', { state: 'credentials-written' })

  it('goes on to be named, with what the form asked, when the list shows it after the answer', async () => {
    pa.signIn.mockResolvedValue(signedInAnyway)
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    expect(only().state).toBe('failed')

    show({ pendingSetups: [written()] })

    expect(only()).toMatchObject({ state: 'named', choice: CHOICE, why: null })
    await store().finish(id)
    expect(pa.completeSetup).toHaveBeenCalledWith({ accountId: 'acct-1', identity: { mode: 'new', colourKey: 'pink', friendlyName: 'Work 2' } })
    expect(only().state).toBe('done')
  })

  it('goes on to be named when the list showed it before the answer', async () => {
    const signed = deferred<unknown>()
    pa.signIn.mockReturnValue(signed.promise)
    started(addInput({ choice: CHOICE }))
    await settle()
    show({ pendingSetups: [written()] })
    expect(only().state).toBe('waiting')

    signed.resolve(signedInAnyway)
    await settle()

    expect(only()).toMatchObject({ state: 'named', choice: CHOICE, why: null })
  })

  it('goes on to be named where a Cancel main could not take let the sign-in finish', async () => {
    const signed = deferred<unknown>()
    pa.signIn.mockReturnValue(signed.promise)
    pa.cancelSignIn.mockRejectedValueOnce(new Error('gone'))
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    await store().cancel(id)
    show({ pendingSetups: [written()] })
    // Still running: it stays as the Cancel left it.
    expect(only().state).toBe('failed')

    signed.resolve({ ok: true, state: 'signed-in' })
    await settle()

    expect(only()).toMatchObject({ state: 'named', choice: CHOICE, why: null })
  })

  it('goes on to be named where the sign-in answered signed in before the Cancel main could not take', async () => {
    const signed = deferred<unknown>()
    const cancelled = deferred<unknown>()
    pa.signIn.mockReturnValue(signed.promise)
    pa.cancelSignIn.mockReturnValueOnce(cancelled.promise)
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    const ending = store().cancel(id)
    // Signed in while the Cancel is still out: the answer is left behind.
    show({ pendingSetups: [written()] })
    signed.resolve({ ok: true, state: 'signed-in' })
    await settle()
    expect(only().state).toBe('stopping')

    cancelled.reject(new Error('gone'))
    await ending

    expect(only()).toMatchObject({ state: 'named', choice: CHOICE, why: null })
    expect(pa.completeSetup).not.toHaveBeenCalled()
    expect(pa.abandonSetup).not.toHaveBeenCalled()
  })

  it('stays failed while its setup is not signed in', async () => {
    pa.signIn.mockResolvedValue(refused('timed-out'))
    started(addInput())
    await settle()

    show({ pendingSetups: [setup('acct-1')] })

    expect(only()).toMatchObject({ state: 'failed', why: { code: 'timed-out' } })
  })

  it.each([
    ['one made here', async () => { pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' }); pa.completeSetup.mockResolvedValue(refused('invalid-value')); const id = started(addInput({ choice: CHOICE })); await settle(); return id }],
    ['one taken up from the list', async () => { show({ pendingSetups: [written()] }); return store().open('acct-1')! }],
  ])('keeps the reason a Cancel was refused, for %s', async (_name, make) => {
    const id = await make()
    show({ pendingSetups: [written()] })
    pa.abandonSetup.mockResolvedValueOnce(refused('provider-disabled', 'This provider is turned off.'))

    await store().cancel(id)
    show({ pendingSetups: [written()] })

    expect(only()).toMatchObject({ state: 'failed', why: { code: 'provider-disabled' } })
  })
})

describe('retry', () => {
  it('signs in again in the same setup, the same way', async () => {
    pa.signIn.mockResolvedValueOnce(refused('timed-out'))
    const id = started(addInput({ method: 'device' }))
    await settle()

    expect(store().retry(id)).toBe(true)
    await settle()

    expect(pa.beginSetup).toHaveBeenCalledTimes(1)
    expect(pa.signIn).toHaveBeenLastCalledWith({ accountId: 'acct-1', method: 'device' })
    expect(only()).toMatchObject({ state: 'waiting', why: null })
  })

  it('of a key goes back to the key field', async () => {
    pa.signIn.mockResolvedValue(refused('provider-refused'))
    const id = started(addInput({ method: 'apiKey' }))
    await settle()
    await store().sendKey(id, field())
    expect(only().state).toBe('failed')

    expect(store().retry(id)).toBe(true)

    expect(only()).toMatchObject({ state: 'key', why: null })
  })

  it('is refused while another sign-in is busy', async () => {
    pa.signIn.mockResolvedValueOnce(refused('timed-out'))
    const id = started(addInput())
    await settle()
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acct-2' })
    started(addInput())
    await settle()

    expect(store().retry(id)).toBe(false)

    expect(runs().find((r) => r.id === id)!.state).toBe('failed')
  })
})

describe('retry after a removal main refused', () => {
  it('starts clean: it is named as the one signing in, and a refusal as already signed in names it', async () => {
    const written = (accountId: string) => setup(accountId, { state: 'credentials-written' })
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    // The first of two: signed in, waiting to be named.
    const waiting = started(addInput())
    await settle()
    // The second: signed in; main refuses to add it, and then to remove its setup.
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acct-2' })
    pa.completeSetup.mockResolvedValueOnce(refused('invalid-value'))
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    show({ pendingSetups: [written('acct-1'), written('acct-2')] })
    pa.abandonSetup.mockResolvedValueOnce(refused('provider-disabled'))
    await store().cancel(id)
    const signed = deferred<unknown>()
    pa.signIn.mockReturnValueOnce(signed.promise)

    expect(store().retry(id)).toBe(true)
    await settle()
    // The first is being added meanwhile: the one signing in is still named before it.
    pa.completeSetup.mockReturnValue(new Promise(() => {}))
    void store().finish(waiting, CHOICE)
    await settle()
    expect(store().start(addInput())).toEqual({ ok: false, busy: { runId: id, accountId: 'acct-2' } })
    signed.resolve(refused('already-signed-in', 'This account is already signed in.'))
    await settle()

    expect(runs().find((r) => r.id === id)).toMatchObject({ state: 'named', why: null })
  })

  it('no longer says it is adding the account', async () => {
    const adding = deferred<unknown>()
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    pa.completeSetup.mockReturnValueOnce(adding.promise)
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    show({ pendingSetups: [setup('acct-1', { state: 'credentials-written' })] })
    pa.abandonSetup.mockResolvedValueOnce(refused('provider-disabled'))
    const ended = store().cancel(id)
    adding.resolve(refused('invalid-value'))
    await ended
    await settle()
    expect(only()).toMatchObject({ state: 'failed', adding: true })
    pa.signIn.mockReturnValueOnce(new Promise(() => {}))
    expect(store().retry(id)).toBe(true)
    expect(only().adding).toBe(false)
  })
})

describe('a setup or account that left the list', () => {
  it('drops its run, but not before the run was ever listed', async () => {
    pa.signIn.mockResolvedValue(refused('timed-out'))
    started(addInput())
    await settle()

    show()
    expect(only().state).toBe('failed')
    show({ pendingSetups: [setup('acct-1')] })
    show()

    expect(runs()).toEqual([])
  })

  it('drops the run of an account that is gone, and keeps it over a list main cannot read', async () => {
    show({ accounts: [account('acct-1')] })
    started(againInput())
    await settle()

    show({ registry: { mode: 'recovery', reason: 'unreadable' } })
    expect(runs()).toHaveLength(1)
    show({ accounts: [account('acct-1', { lifecycle: 'archived' })] })

    expect(runs()).toEqual([])
  })

  it('drops the run of a new account\'s setup finished elsewhere', async () => {
    pa.signIn.mockResolvedValue(refused('timed-out'))
    show({ pendingSetups: [setup('acct-1')] })
    started(addInput())
    await settle()
    show({ pendingSetups: [setup('acct-1')] })

    show({ accounts: [account('acct-1')] })

    expect(runs()).toEqual([])
  })
})

describe('a key main turns down', () => {
  const keyRun = async () => {
    const id = started(addInput({ method: 'apiKey' }))
    await settle()
    return id
  }

  it.each(['secret-invalid', 'secret-unavailable'])('is asked again on the key field, with main\'s answer kept (%s)', async (code) => {
    pa.signIn.mockResolvedValue(refused(code, 'No.'))
    const id = await keyRun()

    await store().sendKey(id, field())

    expect(only()).toMatchObject({ state: 'key', why: { code }, keyGone: true })
    pa.signIn.mockReturnValue(new Promise(() => {}))
    void store().sendKey(id, field())
    await settle()
    expect(pa.issueSecretHandle).toHaveBeenCalledTimes(2)
    expect(only().state).toBe('checking')
  })

  it('that the provider refuses is a failed sign-in', async () => {
    pa.signIn.mockResolvedValue(refused('provider-refused', 'No.'))
    const id = await keyRun()

    await store().sendKey(id, field())

    expect(only()).toMatchObject({ state: 'failed', why: { code: 'provider-refused' } })
  })
})

describe('a setup or sign-in taken up from the list', () => {
  it('says it was taken up, as a run started here does not', async () => {
    show({ pendingSetups: [setup('acct-4', { signingIn: true })] })
    store().open('acct-4')
    expect(only().takenUp).toBe(true)

    _resetSignInRunStoreForTest()
    show()
    started(addInput())
    expect(only().takenUp).toBe(false)
  })

  it('is shown as waiting, and Cancel stops it, waits for main to end it and abandons', async () => {
    show({ pendingSetups: [setup('acct-1', { signingIn: true })] })
    const id = store().open('acct-1')!
    expect(only()).toMatchObject({ id, kind: 'add', state: 'waiting', accountId: 'acct-1', choice: null })

    const cancelled = store().cancel(id)
    await settle()
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acct-1')
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    show({ pendingSetups: [setup('acct-1')] })
    await cancelled

    expect(pa.abandonSetup).toHaveBeenCalledWith('acct-1')
    expect(runs()).toEqual([])
  })

  it('does not wait for ever for main to say it has ended', async () => {
    vi.useFakeTimers()
    show({ pendingSetups: [setup('acct-1', { signingIn: true })] })
    const id = store().open('acct-1')!

    const cancelled = store().cancel(id)
    await vi.advanceTimersByTimeAsync(ADOPTED_STOP_MS + 1)
    await cancelled

    expect(runs()).toEqual([])
  })

  it('ends as the list says: named once signed in, failed while not', async () => {
    show({ pendingSetups: [setup('acct-1', { signingIn: true })] })
    store().open('acct-1')

    show({ pendingSetups: [setup('acct-1')] })
    expect(only().state).toBe('failed')
    show({ pendingSetups: [setup('acct-1', { state: 'credentials-written' })] })

    expect(only().state).toBe('named')
  })

  it('records the yes before it adds a setup signed in earlier', async () => {
    show({ pendingSetups: [setup('acct-1', { state: 'credentials-written' })] }, 'undecided')
    const id = store().open('acct-1')!
    expect(only().state).toBe('named')

    await store().finish(id, CHOICE)

    expect(pa.setEnabled).toHaveBeenCalledWith('codex', true)
    expect(only().state).toBe('done')
  })

  it('takes a sign in again under way, forgets it when it ends and never retries it', async () => {
    show({ accounts: [account('acct-1', { signingIn: true })] })
    pa.cancelSignIn.mockRejectedValueOnce(new Error('gone'))
    const id = store().open('acct-1')!
    expect(only()).toMatchObject({ kind: 'again', state: 'waiting' })

    await store().cancel(id)
    expect(only().state).toBe('failed')
    expect(store().retry(id)).toBe(false)
    show({ accounts: [account('acct-1', { signingIn: true })] })
    expect(only().state).toBe('waiting')
    show({ accounts: [account('acct-1')] })

    expect(runs()).toEqual([])
    expect(pa.signInAgain).not.toHaveBeenCalled()
  })

  it('forgets a sign in again that moved on once the list shows it ended', () => {
    show({ accounts: [account('acct-1', { signingIn: true })] })
    store().open('acct-1')
    emit!({ accountId: 'acct-1', text: '', phase: 'carrying-history' })
    show({ accounts: [account('acct-1', { signingIn: true })] })
    expect(only()).toMatchObject({ state: 'moving', phase: 'carrying-history' })

    show({ accounts: [account('acct-1')] })

    expect(runs()).toEqual([])
    expect(store().start(addInput()).ok).toBe(true)
  })

  it('gives the run that is making a setup, not a second one, while beginSetup has not answered', async () => {
    const made = deferred<{ ok: true; accountId: string }>()
    pa.beginSetup.mockReturnValue(made.promise)
    const id = started(addInput())
    await settle()
    // Main lists the setup before its answer arrives.
    show({ pendingSetups: [setup('acct-1')] })

    expect(store().open('acct-1')).toBe(id)
    made.resolve({ ok: true, accountId: 'acct-1' })
    await settle()

    expect(only()).toMatchObject({ id, accountId: 'acct-1' })
  })

  it('takes up a setup listed before a run began making its own', async () => {
    show({ pendingSetups: [setup('acct-old')] })
    pa.beginSetup.mockReturnValue(new Promise(() => {}))
    const id = started(addInput())
    await settle()

    const old = store().open('acct-old')

    expect(old).not.toBe(id)
    expect(runs().find((r) => r.id === old)).toMatchObject({ accountId: 'acct-old', state: 'failed' })
  })

  it('takes nothing but a new account\'s own setup or a sign-in under way, and each once', () => {
    show({
      accounts: [account('acct-idle')],
      pendingSetups: [
        setup('acct-ext', { external: true }),
        setup('acct-staged', { replacesAccountId: 'acct-idle' }),
        setup('acct-gone', { state: 'discarding' }),
        setup('acct-going', { discardRunning: true }),
        setup('acct-1'),
      ],
    })

    for (const id of ['acct-idle', 'acct-ext', 'acct-staged', 'acct-gone', 'acct-going', 'acct-nothing']) expect(store().open(id), id).toBeNull()
    const first = store().open('acct-1')
    expect(store().open('acct-1')).toBe(first)
    expect(runs()).toHaveLength(1)
  })
})

describe('discard and dismiss', () => {
  it('discard abandons a setup that is not signing in, and keeps the run with main\'s reason when it cannot', async () => {
    show({ pendingSetups: [setup('acct-1', { state: 'credentials-written' })] })
    pa.abandonSetup.mockResolvedValueOnce(refused('capability-disabled', 'Not here.'))
    const id = store().open('acct-1')!

    await store().discard(id)
    expect(only()).toMatchObject({ state: 'named', why: { message: 'Not here.' } })
    await store().discard(id)

    expect(pa.abandonSetup).toHaveBeenCalledTimes(2)
    expect(runs()).toEqual([])
  })

  it('discard touches neither a busy run nor a sign in again', async () => {
    const id = started(addInput())
    await settle()
    await store().discard(id)
    expect(only().state).toBe('waiting')

    await store().cancel(id)
    show({ accounts: [account('acct-1')] })
    pa.abandonSetup.mockClear()
    pa.signInAgain.mockResolvedValue(refused('busy'))
    const again = started(againInput())
    await settle()
    await store().discard(again)

    expect(pa.abandonSetup).not.toHaveBeenCalled()
  })

  it('dismiss forgets a run that holds nothing to lose, and no other', async () => {
    const id = started(addInput({ choice: CHOICE }))
    await settle()
    store().dismiss(id)
    expect(runs()).toHaveLength(1)

    pa.signIn.mockResolvedValue(refused('timed-out'))
    await store().cancel(id)
    const failed = started(addInput({ choice: CHOICE }))
    await settle()
    store().dismiss(failed)
    expect(only()).toMatchObject({ state: 'failed', choice: CHOICE })

    await store().cancel(failed)
    show({ accounts: [account('acct-1')] })
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    const again = started(againInput())
    await settle()
    store().dismiss(again)

    expect(runs()).toEqual([])
  })
})
