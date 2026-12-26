// @vitest-environment jsdom
/** 2.1.3-beta.45, the one short setup from its first page to its end: the order of its pages, the mark it comes back
 *  to, Back, what the first session makes, and what the end writes (read by this version and by one before it). */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '2.1.3-beta.45'
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })

const order: string[] = []
const saved: Array<[string, any]> = []
const finished = vi.fn(async () => true)
;(globalThis as any).window.electronAPI = {
  config: { save: vi.fn(async (key: string, data: unknown) => { saved.push([key, JSON.parse(JSON.stringify(data))]); return true }) },
  dialog: { openFolder: vi.fn(async () => '/work/checkout-flow') },
  ask: { answer: vi.fn(), cancel: vi.fn() },
  firstSetup: {
    finished,
    folder: vi.fn(async () => ({ dir: '/data', isDefault: true, canChange: true })),
    computerName: vi.fn(async () => 'STUDIO-PC'),
    folderThere: vi.fn(async () => true),
    screen: vi.fn(async () => ({ state: 'none', older: false })),
  },
  window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} },
}

const READY = { id: 'claude', name: 'Claude Code', publisher: 'Anthropic', signedInAs: 'jane@example.com', on: true, view: { state: 'ready', f1: '2.0.0', f2: 'Signed in as jane@example.com', lines: [], otherWays: [] } }
const OTHER = { id: 'codex', name: 'Codex', publisher: 'OpenAI', on: true, view: { state: 'missing', f1: 'Not installed', f2: '', action: { word: 'Install', do: 'install', busy: false }, lines: [], otherWays: [] } }
let assistantRows: any[] = [READY, OTHER]
/** Every assistant's look, and any account check, has answered. */
let assistantsAnswered = true
vi.mock('../../../src/renderer/setup/useAssistants', () => ({
  useAssistants: () => ({ rows: assistantRows, ready: assistantRows.filter((r) => r.view.state === 'ready').map((r) => r.id), answered: assistantsAnswered, dialog: null, closeDialog() {}, press() {}, stop() {}, way() {} }),
}))
const switched = vi.fn(async (_ids: string[], _ready: Set<string>, _underWay?: Set<string>, _unanswered?: Set<string>): Promise<{ ok: boolean }> => { order.push('switched'); return { ok: true } })
vi.mock('../../../src/renderer/onboarding/save-provider-choice', () => ({ saveSwitchedOn: (ids: string[], ready: Set<string>, underWay?: Set<string>, unanswered?: Set<string>) => switched(ids, ready, underWay, unanswered) }))
const launch = vi.fn((_config: any) => { order.push('launch'); return 'session-1' })
vi.mock('../../../src/renderer/hooks/useLaunchConfig', async (actual) => ({ ...(await actual<object>()), useLaunchConfig: () => launch }))

const { SetupFlow } = await import('../../../src/renderer/setup/SetupFlow')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
// As the app composes them: what a config holds is the package's own form.
const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()
const { EARLIER_SETUP_STEPS } = await import('../../../src/renderer/setup/finish')
const { setupDue } = await import('../../../src/renderer/setup/due')

let container: HTMLDivElement
let root: Root
const onDone = vi.fn()
beforeEach(() => {
  order.length = 0
  saved.length = 0
  assistantRows = [READY, OTHER]
  assistantsAnswered = true
  for (const f of [finished, switched, launch, onDone]) (f as any).mockClear()
  useAppMetaStore.setState({ meta: {}, isLoaded: true })
  useConfigStore.setState({ configs: [], groups: [], isLoaded: true } as any)
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: false, codexAnswered: true }, isLoaded: true })
  useProviderAccountsStore.setState({ snapshot: { providers: [], accounts: [] } as any })
  ;(globalThis as any).window.electronPlatform = 'win32'
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
})

const flush = async () => { for (let i = 0; i < 12; i++) await act(async () => { await Promise.resolve() }) }
const open = async () => { await act(async () => { root.render(<SetupFlow onDone={onDone} />) }); await flush() }
const press = async (id: string) => { await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="' + id + '"]')!.click() }); await flush() }
const heading = () => container.querySelector('[data-testid="setup-heading"]')!.textContent
const next = () => press('setup-next')
const mark = () => useAppMetaStore.getState().meta.setupPage
const dots = () => container.querySelectorAll('[data-testid="setup-steps"] > *').length

