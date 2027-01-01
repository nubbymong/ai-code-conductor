// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, page 1 of the short setup: one row for each assistant package, its states and the moves between them,
 * each through main's own doors (stood in here). Ready means installed, a supported version and signed in; Next holds
 * until one is ready.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { APP_NAME } from '../../../src/shared/app-name'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })

type Id = 'claude' | 'codex'
const NAME: Record<Id, string> = { claude: 'Claude Code', codex: 'Codex' }
const HOST: Record<Id, string> = { claude: 'claude.ai', codex: 'chatgpt.com' }
const LINE: Record<Id, string> = { claude: 'irm https://claude.ai/install.ps1 | iex', codex: 'irm https://chatgpt.com/codex/install.ps1 | iex' }
const cap = (enabled: boolean) => ({ enabled, labelExperimental: false })

function installation(id: Id, over: Record<string, unknown> = {}) {
  return {
    providerId: id, displayName: NAME[id], enabled: true, preference: id === 'codex' ? 'undecided' : 'on', discoveryState: 'missing', compatibility: 'unknown',
    managedAccounts: id === 'codex', signInMethods: { browser: cap(true), device: cap(id === 'codex'), apiKey: cap(id === 'codex') },
    status: cap(true), logout: cap(true), inUse: 0, ...over,
  }
}
const found = (id: Id, over: Record<string, unknown> = {}) => installation(id, { discoveryState: 'found', compatibility: 'supported', version: '2.0.0', ...over })

const recipe = (id: Id, purpose: 'install' | 'update' = 'install') => ({
  id: `${id}-${purpose}`, providerId: id, purpose, publisher: id === 'claude' ? 'Anthropic' : 'OpenAI', sourceUrl: 'https://example.com', displayCommand: purpose === 'install' ? LINE[id] : `${id} update`,
  method: 'script', needsNetwork: true, mayElevate: false, autoRunAllowed: true, runLine: `${id}; exit`, downloadsFrom: HOST[id],
  ...(id === 'claude' && purpose === 'install' ? { addsFolderToPath: true } : {}),
})

let clock = 0
let present: Record<Id, any>
let accounts: any[]
let pathHint: Record<Id, any>
let recipes: Record<Id, any[]>
const snapshot = () => ({
  schema: 1, revision: 1, registry: { mode: 'ready' }, providers: [present.claude, present.codex], identities: [], groups: [], accounts,
  pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
})

const listeners = { line: new Set<(d: any) => void>(), ended: new Set<(d: any) => void>(), signIn: new Set<(d: any) => void>() }
const on = (set: Set<(d: any) => void>) => (cb: (d: any) => void) => { set.add(cb); return () => { set.delete(cb) } }
const emit = async (set: Set<(d: any) => void>, data: unknown) => { await act(async () => { for (const cb of set) cb(data) }) }

const firstSetup = {
  runInstaller: vi.fn(async () => ({ started: true }) as any),
  stopRun: vi.fn(async () => {}),
  signIn: vi.fn(async () => new Promise<any>(() => {})),
  cancelSignIn: vi.fn(async () => ({ ok: true })),
  onRunLine: on(listeners.line),
  onRunEnded: on(listeners.ended),
  onSignInLine: on(listeners.signIn),
}
const providerAccounts = {
  snapshot: vi.fn(async () => snapshot()),
  onChanged: vi.fn(() => () => {}),
  // Main stamps each check, so the newer answer is told from the older.
  discover: vi.fn(async (id: Id) => ({ ok: true, installation: { ...present[id], lastCheckedAt: ++clock }, pathHint: pathHint[id] })),
  installRecipes: vi.fn(async (id: Id) => recipes[id]),
  addToPath: vi.fn(async () => ({ ok: true }) as any),
  setEnabled: vi.fn(async () => ({ ok: true }) as any),
  refreshStatus: vi.fn(async () => ({ ok: true, state: 'signed-in' })),
  beginSetup: vi.fn(async () => ({ ok: true, accountId: 'new-1' })),
  signIn: vi.fn(() => new Promise<any>(() => {})),
  abandonSetup: vi.fn(async () => ({ ok: true })),
  cancelSignIn: vi.fn(async () => ({ ok: true })),
  onSignInOutput: vi.fn(() => () => {}),
}
;(globalThis as any).window.electronAPI = {
  firstSetup, providerAccounts,
  config: { save: vi.fn(async () => true) },
  window: { isMaximized: async () => false, onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} },
}

const skip = vi.hoisted(() => ({ offered: false }))
vi.mock('../../../src/renderer/setup/skip-for-now', () => ({ get SKIP_FOR_NOW_OFFERED() { return skip.offered }, SKIP_FOR_NOW_WORD: 'Skip for now' }))

const { AssistantsPage, needLine, joined } = await import('../../../src/renderer/setup/AssistantsPage')
const { useAssistants } = await import('../../../src/renderer/setup/useAssistants')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { _resetSignInRunStoreForTest } = await import('../../../src/renderer/stores/signInRunStore')

const onNext = vi.fn()
const onSkip = vi.fn()
/** Who each row says is signed in, as the first page reads it. */
let who: Record<string, string | null> = {}
/** The account each row's first session would start on. */
let named: Record<string, string | undefined> = {}
/** Whether each row says its assistant is switched on. */
let onRows: Record<string, boolean | undefined> = {}
/** Whether the hook says every assistant has answered. */
let answered = false
function Harness() {
  const assistants = useAssistants()
  who = Object.fromEntries(assistants.rows.map((r) => [r.id, r.signedInAs]))
  named = Object.fromEntries(assistants.rows.map((r) => [r.id, (r as { accountId?: string }).accountId]))
  onRows = Object.fromEntries(assistants.rows.map((r) => [r.id, (r as { on?: boolean }).on]))
  answered = assistants.answered
  return <AssistantsPage assistants={assistants} step={1} steps={7} onNext={onNext} onSkip={onSkip} />
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  present = { claude: installation('claude'), codex: installation('codex') }
  accounts = []
  pathHint = { claude: undefined, codex: undefined }
  recipes = { claude: [recipe('claude')], codex: [recipe('codex'), recipe('codex', 'update')] }
  for (const s of Object.values(listeners)) s.clear()
  for (const m of [...Object.values(firstSetup), ...Object.values(providerAccounts)]) if (typeof (m as any).mockClear === 'function') (m as any).mockClear()
  firstSetup.signIn.mockImplementation(async () => new Promise<any>(() => {}))
  firstSetup.runInstaller.mockImplementation(async () => ({ started: true }))
  providerAccounts.addToPath.mockImplementation(async () => ({ ok: true }))
  providerAccounts.discover.mockImplementation(async (id: Id) => ({ ok: true, installation: { ...present[id], lastCheckedAt: ++clock }, pathHint: pathHint[id] }))
  providerAccounts.refreshStatus.mockImplementation(async () => ({ ok: true, state: 'signed-in' }))
  providerAccounts.setEnabled.mockImplementation(async () => ({ ok: true }))
  onNext.mockClear()
  onSkip.mockClear()
  skip.offered = false
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  _resetSignInRunStoreForTest()
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
})

