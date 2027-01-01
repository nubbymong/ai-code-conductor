// @vitest-environment jsdom
// "After an update" as one boot turn: its pages, its marks, and a machine set up from its row. Main is a stand-in.
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { $, all, click, install, mount, settle, text, type, unmount } from './update-mount'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { UpdateFlow } from '../../../src/renderer/setup/UpdateFlow'
import { useAppMetaStore } from '../../../src/renderer/stores/appMetaStore'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { useTabLinkStore } from '../../../src/renderer/stores/tabLinkStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useRemoteSignInStore } from '../../../src/renderer/stores/remoteSignInStore'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { canStop, resetMachineSetup, useMachineSetupStore } from '../../../src/renderer/stores/machineSetupStore'
import { useDetachedRemotesStore } from '../../../src/renderer/stores/detachedRemotesStore'
import { readOldData } from '../../../src/shared/upgrade/old-data'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { account, provider, snapshot } from './accounts-snapshot-harness'
import { LOGGING_CONSENT_VERSION } from '../../../src/shared/logging-consent-version'
import type { UpdateDue } from '../../../src/renderer/setup/update-due'
import * as W from '../../../src/renderer/setup/update-words'
import { ASK_ON_GITHUB } from '../../../src/shared/unsupported-machine'
import '../../helpers/window-providers'

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))
const restart = vi.hoisted(() => vi.fn())
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow: restart }))
const switched = vi.hoisted(() => vi.fn(async () => ({ ok: true })))
vi.mock('../../../src/renderer/onboarding/save-provider-choice', () => ({ switchAssistant: switched }))

const CURRENT = '2.2.0-beta.1'
const due = (over: Partial<UpdateDue> = {}): UpdateDue => ({ page: 'new', road: 'stable', seen: '2.1.2', again: false, ...over })

const SERVER = { id: 'c1', label: 'API tests', sessionType: 'ssh', sshConfig: { host: 'build.lan', port: 22, username: 'dev', remotePath: '/w' } }
const SESSIONS = [{ id: 's1', label: 'API tests', configId: 'c1' }]

let remote: Record<string, ReturnType<typeof vi.fn>>
let answer: ReturnType<typeof vi.fn>
const onDone = vi.fn()
/** The machines' cards of page 2, in the order they stand. */
const machineCards = () => [...document.querySelectorAll<HTMLElement>('[data-kind="machine"]')]

function world(opts: { setUp?: string[]; logs?: number; screen?: 'none' | 'asked' | 'blocked'; prepare?: unknown; add?: unknown; platform?: string } = {}) {
  remote = {
    state: vi.fn(async () => ({ machines: (opts.setUp ?? []).map((target) => ({ target })) })),
    prepare: vi.fn(async () => opts.prepare ?? { ok: true, token: 't1' }),
    add: vi.fn(async () => opts.add ?? { ok: true, message: '', did: 'm1' }),
    rename: vi.fn(async () => ({ ok: true, message: '' })),
    connect: vi.fn(async () => ({ ok: false, message: 'no' })),
    signInAnswer: vi.fn(async () => true),
  }
  answer = vi.fn(async () => undefined)
  install({
    machines: { remote },
    logsWipe: { detect: vi.fn(async () => ({ present: !!opts.logs, totalBytes: opts.logs ?? 0 })), confirm: vi.fn(async () => undefined) },
    upgradeMove: { plan: vi.fn(async () => ({ due: false })), answer },
    providerAccounts: { onChanged: vi.fn(() => () => {}), snapshot: vi.fn(async () => ({ revision: 1, providers: [], accounts: [] })) },
    firstSetup: { computerName: vi.fn(async () => 'DESK'), screen: vi.fn(async () => ({ state: opts.screen ?? 'allowed' })), onRunLine: vi.fn(() => () => {}), onRunEnded: vi.fn(() => () => {}), onSignInLine: vi.fn(() => () => {}) },
  }, opts.platform ?? (opts.screen ? 'darwin' : 'win32'))
}

const meta = () => useAppMetaStore.getState().meta
const open = async (d: UpdateDue = due(), sessions = SESSIONS) => {
  await mount(<UpdateFlow due={d} current={CURRENT} sessions={sessions} onDone={onDone} />)
  await settle()
}

beforeEach(() => {
  onDone.mockReset()
  restart.mockReset()
  resetMachineSetup()
  switched.mockClear()
  useAppMetaStore.setState({ meta: {}, isLoaded: true })
  useConfigStore.setState({ configs: [SERVER] as never })
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, localMachineName: 'DESK', loggingConsentSeen: true, codexAnswered: undefined, codexEnabled: undefined } }))
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
  useTabLinkStore.setState({ links: {}, nothing: {} })
})
afterEach(unmount)

