// @vitest-environment jsdom
//
// What ends a user's operation happens when a page REALLY closes, not when it
// is hidden (2.1.3-beta.39, One page tab, PR 1). A hidden page's effects are
// all cleaned up (components/PageHost.tsx); two cleanups under the pages end
// something the user started, and a plain cleanup would end it a tick after the
// user switched to a session tab:
//   - the GitHub device sign-in's cancel (OAuthDeviceFlow), and
//   - the account sign-in's undo (the sign-in window, accounts/sign-in/SignInWindow).
// And two refs a cleanup cleared, and nothing set again, would drop every
// answer a page read after a hide and a show:
//   - useAccountSessions' alive, and
//   - AddMachinePanel's mounted.
// The same two refs sit in the two Machines hooks (useRemoteMachines,
// useThisComputer): an action the user started on the page (Check, the self
// test, Remove ...) that is answered while the page is hidden must still end
// its busy state, or the page is found stuck on "Checking" when it is shown.
import React, { type ReactElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsSnapshot, ProviderInstallationView } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// ---------------------------------------------------------------- the bridge
const oauthCancel = vi.fn(async (_flowId: string) => ({ ok: true }))
let answerPoll: (r: unknown) => void = () => {}
const oauthPoll = vi.fn(() => new Promise((resolve) => { answerPoll = resolve }))

const ok = () => Promise.resolve({ ok: true })
let finishSignIn: (r: unknown) => void = () => {}
const pa = {
  snapshot: vi.fn(),
  onChanged: vi.fn(() => () => {}),
  setEnabled: vi.fn(ok),
  beginSetup: vi.fn(),
  issueSecretHandle: vi.fn(),
  sendSecret: vi.fn(),
  signIn: vi.fn(),
  onSignInOutput: vi.fn(() => () => {}),
  cancelSignIn: vi.fn(ok),
  completeSetup: vi.fn(),
  abandonSetup: vi.fn(ok),
  addToPath: vi.fn(),
}
// The sign-in output the app pushes: only a handler that is registered when the line is pushed hears it.
const outputHandlers = new Set<(ev: unknown) => void>()
const pushOutput = (ev: unknown) => { for (const h of [...outputHandlers]) h(ev) }
let answerMapHere: (r: unknown) => void = () => {}
let answerMemoryOf: (r: unknown) => void = () => {}
let machinesState: unknown = { machines: [] }
let answerCheck: (r: unknown) => void = () => {}
let answerSelfTest: (r: unknown) => void = () => {}
let answerRemove: (r: unknown) => void = () => {}
const bridge = () => ({
  github: { oauthPoll, oauthCancel },
  providerAccounts: pa,
  machines: {
    status: vi.fn(async () => ({ sessions: [], helper: { state: 'ready' } })),
    tools: vi.fn(async () => ({ ok: true, reading: { at: 0, tools: [] } })),
    runSelfTest: vi.fn(() => new Promise((resolve) => { answerSelfTest = resolve })),
    remote: {
      sessions: vi.fn(async () => ({ machines: [] })),
      state: vi.fn(async () => machinesState),
      check: vi.fn(() => new Promise((resolve) => { answerCheck = resolve })),
      remove: vi.fn(() => new Promise((resolve) => { answerRemove = resolve })),
      memory: vi.fn(() => new Promise((resolve) => { answerMemoryOf = resolve })),
    },
  },
  memory: { map: vi.fn(() => new Promise((resolve) => { answerMapHere = resolve })) },
  accounts: { sessions: vi.fn(async () => []) },
  config: { save: vi.fn().mockResolvedValue(undefined) },
})