const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve() }) }
const open = async () => { await act(async () => { root.render(<Harness />) }); await flush() }
const get = (testId: string) => container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const text = (testId: string) => get(testId)?.textContent ?? ''
const row = (id: Id) => get(`assistant-row-${id}`)!
const state = (id: Id) => row(id).getAttribute('data-state')
const press = async (testId: string) => { await act(async () => { (get(testId) as HTMLButtonElement).click() }); await flush() }
const next = () => get('setup-next') as HTMLButtonElement

/** The package's look, answering `now` from here on. */
const nowIs = (id: Id, value: unknown) => { present[id] = value }

describe('the two lines and the names', () => {
  it('say what the page needs, and what can wait', () => {
    expect(joined(['A', 'B', 'C'])).toBe('A, B and C')
    expect(needLine(0, false, 2)).toEqual({ need: 'Install one and sign in with your account.', rest: ' You can add the other later.' })
    expect(needLine(0, true, 2).need).toBe('Sign in with your account.')
    expect(needLine(1, false, 2)).toEqual({ need: 'One is ready, and one is enough.', rest: ' You can add the other now or later.' })
    expect(needLine(2, false, 2)).toEqual({ need: 'Both are ready.', rest: '' })
    expect(needLine(3, false, 3).need).toBe('All are ready.')
  })
})

describe('page 1 with no assistant at all', () => {
  it('has a row for each package, the line, and a held Next that says why and starts nothing', async () => {
    await open()
    expect(container.querySelector('h1')!.textContent).toBe('Your assistants')
    expect(text('setup-line')).toBe(APP_NAME + ' runs Claude Code and Codex side by side.Install one and sign in with your account. You can add the other later.')
    expect([state('claude'), state('codex')]).toEqual(['missing', 'missing'])
    expect(next().getAttribute('aria-disabled')).toBe('true')
    await press('setup-next')
    expect(get('setup-assistants-need')!.className).toBe('why-on')
    expect(onNext).not.toHaveBeenCalled()
    expect(providerAccounts.setEnabled).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(get('assistant-action-claude'))
  })
})