describe('the pages and their marks', () => {
  it('page 1, then page 2, then the sessions; the marks say where it was', async () => {
    world()
    await open()
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'new' })
    expect($('look-main')!.textContent).toBe('Continue')
    await click($('look-main'))
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'finish' })
    expect($('look-finish')).not.toBeNull()
    expect(onDone).not.toHaveBeenCalled()
    await click($('look-main'))
    expect(meta().lastSeenVersion).toBe(CURRENT)
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'done' })
    expect(answer).toHaveBeenCalledWith({ kind: 'pass', notReached: [] })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('on Linux, this computer has the Linux mark in page 1\'s picture and on page 2', async () => {
    world({ platform: 'linux' })
    await open()
    await click($('look-pick-machines'))
    const here = $('look-picture')!.querySelector('[data-testid="machine-card-part"]')!
    expect(here.querySelector('[data-testid="machine-mark"]')!.getAttribute('data-kind')).toBe('linux')
    await click($('look-main'))
    expect($('look-this-computer')!.querySelector('.lk-mmark [data-testid="machine-glyph"]')!.getAttribute('data-kind')).toBe('linux')
  })

  it('nothing left: one page, its button goes to the sessions, and there is no page 2', async () => {
    world({ setUp: ['dev@build.lan:22'] })
    await open()
    expect($('look-main')!.textContent).toBe('Open my sessions')
    await click($('look-main'))
    expect($('look-finish')).toBeNull()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('closed on page 2: the next start shows page 2, without Back', async () => {
    world()
    await open(due({ page: 'finish', again: true }))
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'finish', again: true })
    expect($('look-finish')).not.toBeNull()
    expect($('look-back')).toBeNull()
  })

  it('closed on page 2 with nothing left now: it is over without a page', async () => {
    world({ setUp: ['dev@build.lan:22'] })
    await open(due({ page: 'finish', again: true }))
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  // Page 1 lists what arrived since the version the person had. With no such line it has nothing to say.
  it.each(['2.2.0-beta.1', '2.2.0-rc.1'])('a person from %s has no line on page 1: page 2 opens at once, one page, without Back', async (seen) => {
    world()
    await open(due({ road: 'beta', seen }))
    expect($('look-whats-new')).toBeNull()
    expect($('look-finish')).not.toBeNull()
    expect($('look-back')).toBeNull()
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'finish' })
    expect(onDone).not.toHaveBeenCalled()
    await click($('look-main'))
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'done' })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('no line on page 1 and nothing left: it is over without a page', async () => {
    world({ setUp: ['dev@build.lan:22'] })
    await open(due({ road: 'beta', seen: '2.2.0-beta.1' }))
    expect($('look-frame')).toBeNull()
    expect(meta().lastSeenVersion).toBe(CURRENT)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('never says a session status of anything on page 2', async () => {
    world({ logs: 5 * 1024 * 1024 })
    await open(due({ page: 'finish' }))
    expect(text().toLowerCase()).not.toContain('needs you')
  })
})

