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
import React, { act, useSyncExternalStore, type ReactElement } from 'react'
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
const oauthStart = vi.fn(() => new Promise<unknown>(() => {}))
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
  github: { oauthStart, oauthPoll, oauthCancel, ghcliDetect: vi.fn(async () => ({ users: [] })) },
  providerAccounts: pa,
}, {
  get: (t: any, ns: string) => t[ns] ?? new Proxy(() => Promise.resolve(undefined), { get: () => () => Promise.resolve(undefined) }),
})

const { PageHost } = await import('../../../src/renderer/components/PageHost')
const { usePageTabs } = await import('../../../src/renderer/hooks/usePageTabs')
const { usePageKeep } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { default: OAuthDeviceFlow } = await import('../../../src/renderer/components/github/config/OAuthDeviceFlow')
const { SignInWindow } = await import('../../../src/renderer/components/accounts/sign-in/SignInWindow')
const { _resetSignInRunStoreForTest, useSignInRunStore } = await import('../../../src/renderer/stores/signInRunStore')
const { SignInAgainStep } = await import('../../../src/renderer/components/accounts/sign-in/SignInAgainStep')
const { SignInRunBody } = await import('../../../src/renderer/components/accounts/sign-in/SignInRunBody')
const { KeyStep } = await import('../../../src/renderer/components/accounts/sign-in/KeyStep')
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
  oauthStart.mockReset()
  oauthStart.mockImplementation(() => new Promise<unknown>(() => {}))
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
  _resetSignInRunStoreForTest()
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

  // This test was written in the red commit a17e30a17 and dropped, without a word, by its
  // green commit c93375805. A part that is NEW in a page that is hidden runs no effect of its
  // own until the show, so it was never counted: the merge check of the page tab found a
  // GitHub sign-in card that mounts in a hidden Settings page and was lost to the next page.
  it('the page is told it is hidden when React hides it, not a step before: a cleanup in between is a real one', async () => {
    await show(<Part on />, true)
    await settle()
    // The page leaves, and in the same step its part goes. Then the part is back (the page is hidden by now).
    await show(<span />, false)
    await settle()
    await show(<Part on />, false)
    await settle()
    expect(reader!()).toBe(true)
    // Shown with it back: the page holds it, and tells so.
    await show(<Part on />, true)
    await settle()
    expect(holds()).toBe(true)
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

    // Once a known limit (a part removed while its page is hidden stayed counted until the page was
    // shown): React runs an insertion effect's cleanup when a component is deleted, hidden or not,
    // and not at a hide, so a part that is gone is let go at once.
    it('a part removed while the page is hidden is let go at once, not at the next show', async () => {
      await show(<Part on />, true)
      await settle()
      await show(<Part on />, false)
      await settle()
      expect(reader!()).toBe(true)
      await show(<span />, false)
      await settle()
      expect(reader!(), 'it is gone: nothing is held, though the page is still hidden').toBe(false)
      await show(<span />, true)
      await settle()
      expect(reader!()).toBe(false)
      expect(holds()).toBe(false)
    })

    it('a part that is new in a hidden page is counted, and let go when it goes while the page is still hidden', async () => {
      await show(<span />, true)
      await settle()
      await show(<span />, false)
      await settle()
      await show(<Part on />, false)
      await settle()
      expect(reader!()).toBe(true)
      await show(<span />, false)
      await settle()
      expect(reader!()).toBe(false)
    })

    it('a part that is new in a hidden page and holds nothing counts for nothing, and one that begins to hold counts from then', async () => {
      await show(<span />, true)
      await settle()
      await show(<span />, false)
      await settle()
      await show(<Part on={false} />, false)
      await settle()
      expect(reader!()).toBe(false)
      await show(<Part on />, false)
      await settle()
      expect(reader!()).toBe(true)
    })

    it('a part that is new in a hidden page tells the page at the show, once, and holds it from then like any part', async () => {
      await show(<span />, true)
      await settle()
      await show(<span />, false)
      await settle()
      await show(<Part on />, false)
      await settle()
      expect(told, 'a hidden page tells nothing').toEqual([])
      await show(<Part on />, true)
      await settle()
      expect(told).toEqual([true])
      await show(<span />, true)
      await settle()
      expect(told).toEqual([true, false])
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

describe('the account sign-in (the sign-in window, Add account) holds work while it is there', () => {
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

  it('the window open, hidden, shown: held; closed with the page: not', async () => {
    useProviderAccountsStore.setState({ snapshot, loaded: true })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(() => Promise.resolve()) } as never)
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise((r) => { finishSignIn = r }))
    await show(dialog, true)
    await settle()
    expect(holds()).toBe(true)
    await act(async () => { document.querySelector<HTMLElement>('[data-testid="sign-in-way-browser"]')!.click() })
    await act(async () => { document.querySelector<HTMLElement>('[data-testid="sign-in-continue"]')!.click() })
    await settle()
    expect(pa.signIn).toHaveBeenCalled()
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

// ------------------------------- B2: the real parts, in the real page tabs
// The merge check of the page tab ran these flows with the real parts. A part
// that FINISHES its work finishes by being removed, and a part that is removed in
// a hidden page ran no cleanup, so the finished page was pinned by the next page
// opened (no Unpin, and What's New says any other page is replaced). A part that
// MOUNTS in a hidden page was never counted, so a sign-in card that began while
// the user looked at a session was lost to the next page. Each case uses the real
// part, the real usePageKeep, the real PageHost and the real usePageTabs, and asks
// what the strip holds after Logs opens.
describe('the real parts in the real page tabs: what a finished or a begun flow does to the next page', () => {
  type Pages = { page: string | null; pinned: string[] }
  let ctl: { view: string; pages: Pages; show: (v: any) => void }
  let scene: Record<string, ReactElement | null> = {}
  /** What each page's pane lets App ask (usePageTabs' keepReader): does the page hold work right now. */
  const readers: Record<string, (() => boolean) | null> = {}
  const listeners = new Set<() => void>()
  /** What each page draws (by its name), changed from outside as a parent changes it: a bar closes, a dialog goes. */
  const setScene = async (next: Record<string, ReactElement | null>) => {
    scene = next
    await act(async () => { listeners.forEach((l) => l()) })
    await settle()
  }
  function Tabs() {
    const t = usePageTabs()
    ctl = t as never
    const now = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => scene)
    return <>{t.panes.map((v) => (
      <PageHost key={`page-pane:${v}`} shown={t.view === v} onKept={(on) => t.keep(v, on)} onKeptReader={(r) => { readers[v] = r; t.keepReader(v, r) }}>{now[v] ?? null}</PageHost>
    ))}</>
  }
  const mountTabs = async (first: Record<string, ReactElement | null>) => {
    scene = first
    await act(async () => { root.render(<Tabs />) })
    await settle()
  }
  const go = async (v: string) => { await act(async () => { ctl.show(v) }); await settle() }
  const logs = <span data-testid="logs-page" />
  afterEach(() => { scene = {}; listeners.clear(); for (const k of Object.keys(readers)) delete readers[k] })

  describe('a flow that finishes while its page is hidden removes its part: the next page replaces the page', () => {
    it('Machines: the add panel is filled, a session shows, the install finishes and the panel closes, Logs opens', async () => {
      const panel = (
        <AddMachinePanel
          fill={[]} passwordConfigs={new Set()} addedAt={() => undefined} nameOf={() => undefined}
          onConnect={async () => null} onInstall={async () => ({ ok: true, message: '' })} onRename={async () => ({ ok: true, message: '' })}
          onOpen={() => {}} onAdded={() => {}} onCancel={() => {}} onPickKeyFile={async () => null}
        />
      )
      await mountTabs({ machines: panel, logs })
      await go('machines')
      await type('machines-add-host', 'build-box.example')
      await type('machines-add-user', 'dev')
      await go('sessions')
      await setScene({ machines: <span data-testid="machines-bar-closed" />, logs })
      await go('logs')
      expect(ctl.pages).toEqual({ page: 'logs', pinned: [] })
    })

    it('Accounts, an account being signed in (the sign-in window of the second provider): the sign-in finishes and the window goes, Logs opens', async () => {
      const cap = { enabled: true, labelExperimental: false }
      const providerId = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
      const provider: ProviderInstallationView = {
        providerId, displayName: 'Second provider', enabled: true, preference: 'on', discoveryState: 'found', version: '0.155.1', compatibility: 'supported', managedAccounts: true,
        signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
      }
      useProviderAccountsStore.setState({ snapshot: { revision: 1, registry: { mode: 'ready' }, providers: [provider], identities: [], groups: [], accounts: [], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [] } as AccountsSnapshot, loaded: true })
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(() => Promise.resolve()) } as never)
      pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
      pa.signIn.mockImplementation(() => new Promise(() => {}))
      await mountTabs({ accounts: <SignInWindow providerId={providerId} open={{ kind: 'add' }} onClose={() => {}} />, logs })
      await go('accounts')
      expect(readers.accounts!(), 'the dialog holds its page while it is open').toBe(true)
      await go('sessions')
      // The sign-in finishes: the dialog calls onClose, and the page takes the dialog away (closeDialog).
      await setScene({ accounts: <span data-testid="accounts-dialog-closed" />, logs })
      await go('logs')
      expect(ctl.pages).toEqual({ page: 'logs', pinned: [] })
    })

    it('Accounts, Add account: a name typed, a session shows before the add answers, the bar closes, Logs opens', async () => {
      const providers = [PROVIDER_IDS[0]]
      const bar = <AddAccount providers={providers} items={[]} now={Date.now()} theme="dark" onAdd={async () => null} onAccent={() => {}} snapshot={null} onShow={() => {}} />
      await mountTabs({ accounts: bar, logs })
      await go('accounts')
      await type('accounts-add-name', 'Spare box')
      await go('sessions')
      await setScene({ accounts: <span data-testid="accounts-bar-closed" />, logs })
      await go('logs')
      expect(ctl.pages).toEqual({ page: 'logs', pinned: [] })
    })
  })

  describe('a flow that begins while its page is hidden is counted: the next page pins the page', () => {
    const flow = { flowId: 'flow-1', userCode: 'ABCD-1234', verificationUri: 'https://example.invalid/device', interval: 5, expiresIn: 900 }
    const signInButton = () => Array.from(document.body.querySelectorAll('button')).find((b) => /sign in with github|starting/i.test(b.textContent ?? ''))!
    const press = async () => { await act(async () => { signInButton().dispatchEvent(new MouseEvent('click', { bubbles: true })) }); await settle() }

    it('Settings: the GitHub sign-in card mounts in the hidden page (the code arrives while a session shows); Logs pins Settings, and the card is still there', async () => {
      let answer: (v: unknown) => void = () => {}
      oauthStart.mockImplementation(() => new Promise((r) => { answer = r }))
      await mountTabs({ settings: <AddProfileModal onClose={() => {}} />, logs })
      await go('settings')
      await press()
      await go('sessions')
      await act(async () => { answer(flow) })
      await settle()
      expect(document.getElementById('gh-device-flow-title'), 'the card mounted in the hidden page').not.toBeNull()
      await go('logs')
      expect(ctl.pages).toEqual({ page: 'logs', pinned: ['settings'] })
      expect(document.getElementById('gh-device-flow-title'), 'the card is still there').not.toBeNull()
      expect(oauthCancel, 'nothing cancelled the sign-in').not.toHaveBeenCalled()
    })

    it('Settings: the sign-in that is only being asked for (no code yet) holds its page', async () => {
      oauthStart.mockImplementation(() => new Promise(() => {}))
      await mountTabs({ settings: <AddProfileModal onClose={() => {}} />, logs })
      await go('settings')
      expect(readers.settings!(), 'nothing asked yet').toBe(false)
      await press()
      expect(readers.settings!(), 'being asked for').toBe(true)
      await go('sessions')
      await go('logs')
      expect(ctl.pages).toEqual({ page: 'logs', pinned: ['settings'] })
    })

    it('Settings: a sign-in that was asked for and fails ends the hold', async () => {
      oauthStart.mockImplementation(async () => { throw new Error('no network') })
      await mountTabs({ settings: <AddProfileModal onClose={() => {}} />, logs })
      await go('settings')
      await press()
      expect(readers.settings!()).toBe(false)
    })
  })

  describe('work that is still running while its page is hidden is still pinned', () => {
    it('the GitHub sign-in card, there before the page was left', async () => {
      const card = <OAuthDeviceFlow flow={{ flowId: 'flow-2', userCode: 'WXYZ-9876', verificationUri: 'https://example.invalid/device', interval: 5, expiresIn: 900 }} onDone={() => {}} onCancel={() => {}} />
      await mountTabs({ settings: card, logs })
      await go('settings')
      await go('sessions')
      await go('logs')
      expect(ctl.pages).toEqual({ page: 'logs', pinned: ['settings'] })
      expect(document.getElementById('gh-device-flow-title')).not.toBeNull()
    })

    it('an add panel with a field filled that stays', async () => {
      const panel = (
        <AddMachinePanel
          fill={[]} passwordConfigs={new Set()} addedAt={() => undefined} nameOf={() => undefined}
          onConnect={async () => null} onInstall={async () => ({ ok: true, message: '' })} onRename={async () => ({ ok: true, message: '' })}
          onOpen={() => {}} onAdded={() => {}} onCancel={() => {}} onPickKeyFile={async () => null}
        />
      )
      await mountTabs({ machines: panel, logs })
      await go('machines')
      await type('machines-add-host', 'build-box.example')
      await go('sessions')
      await go('logs')
      expect(ctl.pages).toEqual({ page: 'logs', pinned: ['machines'] })
    })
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
    ['components/accounts/sign-in/SignInWindow.tsx', /usePageKeep\(true\)/, 'the window exists only while an account is being signed in or set up'],
    ['components/accounts/sign-in/KeyStep.tsx', /usePageKeep\(has\)/, 'a key typed and not handed over'],
    ['components/accounts/sign-in/HoldsPage.tsx', /usePageKeep\(true\)/, 'a name typed over the one offered, drawn only while there is one'],
    ['components/github/config/AddProfileModal.tsx', /usePageKeep\(patToken !== '' \|\| patLabel !== '' \|\| patRepos !== '' \|\| patSaving \|\| starting\)/, 'a token, a label or repos typed, a save under way, or a sign-in being asked for'],
    ['components/github/config/HooksGatewaySection.tsx', /usePageKeep\(value !== String\(initial\)\)/, 'a port typed and not saved'],
    ['components/settings/CustomCommandsTab.tsx', /usePageKeep\(editing !== null\)/, 'the button dialog is open'],
    ['components/accounts/bar/ViewEditor.tsx', /usePageKeep\(/, 'a view whose name or rules were changed'],
    ['components/accounts/bar/AddAccount.tsx', /usePageKeep\(/, 'a name typed, or an add under way'],
    ['components/accounts/useAccountsPageData.ts', /usePageKeep\(webSignIn !== null\)/, 'a claude.ai sign-in the page is following'],
    ['components/FeatureGuidePage.tsx', /usePageKeep\(query\.trim\(\) !== ''\)/, 'words typed in the field'],
    ['components/GlobalLogsView.tsx', /usePageKeep\(exporting\)/, 'an Export all under way (its count is said to the page, which another page opening would otherwise close)'],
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

describe('a key typed and not handed over holds work', () => {
  it('held while the field has something in it, let go when it is emptied', async () => {
    const none = () => {}
    await show(<KeyStep providerName="Second provider" sentence={null} keyGone={false} onKey={none} onField={none} onCancel={none} />, true)
    await settle()
    expect(holds()).toBe(false)
    await typeInto(q('sign-in-key') as HTMLInputElement, 'typed-only-for-this-test-07')
    await settle()
    expect(holds()).toBe(true)
    await typeInto(q('sign-in-key') as HTMLInputElement, '')
    await settle()
    expect(holds()).toBe(false)
  })
})

describe('a name half typed in a naming step holds work', () => {
  const cap = { enabled: true, labelExperimental: false }
  const providerId = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
  const provider: ProviderInstallationView = {
    providerId, displayName: 'Second provider', enabled: true, preference: 'on', discoveryState: 'found', version: '0.155.1', compatibility: 'supported', managedAccounts: true,
    signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
  }
  const account = {
    id: 'acc-old', providerId, identityId: 'id-old', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser',
    lastKnownAuthState: 'signed-out', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active',
    external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
  } as never
  const snapshot: AccountsSnapshot = {
    revision: 1, registry: { mode: 'ready' }, providers: [provider], identities: [{ id: 'id-old', friendlyName: 'Old', colourKey: 'indigo' }], groups: [],
    accounts: [account], pendingSetups: [{ accountId: 'acc-new', providerId, method: 'browser', state: 'credentials-written', external: false, createdAt: 1, signingIn: false }],
    externalDefaults: [], conflicts: [], reviewerNotices: [],
  }
  const nameField = () => q('sign-in-name') as HTMLInputElement

  it('"A different account" in sign in again: held while the name typed differs from the one offered', async () => {
    useProviderAccountsStore.setState({ snapshot, loaded: true })
    await show(<SignInAgainStep account={account} onStart={() => {}} onShow={() => {}} />, true)
    await press('sign-in-who-different')
    expect(holds()).toBe(false)
    const offered = nameField().value
    await typeInto(nameField(), 'Half typed')
    await settle()
    expect(holds()).toBe(true)
    await typeInto(nameField(), offered)
    await settle()
    expect(holds()).toBe(false)
  })

  it('the step after a sign-in: held while the name typed differs from the one offered', async () => {
    useProviderAccountsStore.setState({ snapshot, loaded: true })
    const runId = useSignInRunStore.getState().open('acc-new')!
    const none = () => {}
    // The run as the store has it, as the panel and the window give it.
    const Shell = () => {
      const run = useSignInRunStore((s) => s.runs.find((r) => r.id === runId))!
      return <SignInRunBody run={run} onCancel={none} onOtherWay={none} onClose={none} onDiscard={none} onShow={none} />
    }
    await show(<Shell />, true)
    await settle()
    expect(holds()).toBe(false)
    const offered = nameField().value
    await typeInto(nameField(), 'Half typed')
    await settle()
    expect(holds()).toBe(true)
    await typeInto(nameField(), offered)
    await settle()
    expect(holds()).toBe(false)
  })
})