describe.each<Id>(['claude', 'codex'])('the row of %s', (id) => {
  it('not installed: the version says so, with the line that Install will run and what it does', async () => {
    await open()
    expect(state(id)).toBe('missing')
    expect(text(`assistant-version-${id}`)).toBe('Not installed')
    expect(text(`assistant-action-${id}`)).toBe('Install')
    expect(text(`assistant-note-${id}`)).toBe(id === 'claude' ? 'Install downloads a script from claude.ai, runs it, and adds its folder to your PATH:' : 'Install downloads a script from chatgpt.com and runs it:')
    expect(text(`assistant-output-${id}`)).toBe(`> ${LINE[id]}`)
    expect(row(id).textContent).toContain(`${id === 'claude' ? 'Anthropic' : 'OpenAI'}'s coding assistant`)
  })

  it('Install: the package is switched on first, the row runs it with its lines and Stop, and a found program moves to Sign in', async () => {
    await open()
    await press(`assistant-action-${id}`)
    expect(providerAccounts.setEnabled.mock.calls[0]).toEqual([id, true])
    expect(firstSetup.runInstaller).toHaveBeenCalledWith({ providerId: id, recipeId: `${id}-install`, method: 'script' })
    expect(providerAccounts.setEnabled.mock.invocationCallOrder[0]).toBeLessThan(firstSetup.runInstaller.mock.invocationCallOrder[0])
    expect(state(id)).toBe('installing')
    expect(get(`assistant-action-${id}`)!.getAttribute('aria-disabled')).toBe('true')
    expect(text(`assistant-action-${id}`)).toBe('Installing')
    expect(text(`assistant-stop-${id}`)).toBe('Stop')
    await emit(listeners.line, { providerId: id, line: 'Downloading' })
    expect(text(`assistant-output-${id}`)).toBe(`> ${LINE[id]}\nDownloading`)
    nowIs(id, found(id))
    await emit(listeners.ended, { providerId: id, outcome: 'installed' })
    await flush()
    expect(state(id)).toBe('signin')
    expect(text(`assistant-version-${id}`)).toBe('2.0.0')
    expect(text(`assistant-account-${id}`)).toBe('Not signed in')
    expect(text(`assistant-action-${id}`)).toBe('Sign in')
  })

  it('a failed install says so with the line why, and Try again runs it once more', async () => {
    await open()
    await press(`assistant-action-${id}`)
    await emit(listeners.line, { providerId: id, line: 'no network' })
    await emit(listeners.ended, { providerId: id, outcome: 'not-found' })
    await flush()
    expect(state(id)).toBe('failed')
    expect(text(`assistant-action-${id}`)).toBe('Try again')
    expect(text(`assistant-note-${id}`)).toBe(`The install did not finish, and ${NAME[id]} is not on this computer. The line below says why.`)
    expect(text(`assistant-output-${id}`)).toContain('no network')
    await press(`assistant-action-${id}`)
    expect(state(id)).toBe('installing')
    expect(firstSetup.runInstaller).toHaveBeenCalledTimes(2)
  })

  it('Stop ends the run and the row is as before', async () => {
    await open()
    await press(`assistant-action-${id}`)
    await press(`assistant-stop-${id}`)
    expect(firstSetup.stopRun).toHaveBeenCalledTimes(1)
    await emit(listeners.ended, { providerId: id, outcome: 'stopped' })
    await flush()
    expect(state(id)).toBe('missing')
  })

  it('a run that could not start says so on the row', async () => {
    firstSetup.runInstaller.mockImplementation(async () => ({ started: false, reason: 'busy' }))
    await open()
    await press(`assistant-action-${id}`)
    expect(state(id)).toBe('missing')
    expect(text(`assistant-note-${id}`)).toBe('Another install is still running. Try again when it ends.')
  })

  it('not on PATH: Add to PATH adds, and the row moves to Sign in', async () => {
    pathHint[id] = { kind: 'add-to-path', folder: '%USERPROFILE%\\bin' }
    let finish: (v: unknown) => void = () => {}
    providerAccounts.addToPath.mockImplementation(() => new Promise((r) => { finish = r }))
    await open()
    expect(state(id)).toBe('nopath')
    expect(text(`assistant-account-${id}`)).toBe('Not on your PATH')
    expect(text(`assistant-note-${id}`)).toBe(`${NAME[id]} is in %USERPROFILE%\\bin, which is not on your PATH. Add to PATH adds that one folder for your Windows account.`)
    await press(`assistant-action-${id}`)
    expect(state(id)).toBe('adding')
    expect(text(`assistant-action-${id}`)).toBe('Adding')
    pathHint[id] = undefined
    nowIs(id, found(id))
    await act(async () => { finish({ ok: true, added: 'added', installation: found(id, { lastCheckedAt: ++clock }) }) })
    await flush()
    expect(state(id)).toBe('signin')
  })

  it('Add to PATH that does not work leaves the row, with the reason', async () => {
    pathHint[id] = { kind: 'add-to-path', folder: '%USERPROFILE%\\bin' }
    providerAccounts.addToPath.mockImplementation(async () => ({ ok: false, code: 'internal', message: 'Windows could not change your PATH.' }))
    await open()
    await press(`assistant-action-${id}`)
    expect(state(id)).toBe('nopath')
    expect(text(`assistant-note-${id}`)).toBe('Windows could not change your PATH.')
  })

  it('Sign in: switched on first, the browser note with Cancel and the printed address, then ready with who is signed in', async () => {
    nowIs(id, found(id))
    let answer: (v: unknown) => void = () => {}
    firstSetup.signIn.mockImplementation(() => new Promise((r) => { answer = r }))
    await open()
    expect(state(id)).toBe('signin')
    await press(`assistant-action-${id}`)
    expect(providerAccounts.setEnabled.mock.calls[0]).toEqual([id, true])
    expect(firstSetup.signIn).toHaveBeenCalledWith(id)
    expect(state(id)).toBe('signing-in')
    expect(text(`assistant-action-${id}`)).toBe('Signing in')
    expect(text(`assistant-note-${id}`)).toBe('Your browser is open. Finish signing in there.')
    expect(text(`assistant-stop-${id}`)).toBe('Cancel')
    await emit(listeners.signIn, { providerId: id, line: 'If the browser did not open, visit https://example.com/authorize?x=1 to sign in' })
    expect(text(`assistant-output-${id}`)).toContain('https://example.com/authorize?x=1')
    await act(async () => { answer({ ok: true, signIn: { outcome: 'signed-in', who: { checked: true, name: 'jane@example.com' } } }) })
    await flush()
    expect(state(id)).toBe('ready')
    expect(text(`assistant-account-${id}`)).toBe('Signed in as jane@example.com')
    expect(who[id]).toBe('jane@example.com')
    expect(get(`assistant-ready-${id}`)).not.toBeNull()
    expect(get(`assistant-action-${id}`)).toBeNull()
    expect(next().getAttribute('aria-disabled')).toBeNull()
  })

  it('shows the sign-in address as one line, cut at its end and whole when copied, the same for each', async () => {
    nowIs(id, found(id))
    await open()
    await press(`assistant-action-${id}`)
    const address = `https://example.com/authorize?response_type=code&state=${'a'.repeat(300)}`
    // Of two addresses printed, the one printed last is the one to open.
    await emit(listeners.signIn, { providerId: id, line: 'Reading https://example.com/terms first.' })
    await emit(listeners.signIn, { providerId: id, line: 'If your browser did not open, open this address:' })
    await emit(listeners.signIn, { providerId: id, line: address })
    const box = get(`assistant-output-${id}`)!
    expect(box.textContent).toBe(address)
    expect(box.classList.contains('one')).toBe(true)
    const css = readFileSync(path.resolve(__dirname, '../../../src/renderer/setup/setup.css'), 'utf8')
    expect(css).toContain('.setup-root .setup-tbox.one { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }')
  })

  it('an account that was not read is said as not checked', async () => {
    nowIs(id, found(id))
    firstSetup.signIn.mockImplementation(async () => ({ ok: true, signIn: { outcome: 'signed-in', who: { checked: false } } }))
    await open()
    await press(`assistant-action-${id}`)
    expect(text(`assistant-account-${id}`)).toBe('Signed in, account not checked')
    expect(who[id]).toBe(null)
  })

  it('a sign-in that was not finished says so and offers only the ways the package has', async () => {
    nowIs(id, found(id))
    firstSetup.signIn.mockImplementation(async () => ({ ok: true, signIn: { outcome: 'given-up' } }))
    await open()
    await press(`assistant-action-${id}`)
    expect(state(id)).toBe('signin')
    expect(text(`assistant-note-${id}`)).toBe('Sign-in was not finished. Press Sign in to try again.')
    expect(!!get(`assistant-way-device-${id}`)).toBe(id === 'codex')
    expect(!!get(`assistant-way-apiKey-${id}`)).toBe(id === 'codex')
    expect(get(`assistant-way-browser-${id}`)).toBeNull()
  })

  it('Cancel gives the sign-in up', async () => {
    nowIs(id, found(id))
    await open()
    await press(`assistant-action-${id}`)
    await press(`assistant-stop-${id}`)
    expect(firstSetup.cancelSignIn).toHaveBeenCalledWith(id)
  })

  it('a version that is too old is not ready: Update where the package has one, and an update that changed nothing says so', async () => {
    nowIs(id, found(id, { compatibility: 'too-old', version: '0.1.0' }))
    accounts = [{ id: 'a1', providerId: id, identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false }]
    await open()
    expect(state(id)).toBe('update')
    expect(text(`assistant-account-${id}`)).toBe('Too old for this app')
    expect(next().getAttribute('aria-disabled')).toBe('true')
    if (id === 'claude') { expect(get(`assistant-action-${id}`)).toBeNull(); return }
    expect(text(`assistant-action-${id}`)).toBe('Update')
    await press(`assistant-action-${id}`)
    expect(firstSetup.runInstaller).toHaveBeenCalledWith({ providerId: id, recipeId: `${id}-update`, method: 'script' })
    expect(state(id)).toBe('updating')
    await emit(listeners.ended, { providerId: id, outcome: 'not-updated' })
    await flush()
    expect(text(`assistant-note-${id}`)).toBe(`${NAME[id]} was not updated. Version 0.1.0 is still installed.`)
    expect(text(`assistant-action-${id}`)).toBe('Update')
  })

  it('an account signed in by a key is ready', async () => {
    nowIs(id, found(id))
    accounts = [{ id: 'a1', providerId: id, identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'apiKey', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false }]
    await open()
    expect(state(id)).toBe('ready')
  })

  it('an account nobody has read yet is asked once, then shown', async () => {
    // Main runs a check only for an assistant that is switched on.
    nowIs(id, found(id, { preference: 'on' }))
    accounts = [{ id: 'a1', providerId: id, identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState: 'unknown', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: true }]
    providerAccounts.refreshStatus.mockImplementation(async () => { accounts = [{ ...accounts[0], lastKnownAuthState: 'signed-in' }]; act(() => { useProviderAccountsStore.getState().receive({ ...snapshot(), revision: 2 } as never) }); return { ok: true, state: 'signed-in' } })
    await open()
    await flush()
    expect(providerAccounts.refreshStatus).toHaveBeenCalledTimes(1)
    expect(state(id)).toBe('ready')
    expect(text(`assistant-account-${id}`)).toBe('Signed in as jane@example.com')
    expect(who[id]).toBe('jane@example.com')
  })

  it('a check that answers before main has pushed the new state is not read as signed out', async () => {
    // Main pushes the changed list after its answer, not before it: the list is read again.
    nowIs(id, found(id, { preference: 'on' }))
    accounts = [{ id: 'a1', providerId: id, identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState: 'unknown', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: true }]
    providerAccounts.refreshStatus.mockImplementation(async () => { accounts = [{ ...accounts[0], lastKnownAuthState: 'signed-in' }]; return { ok: true, state: 'signed-in' } })
    await open()
    await flush()
    expect(state(id)).toBe('ready')
  })

  it('the other way to sign in gives the browser one up and opens the sign-in window for that way', async () => {
    if (id === 'claude') return
    nowIs(id, found(id))
    await open()
    await press(`assistant-action-${id}`)
    await press(`assistant-way-device-${id}`)
    expect(firstSetup.cancelSignIn).toHaveBeenCalledWith(id)
    expect(document.querySelector('[data-testid="sign-in-window"]')).not.toBeNull()
    expect(providerAccounts.beginSetup).toHaveBeenCalledWith({ providerId: id, method: 'device' })
  })

  it('an app that already holds an account of it signs it in the way Settings adds one', async () => {
    nowIs(id, found(id))
    firstSetup.signIn.mockImplementation(async () => ({ ok: false, code: 'already-signed-in', message: 'x' }))
    await open()
    await press(`assistant-action-${id}`)
    expect(document.querySelector('[data-testid="sign-in-window"]')).not.toBeNull()
  })
})

