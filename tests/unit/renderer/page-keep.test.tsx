// @vitest-environment jsdom
//
// A page that holds unfinished work is kept (2.1.3-beta.40, One page tab,
// review round 2, finding 1). Replacing a page in the page tab closes it, and
// closing it loses a part-filled form and cancels a sign-in begun on it: on
// the base (several tabs) neither happened. So a part that holds such work
// says so through usePageKeep, the page pane reports it to App (PageHost's
// onKept), and opening another page PINS the page instead of closing it. No
// dialog, and nothing the user has to press.
//
// Two rules decide the hook: a HIDE does not let go (a page the user left for
// a session is still unfinished), and the page's real close does (the page is
// gone, so nothing is kept). The cases below are the hook (A), the parts that
// call it (B), and the sites that are pinned by their text (C): every page
// that holds work of its own is listed there, so one added later is a choice.
import React, { act, type ReactElement } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import type { AccountsSnapshot, ProviderInstallationView } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '0.0.0-test'

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

// ---------------------------------------------------------------- the bridge
const oauthCancel = vi.fn(async (_flowId: string) => ({ ok: true }))
const oauthPoll = vi.fn(() => new Promise(() => {}))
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
const bridge = () => new Proxy({
  github: { oauthPoll, oauthCancel, ghcliDetect: vi.fn(async () => ({ users: [] })) },
  providerAccounts: pa,
}, {
  get: (t: any, ns: string) => t[ns] ?? new Proxy(() => Promise.resolve(undefined), { get: () => () => Promise.resolve(undefined) }),
})

const { PageHost } = await import('../../../src/renderer/components/PageHost')
const { usePageKeep } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { default: OAuthDeviceFlow } = await import('../../../src/renderer/components/github/config/OAuthDeviceFlow')
const { AccountsDialogs } = await import('../../../src/renderer/components/accounts/AccountsRoute')
const { AddMachinePanel } = await import('../../../src/renderer/components/machines/AddMachinePanel')
const { ViewEditor } = await import('../../../src/renderer/components/accounts/bar/ViewEditor')
const { AddAccount } = await import('../../../src/renderer/components/accounts/bar/AddAccount')
const { default: AddProfileModal } = await import('../../../src/renderer/components/github/config/AddProfileModal')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')

let container: HTMLDivElement
let root: Root
/** What the page pane told App: true while the page holds unfinished work. Every call, in order. */
let told: boolean[]
const onKept = (on: boolean): void => { told.push(on) }
/** What the page pane lets App ask: does the page hold work right now. Null while no page is mounted. */
let reader: (() => boolean) | null
const onKeptReader = (read: (() => boolean) | null): void => { reader = read }

beforeEach(() => {
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = bridge()
  oauthCancel.mockClear()
  for (const fn of Object.values(pa)) fn.mockReset()
  pa.onChanged.mockImplementation(() => () => {})
  pa.onSignInOutput.mockImplementation(() => () => {})
  pa.cancelSignIn.mockImplementation(ok)
  pa.abandonSetup.mockImplementation(ok)
  pa.setEnabled.mockImplementation(ok)
  told = []
  reader = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve() }) }