describe('the pages, in order', () => {
  it('walks Windows from the assistants to the first session, marking each page it is on', async () => {
    await open()
    const seen = [[heading(), mark()]]
    expect(dots()).toBe(7)
    for (let i = 0; i < 6; i++) { await next(); seen.push([heading(), mark()]) }
    expect(seen).toEqual([
      ['Your assistants', 'assistants'], ['Your sessions', 'sessions'], ['What the app adds', 'adds'], ['What the app keeps', 'yours'],
      ['There is a lot more', 'help'], ['Name this computer', 'name'], ['Your first session', 'first'],
    ])
    expect(switched).toHaveBeenCalledTimes(1)
    expect([...switched.mock.calls[0][1]]).toEqual(['claude'])
    expect(saved.filter(([k]) => k === 'appMeta').map(([, m]) => m.setupPage)).toContain('yours')
  })

  it('has the Mac permissions page before the name, on a Mac', async () => {
    ;(globalThis as any).window.electronPlatform = 'darwin'
    await open()
    expect(dots()).toBe(8)
    for (let i = 0; i < 5; i++) await next()
    expect(heading()).toBe('Permissions on this Mac')
    await next()
    expect(heading()).toBe('Name this computer')
  })

  it('comes back to the page it was on, and goes back from it', async () => {
    useAppMetaStore.setState({ meta: { setupPage: 'yours' } })
    await open()
    expect(heading()).toBe('What the app keeps')
    await press('setup-back')
    expect(heading()).toBe('What the app adds')
    expect(mark()).toBe('adds')
  })

  it('starts at the first page where the mark names no page of this platform', async () => {
    useAppMetaStore.setState({ meta: { setupPage: 'mac' } })
    await open()
    expect(heading()).toBe('Your assistants')
  })
})

describe('the first session page with no assistant ready', () => {
  const SIGNED_OUT = { ...READY, view: { state: 'signin', f1: '2.0.0', f2: 'Not signed in', action: { word: 'Sign in', do: 'sign-in', busy: false }, lines: [], otherWays: [] } }

  it('goes back to the assistants once every look has answered', async () => {
    assistantRows = [SIGNED_OUT, OTHER]
    useAppMetaStore.setState({ meta: { setupPage: 'first' } })
    await open()
    expect(heading()).toBe('Your assistants')
    expect(mark()).toBe('assistants')
  })

  it('stays while the assistants are still being looked at', async () => {
    assistantRows = [{ ...READY, view: { state: 'looking', f1: '', f2: '', lines: [], otherWays: [] } }, OTHER]
    assistantsAnswered = false
    useAppMetaStore.setState({ meta: { setupPage: 'first' } })
    await open()
    expect(heading()).toBe('Your first session')
  })
})