describe('an assistant that was switched off', () => {
  const account = (id: Id, lastKnownAuthState: string) => ({ id: 'a1', providerId: id, identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState, operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: true })
  /** Main keeps the switch, and the next snapshot says so. */
  const keepsTheSwitch = () => {
    let revision = 1
    providerAccounts.setEnabled.mockImplementation((async (id: Id, enabled: boolean) => {
      present[id] = { ...present[id], preference: enabled ? 'on' : 'off' }
      act(() => { useProviderAccountsStore.getState().receive({ ...snapshot(), revision: ++revision } as never) })
      return { ok: true }
    }) as any)
  }

  it('shows what main found, and Add to PATH switches it on before anything is added', async () => {
    present.codex = installation('codex', { preference: 'off' })
    pathHint.codex = { kind: 'add-to-path', folder: '%USERPROFILE%\\bin' }
    await open()
    expect(state('codex')).toBe('nopath')
    await press('assistant-action-codex')
    expect(providerAccounts.setEnabled.mock.calls[0]).toEqual(['codex', true])
    expect(providerAccounts.setEnabled.mock.invocationCallOrder[0]).toBeLessThan(providerAccounts.addToPath.mock.invocationCallOrder[0])
  })

  it('a switch-on main refuses adds nothing to PATH and says why', async () => {
    present.codex = installation('codex', { preference: 'off' })
    pathHint.codex = { kind: 'add-to-path', folder: '%USERPROFILE%\\bin' }
    providerAccounts.setEnabled.mockImplementation(async () => ({ ok: false, code: 'internal', message: 'No.' }))
    await open()
    await press('assistant-action-codex')
    expect(providerAccounts.addToPath).not.toHaveBeenCalled()
    expect(text('assistant-note-codex')).toBe('No.')
  })

  it('asks nothing of its account until its button is pressed, and asks it then', async () => {
    present.claude = found('claude', { preference: 'off' })
    accounts = [account('claude', 'unknown')]
    keepsTheSwitch()
    await open()
    expect(providerAccounts.refreshStatus).not.toHaveBeenCalled()
    expect(state('claude')).toBe('signin')
    await press('assistant-action-claude')
    expect(providerAccounts.refreshStatus).toHaveBeenCalledWith('a1')
  })

  describe.each<Id>(['claude', 'codex'])('%s, with an account nobody has read', (id) => {
    beforeEach(() => {
      present[id] = found(id, { preference: 'off' })
      accounts = [account(id, 'unknown')]
      keepsTheSwitch()
    })
    /** The check answers `state`, and the list holds it from then on. */
    const checkSays = (answer: string) => providerAccounts.refreshStatus.mockImplementation(async () => {
      accounts = [{ ...accounts[0], lastKnownAuthState: answer }]
      act(() => { useProviderAccountsStore.getState().receive({ ...snapshot(), revision: 100 } as never) })
      return { ok: true, state: answer }
    })

    it('says nothing of who is signed in, and keeps its button', async () => {
      await open()
      expect(state(id)).toBe('signin')
      expect(text(`assistant-account-${id}`)).toBe('')
      expect(text(`assistant-action-${id}`)).toBe('Sign in')
    })

    it('is switched on and read first: one that is signed in is ready, and no sign-in starts', async () => {
      checkSays('signed-in')
      await open()
      await press(`assistant-action-${id}`)
      expect(providerAccounts.setEnabled.mock.calls[0]).toEqual([id, true])
      expect(providerAccounts.refreshStatus).toHaveBeenCalledTimes(1)
      expect(firstSetup.signIn).not.toHaveBeenCalled()
      expect(state(id)).toBe('ready')
      expect(text(`assistant-account-${id}`)).toBe('Signed in as jane@example.com')
    })

    it('starts a sign-in once the check says it is not signed in', async () => {
      checkSays('signed-out')
      await open()
      await press(`assistant-action-${id}`)
      expect(firstSetup.signIn).toHaveBeenCalledWith(id)
      expect(providerAccounts.refreshStatus.mock.invocationCallOrder[0]).toBeLessThan(firstSetup.signIn.mock.invocationCallOrder[0])
      expect(state(id)).toBe('signing-in')
    })

    it('an account whose check could not tell is said not checked, not signed out, and Try again asks again', async () => {
      nowIs(id, found(id, { preference: 'on' }))
      accounts = [{ id: 'a1', providerId: id, identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState: 'unknown', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false }]
      providerAccounts.refreshStatus.mockImplementation(async () => ({ ok: true, state: 'unknown' }))
      await open()
      await flush()
      expect(state(id)).toBe('unchecked')
      expect(text(`assistant-account-${id}`)).toBe('Could not be checked')
      expect(text(`assistant-action-${id}`)).toBe('Try again')
      expect(text(`assistant-signin-link-${id}`)).toBe('Sign in')
      expect(text('setup-assistants-need')).toBe('Sign in with your account.')
      await press(`assistant-action-${id}`)
      await flush()
      expect(providerAccounts.refreshStatus).toHaveBeenCalledTimes(2)
      expect(firstSetup.signIn).not.toHaveBeenCalled()
      expect(text(`assistant-signin-link-${id}`)).toBe('Sign in')
    })

    it('a check that keeps not telling does not hold the page: Sign in from there leads to ready, and Next goes on', async () => {
      nowIs(id, found(id, { preference: 'on' }))
      accounts = [{ ...account(id, 'unknown'), legacyLinked: false }]
      providerAccounts.refreshStatus.mockImplementation(async () => ({ ok: true, state: 'unknown' }))
      const nowSignedIn = () => {
        accounts = [{ ...accounts[0], lastKnownAuthState: 'signed-in' }]
        act(() => { useProviderAccountsStore.getState().receive({ ...snapshot(), revision: 100 } as never) })
      }
      // Main's two answers for an account the app already holds: Claude Code's own sign-in runs; Codex is signed in the way Settings adds one.
      firstSetup.signIn.mockImplementation(async () => {
        if (id === 'codex') return { ok: false, code: 'already-signed-in', message: 'x' }
        nowSignedIn()
        return { ok: true, signIn: { outcome: 'signed-in', who: { checked: true, name: 'jane@example.com' } } }
      })
      await open()
      await flush()
      expect(next().getAttribute('aria-disabled')).toBe('true')
      await press(`assistant-signin-link-${id}`)
      await flush()
      expect(firstSetup.signIn).toHaveBeenCalledWith(id)
      if (id === 'codex') {
        expect(document.querySelector('[data-testid="sign-in-window"]')).not.toBeNull()
        nowSignedIn()
        await flush()
      }
      expect(state(id)).toBe('ready')
      expect(text(`assistant-account-${id}`)).toBe('Signed in as jane@example.com')
      expect(get(`assistant-signin-link-${id}`)).toBeNull()
      expect(next().getAttribute('aria-disabled')).toBeNull()
      await press('setup-next')
      expect(onNext).toHaveBeenCalledTimes(1)
    })

    it('starts no sign-in when the check could not tell: the row says why, and the next press signs in', async () => {
      providerAccounts.refreshStatus.mockImplementation(async () => ({ ok: false, code: 'internal', message: 'The check did not run.' }) as any)
      await open()
      await press(`assistant-action-${id}`)
      expect(firstSetup.signIn).not.toHaveBeenCalled()
      expect(state(id)).toBe('signin')
      expect(text(`assistant-note-${id}`)).toBe('The check did not run.')
      await press(`assistant-action-${id}`)
      expect(firstSetup.signIn).toHaveBeenCalledTimes(1)
    })

    it('starts no sign-in once the setup has gone while the check ran', async () => {
      let answer: (v: unknown) => void = () => {}
      providerAccounts.refreshStatus.mockImplementation((() => new Promise((r) => { answer = r })) as any)
      await open()
      await press(`assistant-action-${id}`)
      act(() => root.unmount())
      await act(async () => { answer({ ok: true, state: 'signed-out' }) })
      await flush()
      expect(firstSetup.signIn).not.toHaveBeenCalled()
    })
  })
})