describe('a machine to set up', () => {
  it('nothing reaches it before the press; one press sets it up, keeps the typed name and restarts the tab that waited for it', async () => {
    world()
    useSessionStore.setState({ sessions: [{ id: 's1', label: 'API tests', configId: 'c1', sessionType: 'ssh', ptyExited: true }] as never })
    useTabLinkStore.setState({ nothing: { s1: 'refused' } })
    useConfigStore.setState({ configs: [SERVER] as never })
    await open(due({ page: 'finish' }))
    expect(remote.prepare).not.toHaveBeenCalled()
    expect(text()).toContain('Adds a helper there that keeps your sessions running.')
    expect(machineCards()).toHaveLength(1)
    await type($('look-machine-name'), 'Rack')
    await click($('look-machine-act'))
    expect(remote.prepare).toHaveBeenCalledWith('c1')
    expect(remote.add).toHaveBeenCalledWith('t1')
    expect(remote.rename).toHaveBeenCalledWith('m1', 'Rack')
    expect($('look-machine-done')).not.toBeNull()
    expect(restart).toHaveBeenCalledTimes(1)
    expect(restart).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), undefined, { keepPartner: true })
  })

  // What 2.1.2 left behind, as the upgrade's own reader reads it: a saved tab whose session is kept there under tmux, and one
  // left there with no tab. Whether either is at work there is not known before the press (nothing has connected), so there
  // is one case: it is attached to by the helper (tmux-reattach.test.ts and tmux-reattach-sh.test.ts) and never ended.
  it('the sessions 2.1.2 left running on the machine are still there after Set up: nothing is ended and its saved tab is restarted', async () => {
    const seed = (file: string) => JSON.parse(readFileSync(resolve(__dirname, '../../fixtures/upgrade/stable-2.1.2', file), 'utf8'))
    const configs = seed('configs.json')
    const state = seed('session-state.json')
    const read = readOldData({ configs, sessionState: state, settings: seed('settings.json') })
    const left = read.leftRunning.find((l) => l.sessionId === 'tab-l1-left')!
    const kept = read.tabs.find((t) => t.id === 'tab-l1-persistent')!
    expect([left.mux, left.host, kept.configId]).toEqual(['tmux', 'linux1.example', 'cfg-l1-persistent'])
    world()
    const end = vi.fn(async () => ({ ok: true }))
    const kill = vi.fn(async () => undefined)
    Object.assign(window.electronAPI as unknown as Record<string, unknown>, { ssh: { endRemote: end }, pty: { kill } })
    ;(window.electronAPI.upgradeMove as unknown as { plan: unknown }).plan = vi.fn(async () => ({ due: true, leftRunning: read.leftRunning }))
    useConfigStore.setState({ configs: configs as never })
    useDetachedRemotesStore.getState().hydrate(state.detachedRemotes)
    const before = structuredClone(useDetachedRemotesStore.getState().entries)
    const saved = state.sessions.filter((s: { id: string }) => s.id === kept.id)
    useSessionStore.setState({ sessions: saved.map((s: object) => ({ ...s, ptyExited: true })) })
    useTabLinkStore.setState({ nothing: { [kept.id]: 'refused' } })
    await open(due({ page: 'finish' }), saved.map((s: { id: string; label: string; configId: string }) => ({ id: s.id, label: s.label, configId: s.configId })))
    await click($('look-machine-act'))
    await click($('look-main'))
    expect(remote.prepare).toHaveBeenCalledWith('cfg-l1-persistent')
    expect(restart).toHaveBeenCalledWith(expect.objectContaining({ id: kept.id }), undefined, { keepPartner: true })
    expect(end).not.toHaveBeenCalled()
    expect(kill).not.toHaveBeenCalled()
    expect(answer.mock.calls.map((c) => c[0].kind)).toEqual(['pass'])
    expect(useDetachedRemotesStore.getState().entries).toEqual(before)
  })

  it('not reachable: it says so and offers to try again, and the sessions can still be opened', async () => {
    world({ add: { ok: false, message: 'ssh: timed out', failure: { reach: 'silent' } } })
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    expect(text()).toContain('It does not answer. Check that it is on, then try again.')
    expect($('look-machine-act')!.textContent).toBe('Try again')
    await click($('look-main'))
    expect(onDone).toHaveBeenCalled()
  })

  // Every reason main gives for a refused step is a sentence this app writes: none is put in the machine's mouth, and none is cut.
  it('a refused step shows the app\'s own reason as it is, whole, and never as the words of the machine', async () => {
    const reason = 'This build of the app carries no session helper, so no machine can be set up from it. Install a released build of the app and press Set up again, or use the machine as it is until then.'
    world({ prepare: { ok: false, message: reason } })
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    expect($('look-machine-line')!.textContent).toBe(`The helper could not be put there. ${reason}`)
    expect(text()).not.toContain('The machine said')
    expect(remote.add).not.toHaveBeenCalled()
  })

  // Nothing is written on the machine while it is looked at, so Stop holds there; while the helper is put there Stop ends the Add itself.
  it('Stop while connecting adds nothing; Stop while the helper is added ends that Add; either way the row goes on from there', async () => {
    world()
    let answered: (v: unknown) => void = () => {}
    remote.prepare.mockReturnValue(new Promise((res) => { answered = res }))
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    await click($('look-machine-stop'))
    await act(async () => { answered({ ok: true, token: 't1' }) })
    await settle()
    expect(remote.add).not.toHaveBeenCalled()
    expect(text()).toContain('Stopped. Set up goes on from here.')
    remote.prepare.mockResolvedValue({ ok: true, token: 't2' })
    let added: (v: unknown) => void = () => {}
    remote.add.mockReturnValue(new Promise((res) => { added = res }))
    remote.addStop = vi.fn(async () => true)
    await click($('look-machine-act'))
    expect(remote.add).toHaveBeenCalledWith('t2')
    expect($('look-machine-line')!.textContent).toBe('Adding the helper')
    expect(remote.addStop).not.toHaveBeenCalled()
    await click($('look-machine-stop'))
    expect(remote.addStop).toHaveBeenCalledWith('t2')
    await act(async () => { added({ ok: false, message: 'The Add was stopped.' }) })
    await settle()
    expect($('look-machine-stop')).toBeNull()
    expect(text()).toContain('Stopped. Set up goes on from here.')
    expect(remote.rename).not.toHaveBeenCalled()
    // The Add that is over has nothing left to stop.
    remote.add.mockReturnValue(new Promise(() => {}))
    remote.prepare.mockResolvedValue({ ok: true, token: 't3' })
    await click($('look-machine-act'))
    await click($('look-machine-stop'))
    expect(remote.addStop).toHaveBeenLastCalledWith('t3')
  })

  it('Stop is offered for every step of a set-up but the bringing back of its sessions', () => {
    const at = (step: string, more: Record<string, unknown> = {}) => canStop({ state: { kind: 'working', step, ...more } as never, question: null })
    expect(at(W.STEP_CONNECTING)).toBe(true)
    expect(at(W.STEP_HELPER)).toBe(true)
    expect(at(W.stepBringing(2, 'API tests'), { bringing: true })).toBe(false)
    expect(canStop({ state: { kind: 'ready' }, question: null })).toBe(false)
  })

  it('the store picks a key file through the app\'s own file door; a pick that fails or is left is nothing', async () => {
    world()
    const pick = vi.fn(async (): Promise<string | null> => '/home/me/.ssh/id_rack')
    remote.pickKeyFile = pick
    expect(await useMachineSetupStore.getState().browseKey()).toBe('/home/me/.ssh/id_rack')
    pick.mockResolvedValueOnce(null)
    expect(await useMachineSetupStore.getState().browseKey()).toBeNull()
    pick.mockRejectedValueOnce(new Error('no window'))
    expect(await useMachineSetupStore.getState().browseKey()).toBeNull()
  })

  it('no key taken: a key file is asked for and used', async () => {
    world({ add: { ok: false, message: 'denied', failure: { reach: 'sign-in' } } })
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    expect(text()).toContain('None of your keys was taken. Choose a key file.')
    await type($('look-machine-key'), '/home/me/.ssh/id_rack')
    await click($('look-machine-act'))
    expect(remote.connect).toHaveBeenCalledWith(expect.objectContaining({ signIn: 'key', keyFile: '/home/me/.ssh/id_rack', host: 'build.lan', user: 'dev', port: 22 }))
  })

  it('a system with no helper is a notice whose button opens an issue with the system and processor only', async () => {
    const openExternal = vi.fn()
    world({ add: { ok: false, message: 'no row', failure: { unsupported: { system: 'FreeBSD', processor: 'x86-64' } } } })
    ;(window.electronAPI as unknown as { shell: unknown }).shell = { openExternal }
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    expect(text()).toContain('This machine runs FreeBSD on x86-64.')
    expect($('look-machine-act')!.textContent).toBe(ASK_ON_GITHUB)
    await click($('look-machine-act'))
    const url = String(openExternal.mock.calls[0][0])
    expect(url).toContain('github.com/nubbymong/ai-code-conductor/issues/new')
    expect(decodeURIComponent(url)).not.toMatch(/build\.lan|dev@|API/)
    expect(text()).toContain('Stays in Saved:')
  })
})