const { PageHost } = await import('../../../src/renderer/components/PageHost')
const { usePageCloseEffect } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { default: OAuthDeviceFlow } = await import('../../../src/renderer/components/github/config/OAuthDeviceFlow')
const { SignInWindow } = await import('../../../src/renderer/components/accounts/sign-in/SignInWindow')
const { _resetSignInRunStoreForTest } = await import('../../../src/renderer/stores/signInRunStore')
const { useAccountSessions } = await import('../../../src/renderer/components/accounts/useAccountSessions')
const { AddMachinePanel } = await import('../../../src/renderer/components/machines/AddMachinePanel')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const { PageToast } = await import('../../../src/renderer/components/machines/parts')
const { useRemoteMachines } = await import('../../../src/renderer/components/machines/useRemoteMachines')
const { useThisComputer } = await import('../../../src/renderer/components/machines/useThisComputer')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { PathHintNotice } = await import('../../../src/renderer/onboarding/PathHintNotice')
const { useMemoryMap, forgetMemoryReadings } = await import('../../../src/renderer/components/memory/useMemoryMap')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = bridge()
  oauthCancel.mockClear()
  oauthPoll.mockClear()
  for (const fn of Object.values(pa)) fn.mockReset()
  pa.onChanged.mockImplementation(() => () => {})
  outputHandlers.clear()
  pa.onSignInOutput.mockImplementation((h: (ev: unknown) => void) => { outputHandlers.add(h); return () => { outputHandlers.delete(h) } })
  forgetMemoryReadings()
  pa.cancelSignIn.mockImplementation(ok)
  pa.abandonSetup.mockImplementation(ok)
  pa.setEnabled.mockImplementation(ok)
  machinesState = { machines: [] }
  vi.spyOn(console, 'error').mockImplementation(() => {})
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
  _resetSignInRunStoreForTest()
})

const settle = async (ms = 0) => {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}
const show = (el: ReactElement | null, shown: boolean) => act(async () => { root.render(el ? <PageHost shown={shown}>{el}</PageHost> : null) })
const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

// ----------------------------------------------- the GitHub device sign-in
describe('the GitHub device sign-in (OAuthDeviceFlow) in a page', () => {
  const flow = { flowId: 'flow-1', userCode: 'ABCD-1234', verificationUri: 'https://example.invalid/device', interval: 5, expiresIn: 900 }
  const card = (onDone = vi.fn()) => <OAuthDeviceFlow flow={flow} onDone={onDone} onCancel={() => {}} />

  it('hidden for 10 s: no cancel is sent, and the one poll is kept', async () => {
    await show(card(), true)
    await settle()
    expect(oauthPoll).toHaveBeenCalledTimes(1)
    await show(card(), false)
    await settle(10_000)
    expect(oauthCancel).not.toHaveBeenCalled()
    await show(card(), true)
    await settle(10_000)
    expect(oauthCancel).not.toHaveBeenCalled()
    expect(oauthPoll, 'the same poll, not a second one').toHaveBeenCalledTimes(1)
  })

  it('closed while shown: the cancel is sent, once', async () => {
    await show(card(), true)
    await settle()
    await show(null, true)
    await settle(10)
    expect(oauthCancel).toHaveBeenCalledTimes(1)
    expect(oauthCancel).toHaveBeenCalledWith('flow-1')
  })

  it('closed while hidden: the cancel is sent, once', async () => {
    await show(card(), true)
    await settle()
    await show(card(), false)
    await settle(10_000)
    expect(oauthCancel).not.toHaveBeenCalled()
    await show(null, false)
    await settle(10)
    expect(oauthCancel).toHaveBeenCalledTimes(1)
    expect(oauthCancel).toHaveBeenCalledWith('flow-1')
  })

  it('a sign-in that finishes while the page is hidden is taken when it is shown again', async () => {
    const onDone = vi.fn()
    await show(card(onDone), true)
    await settle()
    await show(card(onDone), false)
    await settle(1000)
    await act(async () => { answerPoll({ ok: true, profileId: 'profile-1' }) })
    await settle()
    expect(onDone, 'nothing happens on a page nobody sees').not.toHaveBeenCalled()
    await show(card(onDone), true)
    await settle()
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(oauthCancel, 'a finished sign-in is never cancelled').not.toHaveBeenCalled()
  })
})