describe('leaving page 1', () => {
  it('saves the ready ones on before the others off, then goes on', async () => {
    nowIs('codex', found('codex'))
    firstSetup.signIn.mockImplementation(async () => ({ ok: true, signIn: { outcome: 'signed-in', who: { checked: false } } }))
    await open()
    await press('assistant-action-codex')
    providerAccounts.setEnabled.mockClear()
    await press('setup-next')
    expect(providerAccounts.setEnabled.mock.calls).toEqual([['codex', true], ['claude', false]])
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it('a save main refuses holds the page and says why', async () => {
    nowIs('codex', found('codex'))
    firstSetup.signIn.mockImplementation(async () => ({ ok: true, signIn: { outcome: 'signed-in', who: { checked: false } } }))
    await open()
    await press('assistant-action-codex')
    providerAccounts.setEnabled.mockImplementation(async () => ({ ok: false, code: 'internal', message: 'No.' }))
    await press('setup-next')
    expect(onNext).not.toHaveBeenCalled()
    expect(text('setup-assistants-problem')).toBe('No.')
  })
})

describe('leaving page 1 while something of the other assistant is under way', () => {
  const signedIn = { id: 'a1', providerId: 'claude', identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false }
  beforeEach(() => {
    nowIs('claude', found('claude'))
    accounts = [signedIn]
  })

  it('an install: it is not switched off, so what it installs can be used', async () => {
    await open()
    await press('assistant-action-codex')
    expect(state('codex')).toBe('installing')
    providerAccounts.setEnabled.mockClear()
    await press('setup-next')
    expect(providerAccounts.setEnabled.mock.calls).toEqual([['claude', true], ['codex', true]])
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it('a sign-in: Next goes on, and says nothing of sessions or operations', async () => {
    nowIs('codex', found('codex'))
    providerAccounts.setEnabled.mockImplementation((async (id: Id, enabled: boolean) => (id === 'codex' && !enabled ? { ok: false, code: 'consumers', message: 'Sessions or operations are using this account.' } : { ok: true })) as any)
    await open()
    await press('assistant-action-codex')
    expect(state('codex')).toBe('signing-in')
    providerAccounts.setEnabled.mockClear()
    await press('setup-next')
    expect(providerAccounts.setEnabled.mock.calls).toEqual([['claude', true], ['codex', true]])
    expect(get('setup-assistants-problem')).toBeNull()
    expect(onNext).toHaveBeenCalledTimes(1)
  })
})

describe('leaving page 1 while the other assistant has not answered', () => {
  const signedIn = { id: 'a1', providerId: 'claude', identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false }
  beforeEach(() => {
    nowIs('claude', found('claude'))
    accounts = [signedIn]
  })
  /** The look for Codex answers `answer`; every other look answers as usual. */
  const codexLook = (answer: () => Promise<unknown>) => providerAccounts.discover.mockImplementation(((id: Id) => (id === 'codex'
    ? answer()
    : Promise.resolve({ ok: true, installation: { ...present[id], lastCheckedAt: ++clock }, pathHint: undefined }))) as any)
  const looked = (over: Record<string, unknown>) => () => Promise.resolve({ ok: true, installation: installation('codex', { ...over, lastCheckedAt: ++clock }) })

  it.each([
    ['still runs', () => new Promise(() => {}), 'looking'],
    ['did not answer in time', looked({ discoveryState: 'error' }), 'unchecked'],
    ['did not run at all', () => Promise.resolve({ ok: false, code: 'internal', message: 'No.' }), 'missing'],
  ])('a look that %s leaves it as it was saved', async (_what, answer, shown) => {
    codexLook(answer as () => Promise<unknown>)
    await open()
    expect(state('codex')).toBe(shown)
    await press('setup-next')
    expect(providerAccounts.setEnabled.mock.calls).toEqual([['claude', true]])
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['not installed', looked({ discoveryState: 'missing' })],
    ['a program that did not run', looked({ discoveryState: 'invalid' })],
  ])('an answer of %s switches it off', async (_what, answer) => {
    codexLook(answer)
    await open()
    await press('setup-next')
    expect(providerAccounts.setEnabled.mock.calls).toEqual([['claude', true], ['codex', false]])
  })
})

describe('the box of a failed install on Windows', () => {
  /** What Windows PowerShell printed for a host that could not be reached, as main sends the lines of a run. */
  const RECORDED = [
    'irm : Unable to connect to the remote server',
    'At line:1 char:24',
    '+ $failed = $true; try { irm https://claude.ai/install.ps1 | iex; $fail ...',
    '+                        ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
    '    + CategoryInfo          : InvalidOperation: (System.Net.HttpWebRequest:HttpWebRequest) [Invoke',
    '   -RestMethod], WebException',
    '    + FullyQualifiedErrorId : WebCmdletWebResponseException,Microsoft.PowerShell.Commands.InvokeRe',
    '   stMethodCommand',
  ]
  const GERMAN = [
    'irm : Die Verbindung mit dem Remoteserver kann nicht hergestellt werden.',
    'In Zeile:1 Zeichen:24',
    '+ $failed = $true; try { irm https://claude.ai/install.ps1 | iex; $fail ...',
    '+                        ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
    '    + CategoryInfo          : InvalidOperation: (System.Net.HttpWebRequest:HttpWebRequest) [Invoke',
    '   -RestMethod], WebException',
  ]
  const failedWith = async (lines: string[]) => {
    await open()
    await press('assistant-action-claude')
    for (const line of lines) await emit(listeners.line, { providerId: 'claude', line })
    await emit(listeners.ended, { providerId: 'claude', outcome: 'not-found' })
    await flush()
    expect(state('claude')).toBe('failed')
    return text('assistant-output-claude')
  }
  const box = (lines: string[]) => [`> ${LINE.claude}`, ...lines].join('\n')
  afterEach(() => { (globalThis as any).window.electronPlatform = 'win32' })

  it('has the command and the error\'s own words: not where in the command it stands', async () => {
    expect(await failedWith(RECORDED)).toBe(box([RECORDED[0]]))
  })

  it('goes by the form of a line, so another language reads the same', async () => {
    expect(await failedWith(GERMAN)).toBe(box([GERMAN[0]]))
  })

  it('keeps what the program says before and after, and a line of its own that ends in numbers', async () => {
    const lines = ['Downloading the installer', 'The server answered at 10.0.0.1:443: 502', '  and no more', ...RECORDED, '  Cleaning up', 'The install did not finish']
    expect(await failedWith(lines)).toBe(box(['Downloading the installer', 'The server answered at 10.0.0.1:443: 502', '  and no more', RECORDED[0], '  Cleaning up', 'The install did not finish']))
  })

  it('shows the lines as they came when nothing else would be left', async () => {
    expect(await failedWith(RECORDED.slice(1))).toBe(box(RECORDED.slice(1)))
  })

  it('keeps every line on another system', async () => {
    ;(globalThis as any).window.electronPlatform = 'linux'
    const lines = ['+ curl -fsSL https://claude.ai/install.sh', 'curl: (6) Could not resolve host: claude.ai']
    expect(await failedWith(lines)).toBe(box(lines))
  })
})

describe('Skip for now', () => {
  it('is off as it stands', async () => {
    const real = await vi.importActual<typeof import('../../../src/renderer/setup/skip-for-now')>('../../../src/renderer/setup/skip-for-now')
    expect(real.SKIP_FOR_NOW_OFFERED).toBe(false)
  })

  it('off, the page is the drawing: nothing under Next', async () => {
    await open()
    expect(get('setup-skip')).toBeNull()
    expect(container.textContent).not.toContain('Skip for now')
  })

  it('on, a quiet link under Next goes past the page though nothing is ready, and saves nothing', async () => {
    skip.offered = true
    await open()
    expect(text('setup-skip')).toBe('Skip for now')
    expect(next().getAttribute('aria-disabled')).toBe('true')
    await press('setup-skip')
    expect(onSkip).toHaveBeenCalledTimes(1)
    expect(onNext).not.toHaveBeenCalled()
    expect(providerAccounts.setEnabled).not.toHaveBeenCalled()
  })
})

describe('what a row says of being switched on', () => {
  it('is the saved answer of its package', async () => {
    present.claude = found('claude', { preference: 'on' })
    present.codex = found('codex', { preference: 'off' })
    await open()
    expect(onRows).toEqual({ claude: true, codex: false })
  })
})

describe('a look that failed', () => {
  it.each<Id>(['claude', 'codex'])('says %s could not be checked and offers Try again, which looks again', async (id) => {
    nowIs(id, installation(id, { discoveryState: 'unchecked' }))
    let broken = true
    providerAccounts.discover.mockImplementation((async (asked: Id) => (asked === id && broken
      ? { ok: false, code: 'internal', message: 'That did not work; try again.' }
      : { ok: true, installation: { ...present[asked], lastCheckedAt: ++clock }, pathHint: pathHint[asked] })) as any)
    await open()
    expect(state(id)).toBe('unchecked')
    expect(text(`assistant-version-${id}`)).toBe('Could not be checked')
    expect(text(`assistant-note-${id}`)).toBe('That did not work; try again.')
    expect(text(`assistant-action-${id}`)).toBe('Try again')
    broken = false
    nowIs(id, found(id))
    await press(`assistant-action-${id}`)
    expect(state(id)).toBe('signin')
    expect(get(`assistant-note-${id}`)).toBeNull()
  })
})

describe.each<Id>(['claude', 'codex'])('two presses on the button of %s before its switch is saved', (id) => {
  /** The switch is saved only when the test says so. */
  const slowSwitch = () => {
    const waiting: Array<() => void> = []
    providerAccounts.setEnabled.mockImplementation((() => new Promise((r) => { waiting.push(() => r({ ok: true })) })) as any)
    return async () => { await act(async () => { for (const done of waiting.splice(0)) done() }); await flush() }
  }
  const twice = async () => {
    await act(async () => { (get(`assistant-action-${id}`) as HTMLButtonElement).click() })
    await act(async () => { (get(`assistant-action-${id}`) as HTMLButtonElement).click() })
  }

  it('starts one sign-in', async () => {
    nowIs(id, found(id))
    await open()
    const saveNow = slowSwitch()
    await twice()
    await saveNow()
    expect(firstSetup.signIn).toHaveBeenCalledTimes(1)
    expect(providerAccounts.setEnabled).toHaveBeenCalledTimes(1)
  })

  it('starts one install', async () => {
    await open()
    const saveNow = slowSwitch()
    await twice()
    await saveNow()
    expect(firstSetup.runInstaller).toHaveBeenCalledTimes(1)
    expect(state(id)).toBe('installing')
  })

  it('adds the folder to PATH once', async () => {
    pathHint[id] = { kind: 'add-to-path', folder: '%USERPROFILE%\\bin' }
    await open()
    const saveNow = slowSwitch()
    await twice()
    await saveNow()
    expect(providerAccounts.addToPath).toHaveBeenCalledTimes(1)
  })
})

describe.each<Id>(['claude', 'codex'])('an account %s holds is asked only of a program that is there', (id) => {
  const unknown = { id: 'a1', providerId: id, identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState: 'unknown', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false }
  beforeEach(() => { accounts = [unknown] })

  it('not before the look has answered', async () => {
    present[id] = found(id, { preference: 'on' })
    providerAccounts.discover.mockImplementation((() => new Promise(() => {})) as any)
    await open()
    expect(providerAccounts.refreshStatus).not.toHaveBeenCalled()
  })

  it('not while it is not installed, and once an install has put it there', async () => {
    present[id] = installation(id, { preference: 'on' })
    await open()
    expect(providerAccounts.refreshStatus).not.toHaveBeenCalled()
    nowIs(id, found(id, { preference: 'on' }))
    await emit(listeners.ended, { providerId: id, outcome: 'installed' })
    await flush()
    expect(providerAccounts.refreshStatus).toHaveBeenCalledWith('a1')
  })

  it('not while it is too old, and once an update has mended that', async () => {
    present[id] = found(id, { preference: 'on', compatibility: 'too-old' })
    await open()
    expect(providerAccounts.refreshStatus).not.toHaveBeenCalled()
    nowIs(id, found(id, { preference: 'on' }))
    await emit(listeners.ended, { providerId: id, outcome: 'installed' })
    await flush()
    expect(providerAccounts.refreshStatus).toHaveBeenCalledWith('a1')
  })

  it('again after an install, when the first answer told nothing', async () => {
    present[id] = found(id, { preference: 'on' })
    providerAccounts.refreshStatus.mockImplementation(async () => ({ ok: false, code: 'internal', message: 'No.' }) as any)
    await open()
    expect(providerAccounts.refreshStatus).toHaveBeenCalledTimes(1)
    await emit(listeners.ended, { providerId: id, outcome: 'installed' })
    await flush()
    expect(providerAccounts.refreshStatus).toHaveBeenCalledTimes(2)
  })

  it('again after a PATH mend that worked, when the first answer told nothing', async () => {
    present[id] = found(id, { preference: 'on' })
    providerAccounts.refreshStatus.mockImplementation(async () => ({ ok: false, code: 'internal', message: 'No.' }) as any)
    await open()
    expect(providerAccounts.refreshStatus).toHaveBeenCalledTimes(1)
    // A later look no longer finds it: its folder is off PATH.
    nowIs(id, installation(id, { preference: 'on' }))
    pathHint[id] = { kind: 'add-to-path', folder: '%USERPROFILE%\\bin' }
    await emit(listeners.ended, { providerId: id, outcome: 'not-found' })
    await flush()
    expect(state(id)).toBe('nopath')
    expect(providerAccounts.refreshStatus).toHaveBeenCalledTimes(1)
    pathHint[id] = undefined
    nowIs(id, found(id, { preference: 'on' }))
    providerAccounts.addToPath.mockImplementation(async () => ({ ok: true, added: 'added', installation: found(id, { preference: 'on', lastCheckedAt: ++clock }) }) as any)
    await press(`assistant-action-${id}`)
    expect(providerAccounts.refreshStatus).toHaveBeenCalledTimes(2)
  })
})

describe('whether every assistant has answered', () => {
  it('not while a look still runs, and yes once it has answered', async () => {
    let answer: (v: unknown) => void = () => {}
    providerAccounts.discover.mockImplementation(((id: Id) => (id === 'codex'
      ? new Promise((r) => { answer = r })
      : Promise.resolve({ ok: true, installation: { ...present[id], lastCheckedAt: ++clock }, pathHint: undefined }))) as any)
    await open()
    expect(answered).toBe(false)
    await act(async () => { answer({ ok: true, installation: installation('codex', { discoveryState: 'missing', lastCheckedAt: ++clock }) }) })
    await flush()
    expect(answered).toBe(true)
  })

  it('not while an account is still being read, and yes once it has been', async () => {
    nowIs('claude', found('claude', { preference: 'on' }))
    accounts = [{ id: 'a1', providerId: 'claude', identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState: 'unknown', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false }]
    let answer: (v: unknown) => void = () => {}
    providerAccounts.refreshStatus.mockImplementation((() => new Promise((r) => { answer = r })) as any)
    await open()
    expect(answered).toBe(false)
    await act(async () => { answer({ ok: true, state: 'signed-out' }) })
    await flush()
    expect(answered).toBe(true)
  })
})

describe.each<Id>(['claude', 'codex'])('which account of %s the row names, and its first session starts on', (id) => {
  const account = (aid: string, label: string, isProviderDefault: boolean, lastKnownAuthState: string) => ({ id: aid, providerId: id, identityId: `i-${aid}`, lifecycle: 'active', isProviderDefault, isReviewerDefault: false, authMethod: 'browser', providerLabel: label, lastKnownAuthState, operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false })
  beforeEach(() => { nowIs(id, found(id, { preference: 'on' })) })

  it('the default one when it is signed in, though another is listed first', async () => {
    accounts = [account('a2', 'other@example.com', false, 'signed-in'), account('a1', 'default@example.com', true, 'signed-in')]
    await open()
    expect(text(`assistant-account-${id}`)).toBe('Signed in as default@example.com')
    expect(named[id]).toBe('a1')
  })

  it('a signed-in one when the default is signed out', async () => {
    accounts = [account('a1', 'default@example.com', true, 'signed-out'), account('a2', 'other@example.com', false, 'signed-in')]
    await open()
    expect(text(`assistant-account-${id}`)).toBe('Signed in as other@example.com')
    expect(named[id]).toBe('a2')
  })
})

describe.each<Id>(['claude', 'codex'])('what the list says of %s after a sign-in here', (id) => {
  let revision = 1
  const account = (lastKnownAuthState: string, over: Record<string, unknown> = {}) => ({ id: 'a1', providerId: id, identityId: 'i1', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser', providerLabel: 'jane@example.com', lastKnownAuthState, operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false, ...over })
  /** Main publishes its list again. */
  const published = async () => {
    await act(async () => { useProviderAccountsStore.getState().receive({ ...snapshot(), revision: ++revision } as never) })
    await flush()
  }
  const signInHere = async () => {
    nowIs(id, found(id, { preference: 'on' }))
    firstSetup.signIn.mockImplementation(async () => ({ ok: true, signIn: { outcome: 'signed-in', who: { checked: true, name: 'jane@example.com' } } }))
    await open()
    await press(`assistant-action-${id}`)
    expect(state(id)).toBe('ready')
    expect(text(`assistant-account-${id}`)).toBe('Signed in as jane@example.com')
  }

  it.each([
    ['signed out', () => [account('signed-out')]],
    ['blocked', () => [account('signed-in', { operationalState: 'blocked' })]],
    ['gone', () => []],
  ])('later says the account is %s: the list wins', async (_how, later) => {
    accounts = [account('signed-in')]
    firstSetup.signIn.mockImplementation(async () => ({ ok: true, signIn: { outcome: 'signed-in', who: { checked: true, name: 'jane@example.com' } } }))
    // Nothing was there before the sign-in: the list holds the account once it ended.
    accounts = []
    const answer = firstSetup.signIn.getMockImplementation()!
    firstSetup.signIn.mockImplementation((async () => { accounts = [account('signed-in')]; return answer() }) as any)
    nowIs(id, found(id, { preference: 'on' }))
    await open()
    await press(`assistant-action-${id}`)
    expect(state(id)).toBe('ready')
    accounts = later()
    await published()
    expect(state(id)).toBe('signin')
  })

  it('still holds from before the sign-in that it is signed out: the sign-in just made stands', async () => {
    accounts = [account('signed-out')]
    providerAccounts.refreshStatus.mockImplementation(async () => ({ ok: false, code: 'internal', message: 'No.' }) as any)
    await signInHere()
    expect(named[id]).toBe('a1')
  })

  it('later still says it is signed out, as it did at the sign-in: the sign-in stands', async () => {
    accounts = [account('signed-out')]
    providerAccounts.refreshStatus.mockImplementation(async () => ({ ok: false, code: 'internal', message: 'No.' }) as any)
    await signInHere()
    // Something else changed and main publishes a later list: this account reads as it did.
    accounts = [account('signed-out'), account('signed-out', { id: 'a2', isProviderDefault: false, providerLabel: 'other@example.com' })]
    await published()
    expect(state(id)).toBe('ready')
    expect(named[id]).toBe('a1')
  })

  it('an older list that says signed out, arriving late, takes nothing back', async () => {
    accounts = []
    firstSetup.signIn.mockImplementation((async () => { accounts = [account('signed-in')]; return { ok: true, signIn: { outcome: 'signed-in', who: { checked: true, name: 'jane@example.com' } } } }) as any)
    nowIs(id, found(id, { preference: 'on' }))
    await open()
    await press(`assistant-action-${id}`)
    expect(state(id)).toBe('ready')
    await act(async () => { useProviderAccountsStore.getState().receive({ ...snapshot(), revision: 1, accounts: [account('signed-out')] } as never) })
    await flush()
    expect(state(id)).toBe('ready')
    expect(text(`assistant-account-${id}`)).toBe('Signed in as jane@example.com')
  })

  it('has not read the account yet: it is asked once after the sign-in', async () => {
    accounts = [account('signed-out')]
    await signInHere()
    expect(providerAccounts.refreshStatus).toHaveBeenCalledWith('a1')
  })
})