describe('the other rows', () => {
  it('the old terminal logs go only after the second press', async () => {
    world({ setUp: ['dev@build.lan:22'], logs: 212 * 1024 * 1024 })
    await open(due({ page: 'finish' }))
    await click($('look-sub-act'))
    const confirm = window.electronAPI.logsWipe.confirm as unknown as ReturnType<typeof vi.fn>
    expect(confirm).not.toHaveBeenCalled()
    expect($('look-sub-act')!.textContent).toBe('Delete 212 MB')
    await click($('look-sub-act'))
    expect(confirm).toHaveBeenCalledWith()
    expect($('look-sub-done')).not.toBeNull()
  })

  it('a delete that failed is not ticked: the row offers it again', async () => {
    world({ setUp: ['dev@build.lan:22'], logs: 5 * 1024 * 1024 })
    ;(window.electronAPI.logsWipe as unknown as { confirm: unknown }).confirm = vi.fn(async () => { throw new Error('the file is in use') })
    await open(due({ page: 'finish' }))
    await click($('look-sub-act'))
    await click($('look-sub-act'))
    expect($('look-sub-act')!.textContent).toBe(W.DELETE)
    expect($('look-sub-done')).toBeNull()
    expect(text()).not.toContain('Deleted')
  })

  it('while the old logs go, the row says it is Deleting (finish-logs-wait)', async () => {
    world({ setUp: ['dev@build.lan:22'], logs: 1024 })
    ;(window.electronAPI.logsWipe as unknown as { confirm: unknown }).confirm = vi.fn(() => new Promise(() => {}))
    await open(due({ page: 'finish' }))
    await click($('look-sub-act'))
    await click($('look-sub-act'))
    const wait = $('look-sub-wait')!
    expect(wait.getAttribute('data-wait-form')).toBe('edge')
    expect(text()).toContain('Deleting')
  })

  it('this computer with no name: the field starts with its own name and the typed one is kept on the way on', async () => {
    world({ setUp: ['dev@build.lan:22'] })
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, localMachineName: '' } }))
    await open(due({ page: 'finish' }))
    expect(($('look-computer-name') as HTMLInputElement).value).toBe('DESK')
    await type($('look-computer-name'), 'Study')
    await click($('look-main'))
    expect(useSettingsStore.getState().settings.localMachineName).toBe('Study')
  })

  it('Enter in an emptied name field keeps the computer\'s own name', async () => {
    world({ setUp: ['dev@build.lan:22'] })
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, localMachineName: '' } }))
    await open(due({ page: 'finish' }))
    await type($('look-computer-name'), '')
    await act(async () => { $('look-computer-name')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    await settle()
    expect(onDone).toHaveBeenCalled()
    expect(useSettingsStore.getState().settings.localMachineName).toBe('DESK')
  })

  // A person who came from 2.1.2 was never asked: the name alone is enough for page 2, and a name of their own is never asked again.
  it('the name is the only thing due: page 2 comes for it from page 1; with a name already given there is no page 2', async () => {
    world({ setUp: ['dev@build.lan:22'] })
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, localMachineName: '' } }))
    await open()
    expect($('look-main')!.textContent).toBe('Continue')
    await click($('look-main'))
    expect($('look-computer-name')).not.toBeNull()
    expect($('look-machine-act')).toBeNull()
    await unmount()
    onDone.mockClear()
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, localMachineName: 'Study' } }))
    await open()
    expect($('look-main')!.textContent).toBe('Open my sessions')
    await click($('look-main'))
    expect($('look-computer-name')).toBeNull()
    expect(onDone).toHaveBeenCalled()
  })
})