describe('the end of the setup', () => {
  const toFirst = async () => {
    useAppMetaStore.setState({ meta: { setupPage: 'first' } })
    await open()
    await press('setup-project-browse')
  }

  it('names each ready assistant\'s account on the first page by its address alone, as drawn', async () => {
    assistantRows = [READY, { ...OTHER, signedInAs: null, view: { state: 'ready', f1: '1.0.0', f2: 'Signed in, account not checked', lines: [], otherWays: [] } }]
    await toFirst()
    const said = (id: string) => container.querySelector(`[data-testid="setup-pick-${id}"] .setup-pick-t > span`)?.textContent
    expect(said('claude')).toBe('jane@example.com')
    expect(said('codex')).toBe('Signed in')
  })

  it('makes the first config of the chosen folder and assistant, starts it, then writes the setup done', async () => {
    finished.mockImplementation(async () => { order.push('finished'); return true })
    onDone.mockImplementation(() => order.push('done'))
    await toFirst()
    await next()
    const [config] = useConfigStore.getState().configs
    expect(config).toMatchObject({ label: 'checkout-flow', workingDirectory: '/work/checkout-flow', sessionType: 'local', provider: 'claude' })
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ id: config.id }))
    expect(order).toEqual(['switched', 'launch', 'finished', 'done'])
  })

  /** Two accounts of one assistant: the default signed out, the other signed in. */
  const two = (providerId: string, mirrored: boolean) => ['a1', 'a2'].map((id) => ({ id, providerId, identityId: 'i-' + id, lifecycle: 'active', isProviderDefault: id === 'a1', providerLabel: id + '@example.com', lastKnownAuthState: id === 'a1' ? 'signed-out' : 'signed-in', operationalState: 'ready', external: false, unverified: false, ...(mirrored ? { legacyId: 'profile-' + id } : {}) }))

  it('writes the account the page named into the first config, where a config holds one', async () => {
    useProviderAccountsStore.setState({ snapshot: { providers: [], accounts: two('codex', false), identities: [] } as any })
    assistantRows = [READY, { ...OTHER, accountId: 'a2', view: { state: 'ready', f1: '1.0.0', f2: 'Signed in as a2@example.com', lines: [], otherWays: [] } }]
    await toFirst()
    await press('setup-pick-codex')
    await next()
    expect(useConfigStore.getState().configs[0]).toMatchObject({ provider: 'codex', providerAccountId: 'a2' })
  })

  it('writes the account the page named, also one the list does not yet hold as signed in', async () => {
    // The list still has its default signed in and the named one signed out: its own rule would give the default.
    const behind = two('codex', false).map((a) => ({ ...a, lastKnownAuthState: a.id === 'a1' ? 'signed-in' : 'signed-out' }))
    useProviderAccountsStore.setState({ snapshot: { providers: [], accounts: behind, identities: [] } as any })
    assistantRows = [READY, { ...OTHER, accountId: 'a2', view: { state: 'ready', f1: '1.0.0', f2: 'Signed in as a2@example.com', lines: [], otherWays: [] } }]
    await toFirst()
    await press('setup-pick-codex')
    await next()
    expect(useConfigStore.getState().configs[0]).toMatchObject({ provider: 'codex', providerAccountId: 'a2' })
  })

  it('starts the first session on the account the page named, where the assistant\'s accounts are its own profiles', async () => {
    useProviderAccountsStore.setState({ snapshot: { providers: [], accounts: two('claude', true), identities: [] } as any })
    useAccountGateStore.setState({ predetermined: [] })
    assistantRows = [{ ...READY, accountId: 'a2' }, OTHER]
    await toFirst()
    await next()
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'profile-a2' }))
    // The page's press was the choice: the session is not asked again.
    expect(useAccountGateStore.getState().predetermined).toContain('session-1')
    // The saved config is as New config saves it: it follows the account last used.
    expect(useConfigStore.getState().configs[0].profileId).toBeUndefined()
  })

  const readyOff = { ...OTHER, on: false, view: { state: 'ready', f1: '1.0.0', f2: 'Signed in, account not checked', lines: [], otherWays: [] } }

  it('offers only an assistant that is ready and on, and switches on one that is ready and off', async () => {
    assistantRows = [READY, readyOff]
    await toFirst()
    expect(container.querySelector('[data-testid="setup-pick-claude"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="setup-pick-codex"]')).toBeNull()
    expect(said()).toEqual([[['claude', 'codex'], ['claude', 'codex'], []]])
  })

  const said = () => switched.mock.calls.map(([ids, ready, underWay]) => [ids, [...ready], [...(underWay ?? [])]])

  it('says why on the last page where switching one on was refused, and Start tries the save again', async () => {
    const WHY = 'That did not work; try again.'
    switched.mockImplementationOnce(async () => ({ ok: false, message: WHY }) as any)
    assistantRows = [{ ...OTHER, view: { state: 'missing', f1: 'Not installed', f2: '', lines: [], otherWays: [] } }, { ...readyOff, id: 'claude', name: 'Claude Code' }]
    useAppMetaStore.setState({ meta: { setupPage: 'first' } })
    await open()
    const problem = () => container.querySelector('[data-testid="setup-first-problem"]')
    const offered = () => container.querySelector('[data-testid="setup-pick-claude"]')
    expect(problem()?.textContent).toBe(WHY)
    expect(problem()?.getAttribute('role')).toBe('alert')
    expect(offered()).toBeNull()
    // Start is held, with no folder and no assistant: it tries the save again all the same.
    switched.mockImplementationOnce(async () => { assistantRows = [assistantRows[0], { ...assistantRows[1], on: true }]; return { ok: true } })
    await next()
    expect(switched).toHaveBeenCalledTimes(2)
    expect(offered()).not.toBeNull()
    expect(problem()).toBeNull()
    expect(launch).not.toHaveBeenCalled()
  })

  it('drops the words of a refusal once the page is left: a later visit does not show them', async () => {
    switched.mockImplementationOnce(async () => ({ ok: false, message: 'That did not work; try again.' }) as any)
    assistantRows = [READY, readyOff]
    useAppMetaStore.setState({ meta: { setupPage: 'first' } })
    await open()
    const problem = () => container.querySelector('[data-testid="setup-first-problem"]')
    expect(problem()).not.toBeNull()
    await press('setup-back')
    // Put right elsewhere meanwhile: nothing is left to save on the way back.
    assistantRows = [READY, { ...readyOff, on: true }]
    await next()
    expect(heading()).toBe('Your first session')
    expect(problem()).toBeNull()
  })

  it('saves who is on once more at Start, from what is ready then, before the first session starts', async () => {
    await toFirst()
    await next()
    expect(said()).toEqual([[['claude', 'codex'], ['claude'], []]])
    expect(order.indexOf('switched')).toBeLessThan(order.indexOf('launch'))
  })

  it('keeps one still installing on at the end', async () => {
    assistantRows = [READY, { ...OTHER, view: { state: 'installing', f1: '', f2: '', lines: [], otherWays: [] } }]
    await toFirst()
    await next()
    expect(said()).toEqual([[['claude', 'codex'], ['claude'], ['codex']]])
  })

  const look = (state: string, f1: string) => ({ ...OTHER, on: false, view: { state, f1, f2: '', lines: [], otherWays: [] } })

  it.each([['still being looked at', look('looking', '')], ['that could not be checked', look('unchecked', 'Could not be checked')]])(
    'leaves an assistant %s as it was saved, at Start and at the end', async (_what, other) => {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true }, isLoaded: true })
      assistantRows = [READY, other]
      await toFirst()
      await next()
      expect(switched.mock.calls.map((c) => [...(c[3] ?? [])])).toEqual([['codex']])
      // No answer was given about it, so the end of the setup gives none either.
      const s = useSettingsStore.getState().settings
      expect([s.codexAnswered, s.codexEnabled]).toEqual([DEFAULT_SETTINGS.codexAnswered, DEFAULT_SETTINGS.codexEnabled])
      expect(onDone).toHaveBeenCalledTimes(1)
    })

  it('saves who is on at the end of a setup with no first session, too', async () => {
    useAppMetaStore.setState({ meta: { setupPage: 'name', setupSkipped: true } })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, localMachineName: 'STUDIO-PC' }, isLoaded: true })
    await open()
    await next()
    expect(said()).toEqual([[['claude', 'codex'], ['claude'], []]])
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(launch).not.toHaveBeenCalled()
  })

  it('a save that fails at the end holds nothing: the session starts and the setup is done', async () => {
    switched.mockImplementationOnce(async () => ({ ok: false }))
    await toFirst()
    await next()
    expect(launch).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('writes the marks in one write, with what an earlier version reads, so it opens no setup either', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true }, isLoaded: true })
    await toFirst()
    await next()
    const meta = useAppMetaStore.getState().meta
    expect(meta).toMatchObject({ setupDone: '2.1.3-beta.45', lastSeenVersion: '2.1.3-beta.45', setupVersion: '2.1.3-beta.45' })
    expect(meta.onboardingCompletedVersion).toBeUndefined()
    expect(Object.keys(meta.completedSteps ?? {})).toEqual([...EARLIER_SETUP_STEPS])
    expect(saved.filter(([k, m]) => k === 'appMeta' && m.setupDone && !m.completedSteps)).toEqual([])
    const s = useSettingsStore.getState().settings
    expect([s.loggingConsentSeen, typeof s.loggingConsentVersion, s.codexAnswered, s.codexEnabled]).toEqual([true, 'number', true, false])
    expect(setupDue(meta, useConfigStore.getState().configs.length)).toBe(false)
  })

  it('keeps the answer about an assistant where one was given', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true, codexAnswered: true }, isLoaded: true })
    await toFirst()
    await next()
    expect(useSettingsStore.getState().settings.codexEnabled).toBe(true)
  })
})