const show = (el: ReactElement | null, shown: boolean) => act(async () => { root.render(el ? <PageHost shown={shown} onKept={onKept} onKeptReader={onKeptReader}>{el}</PageHost> : null) })
const q = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const press = async (id: string) => { await act(async () => { q(id)!.dispatchEvent(new MouseEvent('click', { bubbles: true })) }); await settle() }
const type = async (id: string, value: string) => {
  const el = q(id) as HTMLInputElement
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const typeInto = async (el: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
/** Whether the page holds work now: the last thing it told, false if it told nothing. */
const holds = (): boolean => told.at(-1) ?? false

// ------------------------------------------------------------ A: the hook
describe('usePageKeep', () => {
  function Part({ on, tag = 'a' }: { on: boolean; tag?: string }) {
    usePageKeep(on)
    return <span data-testid={`part-${tag}`} />
  }

  it('says the page holds work while a part does, and says no more when it lets go while the page is shown', async () => {
    await show(<Part on />, true)
    await settle()
    expect(told).toEqual([true])
    await show(<Part on={false} />, true)
    await settle()
    expect(told).toEqual([true, false])
  })

  it('tells a change, not a part: two parts say it once, and the page holds work until the last lets go', async () => {
    const both = (a: boolean, b: boolean) => <><Part on={a} tag="a" /><Part on={b} tag="b" /></>
    await show(both(true, true), true)
    await settle()
    expect(told).toEqual([true])
    await show(both(false, true), true)
    await settle()
    expect(told).toEqual([true])
    await show(both(false, false), true)
    await settle()
    expect(told).toEqual([true, false])
  })

  it('a part that holds nothing says nothing', async () => {
    await show(<Part on={false} />, true)
    await settle()
    expect(told).toEqual([])
  })

  it('a HIDE does not let go: the page still holds work, hidden and shown again, and no "no" is told on the way', async () => {
    await show(<Part on />, true)
    await settle()
    await show(<Part on />, false)
    await settle()
    expect(told).toEqual([true])
    await show(<Part on />, true)
    await settle()
    expect(told).toEqual([true])
    expect(holds()).toBe(true)
  })

  it('the page really closing says it holds nothing, hidden or not', async () => {
    await show(<Part on />, true)
    await settle()
    await show(null, true)
    await settle()
    expect(told).toEqual([true, false])
    // Hidden when it closes: its effects were already let go, and the close still tells.
    told.length = 0
    await show(<Part on />, true)
    await settle()
    await show(<Part on />, false)
    await settle()
    await show(null, false)
    await settle()
    expect(told).toEqual([true, false])
  })

  it('a part that goes while the page is hidden is not held after the show', async () => {
    await show(<Part on tag="a" />, true)
    await settle()
    expect(holds()).toBe(true)
    // The part is gone while the page is hidden (a connect answered while nobody looked).
    await show(<span />, false)
    await settle()
    await show(<span />, true)
    await settle()
    expect(holds(), 'nothing is left to keep').toBe(false)
  })

  // Review round 3: a hide takes two steps, and work that ends in the first
  // (the page leaves and the field is cleared, the bar closes, the part goes)
  // is work that ENDED, not work the hide interrupted.
  it('work that ends in the same step the page leaves is let go: nothing is parked', async () => {
    await show(<Part on />, true)
    await settle()
    expect(holds()).toBe(true)
    await show(<Part on={false} />, false)
    await settle()
    expect(holds()).toBe(false)
    expect(reader!()).toBe(false)
    await show(<Part on={false} />, true)
    await settle()
    expect(holds()).toBe(false)
  })

  it('a part that goes in the same step the page leaves is let go: nothing is parked', async () => {
    await show(<Part on />, true)
    await settle()
    await show(<span />, false)
    await settle()
    expect(holds()).toBe(false)
    expect(reader!()).toBe(false)
  })

  // What App asks when another page opens (usePageTabs): the work as it is NOW.
  // A hidden page runs no effect, so work that ends while it is hidden is never
  // told; each part keeps what it holds as it renders, and the page answers from that.
  describe('what the page holds now, for App to ask when another page opens', () => {
    it('work still going while the page is hidden: held', async () => {
      await show(<Part on />, true)
      await settle()
      await show(<Part on />, false)
      await settle()
      expect(told).toEqual([true])
      expect(reader!()).toBe(true)
    })

    it('work that ends while the page is hidden: not held, though nothing was told', async () => {
      await show(<Part on />, true)
      await settle()
      await show(<Part on />, false)
      await settle()
      await show(<Part on={false} />, false)
      await settle()
      expect(told, 'a hidden page tells nothing').toEqual([true])
      expect(reader!()).toBe(false)
      // Shown again, it tells what is so: it holds nothing.
      await show(<Part on={false} />, true)
      await settle()
      expect(holds()).toBe(false)
      expect(reader!()).toBe(false)
    })

    it('two parts: one ends while hidden, the other goes on: held; both end: not held', async () => {
      const both = (a: boolean, b: boolean) => <><Part on={a} tag="a" /><Part on={b} tag="b" /></>
      await show(both(true, true), true)
      await settle()
      await show(both(true, true), false)
      await settle()
      await show(both(false, true), false)
      await settle()
      expect(reader!()).toBe(true)
      await show(both(false, false), false)
      await settle()
      expect(reader!()).toBe(false)
    })

    // A known limit, said in the fragment: a part removed while its page is hidden
    // runs no cleanup (every effect was let go at the hide), so what it held at the
    // hide is counted until the page is shown, when the show lets it go.
    it('limit: a part removed while the page is hidden is still counted until the page is shown again', async () => {
      await show(<Part on />, true)
      await settle()
      await show(<Part on />, false)
      await settle()
      await show(<span />, false)
      await settle()
      expect(reader!()).toBe(true)
      await show(<span />, true)
      await settle()
      expect(reader!()).toBe(false)
      expect(holds()).toBe(false)
    })

    it('a page that is shown answers from its parts as they are', async () => {
      await show(<Part on />, true)
      await settle()
      expect(reader!()).toBe(true)
      await show(<Part on={false} />, true)
      await settle()
      expect(reader!()).toBe(false)
    })

    it('given while the page is mounted, and taken back when it closes', async () => {
      await show(<Part on />, true)
      await settle()
      expect(reader).not.toBeNull()
      await show(null, true)
      await settle()
      expect(reader).toBeNull()
    })
  })

  it('outside a page it does nothing and throws nothing', async () => {
    await act(async () => { root.render(<Part on />) })
    expect(q('part-a')).not.toBeNull()
  })
})

// ------------------------------------------------------ B: the parts
describe('Add machine (AddMachinePanel) holds work once a field is filled', () => {
  const panel = (onConnect: () => Promise<null> = async () => null) => (
    <AddMachinePanel
      fill={[]} passwordConfigs={new Set()} addedAt={() => undefined} nameOf={() => undefined}
      onConnect={onConnect} onInstall={async () => ({ ok: true, message: '' })} onRename={async () => ({ ok: true, message: '' })}
      onOpen={() => {}} onAdded={() => {}} onCancel={() => {}} onPickKeyFile={async () => null}
    />
  )

  it('an empty form holds nothing; a field typed does; emptied again, it does not', async () => {
    await show(panel(), true)
    await settle()
    expect(holds()).toBe(false)
    await type('machines-add-host', 'build-box.example')
    expect(holds()).toBe(true)
    await type('machines-add-host', '')
    expect(holds()).toBe(false)
  })

  it('a form left half filled holds it across a hide and a show', async () => {
    await show(panel(), true)
    await settle()
    await type('machines-add-user', 'dev')
    await show(panel(), false)
    await settle()
    await show(panel(), true)
    await settle()
    expect(holds()).toBe(true)
    expect(told.filter((t) => !t), 'never told "no" on the way').toEqual([])
  })

  it('a form sent to Connect is still held while main answers, and when it answers', async () => {
    let answer: (v: null) => void = () => {}
    const el = panel(() => new Promise<null>((r) => { answer = r }))
    await show(el, true)
    await settle()
    await type('machines-add-host', 'a.example')
    await type('machines-add-user', 'dev')
    await type('machines-add-key-file', '/keys/k')
    await press('machines-add-submit')
    expect(holds()).toBe(true)
    await act(async () => { answer(null) })
    await settle()
    expect(holds(), 'the form it was sent from is still there').toBe(true)
  })
})

describe('the GitHub device sign-in (OAuthDeviceFlow) holds work for as long as the card is there', () => {
  const flow = { flowId: 'flow-1', userCode: 'ABCD-1234', verificationUri: 'https://example.invalid/device', interval: 5, expiresIn: 900 }
  const card = () => <OAuthDeviceFlow flow={flow} onDone={() => {}} onCancel={() => {}} />

  it('mounted: held; hidden and shown: still held; the page closing: not', async () => {
    await show(card(), true)
    await settle()
    expect(holds()).toBe(true)
    await show(card(), false)
    await settle()
    await show(card(), true)
    await settle()
    expect(holds()).toBe(true)
    expect(told.filter((t) => !t)).toEqual([])
    await show(null, true)
    await settle()
    expect(holds()).toBe(false)
  })

  it('the card leaving while the page stays lets go', async () => {
    await show(card(), true)
    await settle()
    await show(<span />, true)
    await settle()
    expect(holds()).toBe(false)
  })
})

describe('the account sign-in (useSignInRun, Add account) holds work while its dialog is there', () => {
  const cap = { enabled: true, labelExperimental: false }
  const providerId = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
  const provider: ProviderInstallationView = {
    providerId, displayName: 'Second provider', enabled: true, preference: 'on', discoveryState: 'found', version: '0.155.1', compatibility: 'supported', managedAccounts: true,
    signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
  }
  const snapshot: AccountsSnapshot = {
    revision: 1, registry: { mode: 'ready' }, providers: [provider], identities: [], groups: [], accounts: [], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
  }
  const dialog = <AccountsDialogs dialog={{ kind: 'add', providerId }} closeDialog={() => {}} openDialog={() => {}} />

  it('the dialog open, hidden, shown: held; closed with the page: not', async () => {
    useProviderAccountsStore.setState({ snapshot, loaded: true })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(() => Promise.resolve()) } as never)
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise((r) => { finishSignIn = r }))
    await show(dialog, true)
    await settle()
    expect(holds()).toBe(true)
    await show(dialog, false)
    await settle()
    await show(dialog, true)
    await settle()
    expect(holds()).toBe(true)
    expect(told.filter((t) => !t)).toEqual([])
    pa.cancelSignIn.mockImplementation(async () => { finishSignIn({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    await show(null, true)
    await settle()
    expect(holds()).toBe(false)
  })
})

describe('the Accounts bar: a view being written, and an account being added, hold work once they are changed', () => {
  const providers = [...PROVIDER_IDS]
  const noop = () => {}
  const editor = (name = '') => (
    <ViewEditor view={{ id: 'v-0123456789abcdef', name, rules: [] }} saved={false} providers={providers} count={() => 0} onDraft={noop} onName={noop} onSave={async () => null} onDelete={async () => null} onClose={noop} />
  )

  it('a view: untouched holds nothing; a name typed or a rule added does; put back, it does not', async () => {
    await show(editor('Lab'), true)
    await settle()
    expect(holds()).toBe(false)
    await type('accounts-view-name', 'Lab ones')
    expect(holds()).toBe(true)
    await type('accounts-view-name', 'Lab')
    expect(holds()).toBe(false)
    await press('accounts-view-add-rule')
    expect(holds()).toBe(true)
  })

  it('a view being written is still held after a hide and a show', async () => {
    await show(editor(), true)
    await settle()
    await press('accounts-view-add-rule')
    await show(editor(), false)
    await settle()
    await show(editor(), true)
    await settle()
    expect(holds()).toBe(true)
  })

  it('an account being added: the name it opens with holds nothing; a name typed does', async () => {
    const el = <AddAccount providers={providers} items={[]} now={Date.now()} theme="dark" onAdd={async () => null} onAccent={noop} />
    await show(el, true)
    await settle()
    expect(holds()).toBe(false)
    await type('accounts-add-name', 'Spare box')
    expect(holds()).toBe(true)
    await show(el, false)
    await settle()
    await show(el, true)
    await settle()
    expect(holds()).toBe(true)
  })
})

describe('Add GitHub auth (AddProfileModal) holds work once a token, a label or repos are typed', () => {
  const advanced = async () => {
    const button = Array.from(document.body.querySelectorAll('button')).find((b) => /advanced auth options/i.test(b.textContent ?? ''))!
    await act(async () => { button.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    await settle()
  }
  const field = (placeholder: string) => document.body.querySelector(`input[placeholder^="${placeholder}"]`) as HTMLInputElement

  it('opened and empty: nothing; a token typed: held, across a hide and a show; emptied: not', async () => {
    const el = <AddProfileModal onClose={() => {}} />
    await show(el, true)
    await settle()
    await advanced()
    expect(holds()).toBe(false)
    await typeInto(field('Token'), 'ghp_x')
    expect(holds()).toBe(true)
    await show(el, false)
    await settle()
    await show(el, true)
    await settle()
    expect(holds()).toBe(true)
    await typeInto(field('Token'), '')
    expect(holds()).toBe(false)
    await typeInto(field('Label'), 'work')
    expect(holds()).toBe(true)
  })
})

// ---------------------------------------- C: the sites pinned by their text
// Their parts need the whole page around them to draw (the Settings tabs, the
// Accounts page's data, the Feature Guide), so each is pinned by the line that
// says it, and the list is closed: a `usePageKeep(` anywhere else in src is a
// choice that must be listed here, with what it keeps.
describe('every part that holds work of its own says so, and the list is closed', () => {
  const src = (f: string) => fs.readFileSync(path.resolve(__dirname, '../../../src/renderer', f), 'utf8').replace(/\r\n/g, '\n')
  const SITES: Array<[file: string, pin: RegExp, what: string]> = [
    ['components/machines/AddMachinePanel.tsx', /usePageKeep\(host !== '' \|\| user !== '' \|\| keyFile !== '' \|\| password !== '' \|\| name !== '' \|\| port !== '22'\)/, 'a field filled (a step past the form needs host and user, so it is always filled)'],
    ['components/github/config/OAuthDeviceFlow.tsx', /usePageKeep\(true\)/, 'the card exists only while a sign-in runs'],
    ['components/settings/accounts/AddProviderAccountDialog.tsx', /usePageKeep\(true\)/, 'the dialog exists only while an account is being signed in (both dialogs use useSignInRun)'],
    ['components/github/config/AddProfileModal.tsx', /usePageKeep\(patToken !== '' \|\| patLabel !== '' \|\| patRepos !== '' \|\| patSaving\)/, 'a token, a label or repos typed, or a save under way'],
    ['components/github/config/HooksGatewaySection.tsx', /usePageKeep\(value !== String\(initial\)\)/, 'a port typed and not saved'],
    ['components/settings/CustomCommandsTab.tsx', /usePageKeep\(editing !== null\)/, 'the button dialog is open'],
    ['components/accounts/bar/ViewEditor.tsx', /usePageKeep\(/, 'a view whose name or rules were changed'],
    ['components/accounts/bar/AddAccount.tsx', /usePageKeep\(/, 'a name typed, or an add under way'],
    ['components/accounts/useAccountsPageData.ts', /usePageKeep\(webSignIn !== null\)/, 'a claude.ai sign-in the page is following'],
    ['components/FeatureGuidePage.tsx', /usePageKeep\(question\.trim\(\) !== ''\)/, 'a question typed and not sent'],
  ]

  it.each(SITES)('%s', (file, pin) => {
    expect(src(file)).toMatch(pin)
  })

  it('no other file calls it', () => {
    const found = ['components', 'hooks', 'stores', 'onboarding']
      .flatMap((dir) => walk(path.resolve(__dirname, '../../../src/renderer', dir)))
      .filter((f) => /^\s*(\w+ = )?usePageKeep\(/m.test(fs.readFileSync(f, 'utf8')) && !/paneOcclusionStore\.ts$/.test(f))
      .map((f) => path.relative(path.resolve(__dirname, '../../../src/renderer'), f).replace(/\\/g, '/'))
      .sort()
    expect(found).toEqual(SITES.map(([f]) => f).sort())
  })
})

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : []
  })
}