// ------------------------------------------------ the account sign-in (Add account)
describe('the account sign-in (the sign-in window, Add account) in a page', () => {
  const cap = { enabled: true, labelExperimental: false }
  // The provider whose add-account dialog has a device sign-in: the second one PROVIDER_IDS lists (this file names no provider by its word: the WP1 gate, P13).
  const providerId = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
  const provider: ProviderInstallationView = {
    providerId, displayName: 'Second provider', enabled: true, preference: 'on', discoveryState: 'found', version: '0.155.1', compatibility: 'supported', managedAccounts: true,
    signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
  }
  const snapshot: AccountsSnapshot = {
    revision: 1, registry: { mode: 'ready' }, providers: [provider], identities: [], groups: [], accounts: [], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
  }
  const dialog = (
    <SignInWindow providerId={providerId} open={{ kind: 'add' }} onClose={() => {}} />
  )
  const startDeviceSignIn = async () => {
    useProviderAccountsStore.setState({ snapshot, loaded: true })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(() => Promise.resolve()) } as never)
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise((r) => { finishSignIn = r }))
    await show(dialog, true)
    await settle()
    await act(async () => { q('sign-in-way-device')!.click() })
    await act(async () => { q('sign-in-continue')!.click() })
    await settle()
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-new', method: 'device' })
  }

  it('hidden for 10 s: the sign-in is not cancelled and the setup is not abandoned', async () => {
    await startDeviceSignIn()
    await show(dialog, false)
    await settle(10_000)
    expect(pa.cancelSignIn).not.toHaveBeenCalled()
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    await show(dialog, true)
    await settle(10_000)
    expect(pa.cancelSignIn).not.toHaveBeenCalled()
    expect(pa.abandonSetup).not.toHaveBeenCalled()
  })

  it('closed while shown: the sign-in is cancelled and the setup abandoned', async () => {
    pa.cancelSignIn.mockImplementation(async () => { finishSignIn({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    await startDeviceSignIn()
    await show(null, true)
    await settle(10)
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acc-new')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-new')
  })

  it('closed while hidden: the sign-in is cancelled and the setup abandoned', async () => {
    pa.cancelSignIn.mockImplementation(async () => { finishSignIn({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    await startDeviceSignIn()
    await show(dialog, false)
    await settle(10_000)
    expect(pa.cancelSignIn).not.toHaveBeenCalled()
    await show(null, false)
    await settle(10)
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acc-new')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-new')
  })

  it('a sign-in that finishes while the page is hidden is not dropped: the dialog goes on when it is shown', async () => {
    await startDeviceSignIn()
    await show(dialog, false)
    await settle(1000)
    pa.completeSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    await act(async () => { finishSignIn({ ok: true, state: 'signed-in' }) })
    await settle()
    await show(dialog, true)
    await settle()
    expect(q('sign-in-name'), 'the naming step').toBeTruthy()
  })
})

// ------------------------------------------- the two refs a cleanup cleared
describe('what a page reads after a hide and a show lands on the page', () => {
  function Sessions() {
    const d = useAccountSessions([])
    return <div data-testid="machine-names">{JSON.stringify(d.machineNames)}</div>
  }

  it('Accounts: the sessions hook (alive) takes the answers of its next reads', async () => {
    machinesState = { machines: [{ did: 'd1', label: 'build-box', target: 'dev@build-box.example:22' }] }
    await show(<Sessions />, true)
    await settle()
    expect(q('machine-names')!.textContent).toContain('build-box')

    await show(<Sessions />, false)
    await settle(1000)
    machinesState = { machines: [{ did: 'd2', label: 'lab-box', target: 'ops@lab-box.example:22' }] }
    await show(<Sessions />, true)
    await settle()
    expect(q('machine-names')!.textContent).toContain('lab-box')
  })

  it('the Add machine panel (mounted) takes the answer of its key file picker', async () => {
    const pick = vi.fn(async () => '/keys/id_ed25519')
    const Panel = () => (
      <AddMachinePanel
        fill={[]} passwordConfigs={new Set()} addedAt={() => undefined} nameOf={() => undefined}
        onConnect={async () => null} onInstall={async () => ({ ok: true, message: '' })} onRename={async () => ({ ok: true, message: '' })}
        onOpen={() => {}} onAdded={() => {}} onCancel={() => {}} onPickKeyFile={pick}
      />
    )
    await show(<Panel />, true)
    await settle()
    await show(<Panel />, false)
    await settle(1000)
    await show(<Panel />, true)
    await settle()
    await act(async () => { q('machines-add-key-browse')!.click() })
    await settle()
    expect(pick).toHaveBeenCalledTimes(1)
    expect((q('machines-add-key-file') as HTMLInputElement).value).toBe('/keys/id_ed25519')
  })
})

// ----------------------------------------------------- what a show does to the page
describe('a page shown again does not take what the user is doing from them', () => {
  it('the Add machine panel does not pull the focus back to its first field at a show', async () => {
    const Panel = () => (
      <AddMachinePanel
        fill={[]} passwordConfigs={new Set()} addedAt={() => undefined} nameOf={() => undefined}
        onConnect={async () => null} onInstall={async () => ({ ok: true, message: '' })} onRename={async () => ({ ok: true, message: '' })}
        onOpen={() => {}} onAdded={() => {}} onCancel={() => {}} onPickKeyFile={async () => null}
      />
    )
    await show(<Panel />, true)
    await settle()
    const elsewhere = q('machines-add-key-browse')!
    elsewhere.focus()
    expect(document.activeElement).toBe(elsewhere)
    await show(<Panel />, false)
    await settle()
    await show(<Panel />, true)
    await settle()
    expect(document.activeElement, 'the field the user was on keeps the focus').toBe(elsewhere)
  })

  it('a toast that has had its time while the page was hidden is gone when the page is shown, not shown again', async () => {
    const gone = vi.fn()
    const toast = { id: 1, ok: true, text: 'Saved' }
    const Page = () => <PageToast toast={toast} onGone={gone} />
    await show(<Page />, true)
    await settle(1000)
    expect(gone, 'one second into its four').not.toHaveBeenCalled()
    await show(<Page />, false)
    await settle(10 * 60_000)
    await show(<Page />, true)
    await settle(0)
    expect(gone, 'its time was up long ago').toHaveBeenCalled()
  })

  it('a toast shown, hidden for a moment and shown again keeps the rest of its time', async () => {
    const gone = vi.fn()
    const toast = { id: 2, ok: true, text: 'Saved' }
    const Page = () => <PageToast toast={toast} onGone={gone} />
    await show(<Page />, true)
    await settle(1000)
    await show(<Page />, false)
    await settle(500)
    await show(<Page />, true)
    await settle(1000)
    expect(gone, 'about two and a half seconds in').not.toHaveBeenCalled()
    await settle(3000)
    expect(gone).toHaveBeenCalledTimes(1)
  })
})

// ----------------------------------------------------------- the hook itself
describe('usePageCloseEffect', () => {
  const closed = vi.fn()
  beforeEach(() => closed.mockClear())
  function Part({ tag = 'a' }: { tag?: string }) {
    usePageCloseEffect(() => closed(tag))
    return <span data-testid="part">{tag}</span>
  }

  it('outside a page it is a plain unmount effect: nothing while mounted, once when it goes', async () => {
    await act(async () => { root.render(<Part />) })
    await settle(1000)
    expect(closed).not.toHaveBeenCalled()
    await act(async () => { root.render(null) })
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('in a page: not at a hide, not at a show', async () => {
    await show(<Part />, true)
    await show(<Part />, false)
    await show(<Part />, true)
    await show(<Part />, false)
    await show(<Part />, true)
    await settle(10_000)
    expect(closed).not.toHaveBeenCalled()
  })

  it('in a page, shown: once when the page closes', async () => {
    await show(<Part />, true)
    await show(null, true)
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('in a page, hidden: once when the page closes', async () => {
    await show(<Part />, true)
    await show(<Part />, false)
    expect(closed).not.toHaveBeenCalled()
    await show(null, false)
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('hidden, shown, hidden again: still once, at the close', async () => {
    await show(<Part />, true)
    await show(<Part />, false)
    await show(<Part />, true)
    await show(<Part />, false)
    await show(null, false)
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('a part that leaves while its page stays on screen runs it then', async () => {
    function Page({ withPart }: { withPart: boolean }) { return <div>{withPart ? <Part /> : null}</div> }
    await show(<Page withPart />, true)
    await show(<Page withPart={false} />, true)
    expect(closed).toHaveBeenCalledTimes(1)
    await show(null, true)
    expect(closed, 'the page closing owes nothing more').toHaveBeenCalledTimes(1)
  })

  it('runs the function as it is at that moment, not as it was when the part mounted', async () => {
    await show(<Part tag="first" />, true)
    await show(<Part tag="second" />, true)
    await show(null, true)
    expect(closed).toHaveBeenCalledWith('second')
  })

  it('two parts in one page each get their own call at the close', async () => {
    await show(<><Part tag="one" /><Part tag="two" /></>, false)
    await show(<><Part tag="one" /><Part tag="two" /></>, true)
    await show(<><Part tag="one" /><Part tag="two" /></>, false)
    await show(null, false)
    expect(closed.mock.calls.map((c) => c[0]).sort()).toEqual(['one', 'two'])
  })
})

// ----------------------------------------------- Machines: an action answered while hidden
describe('Machines: an action started on the page and answered while it is hidden', () => {
  let remote: ReturnType<typeof useRemoteMachines>
  let local: ReturnType<typeof useThisComputer>
  function Probe() {
    remote = useRemoteMachines(true)
    local = useThisComputer(true)
    return (
      <div
        data-testid="probe"
        data-checking={[...remote.checking].join(',')}
        data-busy={String(remote.busy)}
        data-local-busy={String(local.busy)}
        data-self-test={local.selfTest ? 'result' : ''}
      />
    )
  }
  const probe = () => q('probe')!.dataset

  it('Check: no longer "checking" when the page is shown again', async () => {
    await show(<Probe />, true)
    await settle()
    await act(async () => { void remote.check('d1') })
    await settle()
    expect(probe().checking).toBe('d1')

    await show(<Probe />, false)
    await settle()
    await act(async () => { answerCheck({ ok: true, message: '' }) })
    await settle()
    await show(<Probe />, true)
    await settle()
    expect(probe().checking, 'the machine is not left on Checking').toBe('')
  })

  it('a machine action (remove, rename, sign out ...): the page is not left busy', async () => {
    await show(<Probe />, true)
    await settle()
    let done = false
    await act(async () => { void remote.remove('d1', false).then(() => { done = true }) })
    await settle()
    expect(probe().busy).toBe('true')

    await show(<Probe />, false)
    await settle()
    await act(async () => { answerRemove({ ok: true, message: '' }) })
    await settle()
    await show(<Probe />, true)
    await settle()
    expect(done).toBe(true)
    expect(probe().busy, 'every action on the page is not left disabled').toBe('false')
  })

  it('the self test: its busy state ends and its result is kept', async () => {
    await show(<Probe />, true)
    await settle()
    await act(async () => { void local.runSelfTest() })
    await settle()
    expect(probe().localBusy).toBe('self-test')

    await show(<Probe />, false)
    await settle()
    await act(async () => { answerSelfTest({ ok: true, at: 1, detailCode: 'self-test-ok', detail: 'fine' }) })
    await settle()
    await show(<Probe />, true)
    await settle()
    expect(probe().localBusy, 'not left running').toBe('null')
    expect(probe().selfTest, 'the result it came back with').toBe('result')
  })

  it('closed while hidden, an answer that lands after the close touches nothing (no update on a part that is gone)', async () => {
    await show(<Probe />, true)
    await settle()
    await act(async () => { void remote.check('d1') })
    await show(<Probe />, false)
    await show(null, false)
    const errors = vi.mocked(console.error).mock.calls.length
    await act(async () => { answerCheck({ ok: true, message: '' }) })
    await settle()
    expect(vi.mocked(console.error).mock.calls.length).toBe(errors)
  })
})

// ------------------------------------------- the Add machine panel, opened for a tab
describe('the Add machine panel opened from a tab (Install): what the reader did in it is kept', () => {
  const initial = { configId: 'c1', label: 'App', target: 'dev@build-box.example:22', host: 'build-box.example', user: 'dev', port: 22, inactive: false }
  let connectAnswer: (r: unknown) => void = () => {}
  const panel = (extra: { onPickKeyFile?: () => Promise<string | null> } = {}) => (
    <AddMachinePanel
      fill={[]} passwordConfigs={new Set()} addedAt={() => undefined} nameOf={() => undefined}
      onConnect={() => new Promise((resolve) => { connectAnswer = resolve as never })}
      onInstall={async () => ({ ok: true, message: '' })} onRename={async () => ({ ok: true, message: '' })}
      onOpen={() => {}} onAdded={() => {}} onCancel={() => {}} onPickKeyFile={extra.onPickKeyFile ?? (async () => null)} initial={initial}
    />
  )
  const type = async (id: string, value: string) => {
    const el = q(id) as HTMLInputElement
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
  }

  it('is filled with the config once; a user and a key file the reader changed are there when the page is shown again', async () => {
    const el = panel({ onPickKeyFile: async () => '/keys/id_ed25519' })
    await show(el, true)
    await settle()
    expect((q('machines-add-host') as HTMLInputElement).value, 'filled from the config').toBe('build-box.example')
    await type('machines-add-user', 'ops')
    await act(async () => { q('machines-add-key-browse')!.click() })
    await settle()
    expect((q('machines-add-key-file') as HTMLInputElement).value).toBe('/keys/id_ed25519')

    await show(el, false)
    await settle(1000)
    await show(el, true)
    await settle()
    expect((q('machines-add-user') as HTMLInputElement).value, 'the user the reader wrote').toBe('ops')
    expect((q('machines-add-key-file') as HTMLInputElement).value, 'the key file they picked').toBe('/keys/id_ed25519')
  })

  it('a Connect answered while the page is hidden: the install question is there when it is shown, not the form', async () => {
    const el = panel()
    await show(el, true)
    await settle()
    await act(async () => { q('machines-add-submit')!.click() })
    await settle()
    await show(el, false)
    await settle()
    await act(async () => {
      connectAnswer({
        ok: true, kind: 'new',
        seen: { target: initial.target, hostName: 'build-box', kind: 'linux', os: 'Ubuntu 24.04', arch: 'x86-64' },
        ask: { ok: true, token: 't1', target: initial.target, details: ['one thing'] },
      })
    })
    await settle()
    await show(el, true)
    await settle()
    expect(q('remote-consent'), 'the question').not.toBeNull()
    expect(q('machines-add-submit'), 'not the form again, with Connect enabled beside a running install').toBeNull()
  })
})

// ---------------------------------- the sign-in output belongs to the sign-in
describe('an account sign-in goes on while its page is hidden: what it prints is kept', () => {
  const cap = { enabled: true, labelExperimental: false }
  const providerId = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
  const provider: ProviderInstallationView = {
    providerId, displayName: 'Second provider', enabled: true, preference: 'on', discoveryState: 'found', version: '0.155.1', compatibility: 'supported', managedAccounts: true,
    signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
  }
  const snapshot: AccountsSnapshot = {
    revision: 1, registry: { mode: 'ready' }, providers: [provider], identities: [], groups: [], accounts: [], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
  }
  const dialog = <SignInWindow providerId={providerId} open={{ kind: 'add' }} onClose={() => {}} />

  it('an address and a code printed while the page is hidden are drawn when it is shown', async () => {
    useProviderAccountsStore.setState({ snapshot, loaded: true })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(() => Promise.resolve()) } as never)
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise((r) => { finishSignIn = r }))
    await show(dialog, true)
    await settle()
    await act(async () => { q('sign-in-way-device')!.click() })
    await act(async () => { q('sign-in-continue')!.click() })
    await settle()
    expect(outputHandlers.size, 'the sign-in listens').toBe(1)

    await show(dialog, false)
    await settle(1000)
    pushOutput({ accountId: 'acc-new', text: 'Open https://example.invalid/device and enter ABCD-1234' })
    await settle()
    await show(dialog, true)
    await settle()
    expect(q('sign-in-address')?.textContent).toBe('example.invalid/device')
    expect(document.body.textContent).toContain('ABCD-1234')
  })

  // The store listens, not the window: once for the app's life, however many windows open and close.
  it('the output is listened for once, however many sign-ins open and close', async () => {
    useProviderAccountsStore.setState({ snapshot, loaded: true })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(() => Promise.resolve()) } as never)
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise((r) => { finishSignIn = r }))
    pa.cancelSignIn.mockImplementation(async () => { finishSignIn({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    for (const round of [1, 2]) {
      await show(dialog, true)
      await settle()
      await act(async () => { q('sign-in-way-device')!.click() })
      await act(async () => { q('sign-in-continue')!.click() })
      await settle()
      expect(outputHandlers.size, `round ${round}`).toBe(1)
      await show(null, false)
      await settle(10)
    }
    expect(outputHandlers.size).toBe(1)
  })
})

// ------------------------------------------ Add it to PATH, answered while hidden
describe('Add it to PATH: an answer that lands while the page is hidden', () => {
  it('the notice is not left on Adding, and a refusal is drawn', async () => {
    let answerAdd: (r: unknown) => void = () => {}
    pa.addToPath.mockImplementation(() => new Promise((resolve) => { answerAdd = resolve }))
    const hint = { kind: 'add-to-path' as const, folder: 'C:\\Tools\\bin' }
    const el = <PathHintNotice hint={hint} toolName="The tool" providerId={DEFAULT_PROVIDER_ID} testIdPrefix="t" />
    await show(el, true)
    await settle()
    await act(async () => { q('t-path-add')!.click() })
    await settle()
    expect((q('t-path-add') as HTMLButtonElement).disabled, 'adding').toBe(true)

    await show(el, false)
    await settle()
    await act(async () => { answerAdd({ ok: false, message: 'Access is denied.' }) })
    await settle()
    await show(el, true)
    await settle()
    expect((q('t-path-add') as HTMLButtonElement).disabled, 'pressable again').toBe(false)
    expect(q('t-path-error')?.textContent, 'the reason').toContain('Access is denied.')
  })
})

// ------------------------------------------------- the Memory page's reading
describe('Memory: a reading that lands while the page is hidden', () => {
  it('is kept: a read of This computer that ended while hidden is on the page when a slower machine finishes after the show', async () => {
    const machine = { did: 'd1', label: 'build-box', target: 'dev@build-box.example:22', checked: true } as never
    useHostAccountsStore.setState({ machines: [machine], load: vi.fn(async () => {}) } as never)
    let seen: ReturnType<typeof useMemoryMap>
    function Probe() {
      seen = useMemoryMap()
      return <div data-testid="mm" data-here={seen.readings.here ? 'read' : ''} data-reading={String(seen.reading)} />
    }
    await show(<Probe />, true)
    await settle()
    expect(q('mm')!.dataset.reading).toBe('true')
    await show(<Probe />, false)
    await settle()
    const read = { sep: '/', globalPath: '~/.claude/CLAUDE.md', global: { lines: 2, bytes: 40 }, truncated: false, at: 1, projects: [] }
    await act(async () => { answerMapHere({ ok: true, read }) })
    await settle()
    await show(<Probe />, true)
    await settle()
    await act(async () => { answerMemoryOf({ ok: false, why: 'no-answer' }) })
    await settle()
    expect(q('mm')!.dataset.here, 'This computer is read').toBe('read')
    expect(q('mm')!.dataset.reading, 'and the reading is over').toBe('false')
  })
})