// WP1.5, WP1.34: an update keeps what was working: an assistant nobody was ever asked about, that a saved config
// uses, is switched on without a question, and one that was switched off on purpose stays off.
describe('an assistant after an update (WP1.5, WP1.34)', () => {
  const USED = [{ id: 'x1', label: 'Staging API', sessionType: 'local', provider: 'codex' }] as never
  /** A computer whose list of assistants names Codex, as main's does. */
  const listed = () => {
    world()
    Object.assign((window.electronAPI as unknown as { providerAccounts: Record<string, unknown> }).providerAccounts, {
      snapshot: vi.fn(async () => snapshot({ providers: [provider({ providerId: 'codex', displayName: 'Codex CLI', preference: 'undecided' })], accounts: [] })),
      discover: vi.fn(async () => ({ ok: true, installation: provider({ providerId: 'codex', displayName: 'Codex CLI' }) })),
      installRecipes: vi.fn(async () => []),
      checkSignIn: vi.fn(async () => ({ ok: true, state: 'signed-out' })),
    })
  }

  it('never answered for, and a saved config uses it: switched on once, with no question', async () => {
    listed()
    useConfigStore.setState({ configs: USED })
    await open(due(), [])
    expect(switched.mock.calls).toEqual([['codex', true]])
  })

  it('a sign-in check that could not tell is no reason for page 2, and nothing asks for a sign-in', async () => {
    world({ setUp: ['dev@build.lan:22'] })
    const unknown = account({ id: 'acc-work', providerId: 'codex', identityId: 'id-work', lastKnownAuthState: 'unknown' })
    const check = vi.fn(async () => ({ ok: true, state: 'unknown' }))
    Object.assign((window.electronAPI as unknown as { providerAccounts: Record<string, unknown> }).providerAccounts, {
      snapshot: vi.fn(async () => snapshot({ providers: [provider({ providerId: 'codex', displayName: 'Codex CLI', preference: 'on' })], accounts: [unknown] })),
      discover: vi.fn(async () => ({ ok: true, installation: provider({ providerId: 'codex', displayName: 'Codex CLI' }) })),
      installRecipes: vi.fn(async () => []),
      refreshStatus: check,
    })
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, codexAnswered: true, codexEnabled: true, loggingConsentVersion: 2 } }))
    useConfigStore.setState({ configs: [SERVER, ...USED] as never })
    await open()
    expect(check).toHaveBeenCalled()
    expect($('look-main')!.textContent).toBe('Open my sessions')
    await click($('look-main'))
    expect($('look-finish')).toBeNull()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('switched off on purpose: it stays off', async () => {
    listed()
    useConfigStore.setState({ configs: USED })
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, codexAnswered: true, codexEnabled: false } }))
    await open(due(), [])
    expect(switched).not.toHaveBeenCalled()
  })

  it('never answered for and used by nothing: left alone', async () => {
    listed()
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, codexAnswered: undefined, codexEnabled: undefined } }))
    await open(due(), [])
    expect(switched).not.toHaveBeenCalled()
  })
})

describe('the Transcripts line', () => {
  const unseen = () => useSettingsStore.setState((s) => ({ settings: { ...s.settings, loggingConsentSeen: false } }))

  it('a person who left page 2 without OK has been told: no window says it again', async () => {
    world()
    unseen()
    await open(due(), [])
    await click($('look-main'))
    await click($('look-main'))
    expect(onDone).toHaveBeenCalled()
    expect(useSettingsStore.getState().settings.loggingConsentSeen).toBe(true)
  })
})

// One record for each machine, above the pages: page 2, the window and the tab read it, so nothing is lost when a page goes.
describe('a machine\'s set-up outlives its page', () => {
  const TAB = { id: 's1', configId: 'c1', label: 'API tests', sessionType: 'ssh', workingDirectory: '/w', status: 'idle', createdAt: 1, ptyExited: true, sshConfig: SERVER.sshConfig }
  const ASK = { id: 'q1', machine: 'dev@build.lan:22', kind: 'password', subject: 'dev@build.lan', firstConnection: true, waitMs: 60_000, arrivedAt: Date.now() }
  /** An add that answers when the test says so. */
  const held = () => {
    let answer: (v: unknown) => void = () => {}
    const p = new Promise((res) => { answer = res })
    return { p, answer: (v: unknown) => answer(v) }
  }
  let notices: Array<{ tab: string; text: string; action?: string }>
  beforeEach(() => {
    notices = []
    useSessionStore.setState({ sessions: [TAB] as never, activeSessionId: null })
    useRemoteSignInStore.setState({ asks: [], claimed: [] })
    useHostAccountsStore.setState({ loaded: true, available: true, machines: [] })
    usePasteHintStore.setState({
      notify: (tab: string, n: { text: string; action?: { label: string } }) => { notices.push({ tab, text: n.text, ...(n.action ? { action: n.action.label } : {}) }) },
      resolve: () => {},
    } as never)
  })

  it('set up, then Back and Continue: the row is still done, and no press adds it a second time', async () => {
    world()
    await open()
    await click($('look-main'))
    await click($('look-machine-act'))
    expect($('look-machine-done')).not.toBeNull()
    await click($('look-back'))
    await click($('look-main'))
    expect($('look-machine-done')).not.toBeNull()
    expect($('look-machine-act')).toBeNull()
    expect(remote.add).toHaveBeenCalledTimes(1)
  })

  it('left while it runs, then failed: the tab says what is missing, with the button that goes on', async () => {
    const add = held()
    world()
    remote.add.mockReturnValue(add.p)
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    await click($('look-main'))
    await act(async () => { unmount() })
    await act(async () => { add.answer({ ok: false, message: 'ssh: timed out', failure: { reach: 'silent' } }) })
    await settle()
    expect(notices.at(-1)).toEqual({ tab: 's1', text: 'build does not answer', action: 'Try again' })
  })

  it('the question of ssh stands on the row while it shows, and goes to the app\'s own box when the row goes', async () => {
    const add = held()
    world()
    remote.add.mockReturnValue(add.p)
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    await act(async () => { useRemoteSignInStore.getState().add(ASK as never) })
    await settle()
    expect($('look-machine-secret')!.getAttribute('aria-label')).toBe(W.passwordLabel('dev'))
    expect($('look-machine-line')!.textContent).toBe(W.passwordFor('dev', 'build.lan'))
    expect(useRemoteSignInStore.getState().claimed).toContain('dev@build.lan:22')
    await act(async () => { unmount() })
    expect(useRemoteSignInStore.getState().claimed).not.toContain('dev@build.lan:22')
    add.answer({ ok: true, message: '', did: 'm1' })
    await settle()
  })

  it('the answer typed on the row goes to ssh and is not kept', async () => {
    const add = held()
    world()
    remote.add.mockReturnValue(add.p)
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    await act(async () => { useRemoteSignInStore.getState().add(ASK as never) })
    await settle()
    await type($('look-machine-secret'), 'correct horse')
    await click($('look-machine-act'))
    expect(remote.signInAnswer).toHaveBeenCalledWith({ id: 'q1', answer: 'correct horse', keep: false })
    add.answer({ ok: true, message: '', did: 'm1' })
    await settle()
  })
})

describe('the name, the passphrase and Set up all', () => {
  const at = (id: string, host: string) => ({ id, label: `${host} tests`, sessionType: 'ssh', sshConfig: { host, port: 22, username: 'dev', remotePath: '/w' } })
  beforeEach(() => {
    useSessionStore.setState({ sessions: [] })
    useRemoteSignInStore.setState({ asks: [], claimed: [] })
    useHostAccountsStore.setState({ loaded: true, available: true, machines: [] })
  })

  it('the name the field starts with is sent at a set-up where it was never touched', async () => {
    world()
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    expect(remote.rename).toHaveBeenCalledWith('m1', 'build')
  })

  it('Set up all says how many a press brings further and runs exactly those: one ready, one that did not answer; a password waits for the person', async () => {
    useConfigStore.setState({ configs: [at('c1', 'build.lan'), at('c2', 'stage.lan'), at('c3', 'old.lan')] as never })
    world()
    const tried: string[] = []
    remote.prepare.mockImplementation(async (id: string) => {
      tried.push(id)
      if (id === 'c2' && tried.filter((x) => x === 'c2').length === 1) return { ok: false, message: 'timed out', failure: { reach: 'silent' } }
      if (id === 'c3') return { ok: false, message: 'refused', failure: { reach: 'sign-in', missed: 'password' } }
      return { ok: true, token: `t-${id}` }
    })
    await open(due({ page: 'finish' }), [{ id: 's1', label: 'A', configId: 'c1' }, { id: 's2', label: 'B', configId: 'c2' }, { id: 's3', label: 'C', configId: 'c3' }])
    await click(all('look-machine-act')[1])
    await click(all('look-machine-act')[2])
    expect(machineCards().map((r) => r.dataset.state)).toEqual(['open', 'silent', 'ask'])
    expect($('look-set-up-all')!.textContent).toBe('Set up both machines')
    tried.length = 0
    await click($('look-set-up-all'))
    expect(tried.sort()).toEqual(['c1', 'c2'])
  })

  it('a key that needs its passphrase is asked for as a passphrase, not as a password', async () => {
    let done: (v: unknown) => void = () => {}
    world()
    remote.add.mockReturnValue(new Promise((res) => { done = res }))
    await open(due({ page: 'finish' }))
    await click($('look-machine-act'))
    await act(async () => { useRemoteSignInStore.getState().add({ id: 'q2', machine: 'dev@build.lan:22', kind: 'passphrase', subject: '/k/id_ed25519', firstConnection: false, waitMs: 60_000, arrivedAt: Date.now() } as never) })
    await settle()
    expect($('look-machine-secret')!.getAttribute('aria-label')).toBe(W.passphraseLabel('dev'))
    expect($('look-machine-line')!.textContent).toBe(W.PASSPHRASE_LINE)
    expect(text()).not.toContain('Password for')
    await click($('look-machine-act'))
    expect($('look-machine-missing')!.textContent).toBe('Type the passphrase first.')
    done({ ok: true, message: '', did: 'm1' })
    await settle()
  })
})

describe('the assistants\' rows', () => {
  const HERE = { id: 'c9', label: 'Local API', provider: 'codex', sessionType: 'local' }
  let on: boolean
  let looks: boolean[]
  beforeEach(() => {
    composeRendererProviders()
    on = false
    looks = []
    switched.mockImplementation(async () => {
      on = true
      useSettingsStore.setState((s) => ({ settings: { ...s.settings, codexAnswered: true, codexEnabled: true } }))
      return { ok: true }
    })
    useConfigStore.setState({ configs: [HERE] as never })
  })
  afterEach(() => { switched.mockImplementation(async () => ({ ok: true })) })

  /** A computer with no Codex yet; its look is refused while Codex is not switched on. */
  const withCodex = () => {
    world()
    const missing = provider({ providerId: 'codex', displayName: 'Codex CLI', preference: 'undecided', discoveryState: 'not-found', version: undefined })
    Object.assign((window.electronAPI as unknown as { providerAccounts: Record<string, unknown> }).providerAccounts, {
      snapshot: vi.fn(async () => snapshot({ providers: [missing], accounts: [] })),
      discover: vi.fn(async () => {
        looks.push(on)
        return on ? { ok: true, installation: missing } : { ok: false, code: 'refused', message: 'Codex is not set up yet, so it was not checked. Turn it on first.' }
      }),
      installRecipes: vi.fn(async () => []),
      checkSignIn: vi.fn(async () => ({ ok: true, state: 'signed-out' })),
    })
  }

  it('one a saved config uses and nobody answered for is switched on first and looked at after', async () => {
    withCodex()
    await open(due({ page: 'finish' }), [])
    expect(switched).toHaveBeenCalledWith('codex', true)
    expect(looks).toEqual([true])
    expect(text()).not.toContain('Turn it on first')
  })

  it('its row says what uses it, also when its program is not there', async () => {
    withCodex()
    await open(due({ page: 'finish' }), [])
    expect(text()).toContain('Not installed')
    expect(text()).toContain('Local API uses it.')
  })

  it('a person whose notice of Transcripts is older, with Codex in use, is told on page 2', async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION - 1, loggingEnabled: true } }))
    withCodex()
    await open(due({ page: 'finish' }), [])
    expect(text()).toContain('This app lists your conversations so you can search them.')
    await click($('look-main'))
    expect(useSettingsStore.getState().settings.loggingConsentVersion).toBe(LOGGING_CONSENT_VERSION)
  })
})

// Old logs and screen recording open page 2 by themselves only the first time they are shown. After that they stand
// there when something else is due. A permission a policy blocks never opens it.
describe('rows that ask once', () => {
  const EARLIER = '2.1.3-beta.44'
  const LOGS = 5 * 1024 * 1024
  const TOLD = { version: EARLIER, page: 'done' as const, told: { logs: EARLIER, screen: EARLIER } }
  const before = (updateFlow: unknown) => useAppMetaStore.setState({ meta: { updateFlow } as never, isLoaded: true })
  const nothingElse = ['dev@build.lan:22']

  it('the first time, the old logs open page 2 and the mark keeps that they were shown', async () => {
    world({ setUp: nothingElse, logs: LOGS })
    await open()
    expect($('look-main')!.textContent).toBe('Continue')
    await click($('look-main'))
    expect($('look-sub-logs')).not.toBeNull()
    await click($('look-main'))
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'done', told: { logs: CURRENT } })
  })

  it.each([
    ['old logs', { logs: LOGS }],
    ['screen recording', { screen: 'none' as const }],
  ])('%s shown at an earlier version does not open page 2 again', async (_, left) => {
    before(TOLD)
    world({ setUp: nothingElse, ...left })
    await open()
    expect($('look-main')!.textContent).toBe('Open my sessions')
    await click($('look-main'))
    expect($('look-finish')).toBeNull()
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'done', told: TOLD.told })
  })

  it('stands on page 2 when something else is due', async () => {
    before(TOLD)
    world({ logs: LOGS, screen: 'none' })
    await open(due({ page: 'finish' }))
    expect(machineCards()).toHaveLength(1)
    expect($('look-sub-logs')).not.toBeNull()
    expect($('look-sub-screen')).not.toBeNull()
  })

  it('the mark keeps what page 2 shows as soon as it is drawn, so a close keeps it too', async () => {
    world({ setUp: nothingElse, logs: LOGS, screen: 'none' })
    await open()
    await click($('look-main'))
    expect($('look-sub-logs')).not.toBeNull()
    expect($('look-sub-screen')).not.toBeNull()
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'finish', told: { logs: CURRENT, screen: CURRENT } })
  })

  it('closed on page 2: the same version shows it once more, rows and all', async () => {
    before({ version: CURRENT, page: 'finish', told: { logs: CURRENT } })
    world({ setUp: nothingElse, logs: LOGS })
    await open(due({ page: 'finish', again: true }))
    expect($('look-sub-logs')).not.toBeNull()
    expect(meta().updateFlow).toEqual({ version: CURRENT, page: 'finish', again: true, told: { logs: CURRENT } })
  })

  it('a permission a policy blocks never opens page 2, and stands there when something else is due', async () => {
    world({ setUp: nothingElse, screen: 'blocked' })
    await open()
    expect($('look-main')!.textContent).toBe('Open my sessions')
    await click($('look-main'))
    expect($('look-finish')).toBeNull()
    unmount()
    resetMachineSetup()
    useAppMetaStore.setState({ meta: {}, isLoaded: true })
    world({ screen: 'blocked' })
    await open(due({ page: 'finish' }))
    expect($('look-sub-screen')).not.toBeNull()
    expect(meta().updateFlow?.told).toBeUndefined()
  })
})

// The reads start with the app, not with the page: page 1 says what it knows, and page 2 is never empty.
describe('page 1 while the reads are open', () => {
  /** The reads of main that the test lets answer when it says so. */
  const held = () => {
    let answer: (v: unknown) => void = () => {}
    const p = new Promise((res) => { answer = res })
    return { p, answer: (v: unknown) => answer(v) }
  }
  const wait = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }); await settle() }
  beforeEach(() => { useSessionStore.setState({ sessions: [] }) })
  afterEach(() => { vi.useRealTimers() })

  const withHeld = (name = 'DESK') => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, localMachineName: name } }))
    const state = held()
    const logs = held()
    return { state, logs, install: (opts: Parameters<typeof world>[0] = {}) => {
      world(opts)
      remote.state.mockReturnValue(state.p)
      ;(window.electronAPI as unknown as { logsWipe: { detect: ReturnType<typeof vi.fn> } }).logsWipe.detect.mockReturnValue(logs.p)
    } }
  }

  it('says Continue while a read is open; a press shows the button busy and goes to the sessions when nothing is found', async () => {
    const h = withHeld()
    h.install()
    await open()
    expect($('look-main')!.textContent).toBe('Continue')
    await click($('look-main'))
    expect($('look-main')!.getAttribute('aria-busy')).toBe('true')
    expect($('look-main-wait')!.textContent).toContain('Reading')
    expect($('look-finish')).toBeNull()
    expect(onDone).not.toHaveBeenCalled()
    await act(async () => { h.state.answer({ machines: [{ target: 'dev@build.lan:22' }] }); h.logs.answer({ present: false }) })
    await settle()
    expect($('look-finish')).toBeNull()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('says Open my sessions once every read has answered and nothing is due', async () => {
    const h = withHeld()
    h.install({ setUp: ['dev@build.lan:22'] })
    await open()
    await act(async () => { h.state.answer({ machines: [{ target: 'dev@build.lan:22' }] }); h.logs.answer({ present: false }) })
    await settle()
    expect($('look-main')!.textContent).toBe('Open my sessions')
  })

  it('waits two seconds at most: then page 2 if a row is in hand', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const h = withHeld('')
    h.install()
    await open()
    await click($('look-main'))
    await wait(1900)
    expect($('look-finish')).toBeNull()
    await wait(200)
    expect($('look-computer-name')).not.toBeNull()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('waits two seconds at most: then the sessions if no row is in hand', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const h = withHeld()
    h.install()
    await open()
    await click($('look-main'))
    await wait(2100)
    expect($('look-finish')).toBeNull()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a later start on page 2 draws nothing until a row is in hand, and ends when every read has answered nothing', async () => {
    const h = withHeld()
    h.install({ setUp: ['dev@build.lan:22'] })
    await open(due({ page: 'finish', again: true }))
    expect($('look-frame')).toBeNull()
    expect(onDone).not.toHaveBeenCalled()
    await act(async () => { h.state.answer({ machines: [{ target: 'dev@build.lan:22' }] }); h.logs.answer({ present: false }) })
    await settle()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a row found after page 2 has opened comes in its own place, and what stands is not drawn again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const h = withHeld('')
    h.install({ logs: 5 * 1024 * 1024 })
    await open()
    await click($('look-main'))
    await wait(2100)
    const name = $('look-computer-name')!
    expect(machineCards()).toHaveLength(0)
    expect($('look-sub-logs')).toBeNull()
    await act(async () => { h.state.answer({ machines: [] }); h.logs.answer({ present: true, totalBytes: 5 * 1024 * 1024 }) })
    await settle()
    expect(machineCards()).toHaveLength(1)
    expect($('look-this-computer')!.contains($('look-sub-logs'))).toBe(true)
    expect($('look-computer-name')).toBe(name)
  })

  it('reads before it shows: nothing is drawn or marked while the splash stands', async () => {
    world()
    await mount(<UpdateFlow due={due()} current={CURRENT} sessions={SESSIONS} onDone={onDone} shown={false} />)
    await settle()
    expect($('look-frame')).toBeNull()
    expect(remote.state).toHaveBeenCalled()
    expect(meta().updateFlow).toBeUndefined()
  })

  it('App mounts it as soon as the update turn stands, shown once the page is drawn', () => {
    const APP = readFileSync(resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8')
    expect(APP).toContain("{turnGate === 'update' && updateRun && (")
    expect(APP).toContain("shown={bootGate === 'update'}")
  })
})
