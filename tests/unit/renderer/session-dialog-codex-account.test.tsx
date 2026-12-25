// @vitest-environment jsdom
/**
 * WP2 commit 6 (canvas F6 / F9): the per-launch confirm of this computer's own
 * sign-in. The account field of the New session dialog that used to share this
 * file moved with the dialog to the config editor (2.1.3-beta.39); its cases
 * live in config-editor-account.test.tsx and config-editor-carried.test.tsx.
 *
 *  - the per-launch confirm asked before a later launch: one answer per
 *    question, never early, focus on Cancel; drawn as the approved Notices
 *    and dialogs mockup v1 (2.1.3-beta.34): the account and its state, the
 *    More menu (Use another account opens the Switch Account dialog).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { snapshot, provider, work, personal, old, local, parked, gone } from './accounts-snapshot-harness'
import LaunchAckConfirm, { LAUNCH_ACK_ARM_MS } from '../../../src/renderer/components/LaunchAckConfirm'
import { useLaunchAckStore } from '../../../src/renderer/stores/launchAckStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useSwitchMenuStore } from '../../../src/renderer/components/switch-account/switchMenuStore'
import { listenGoToSession } from '../../../src/renderer/lib/goToSession'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  // Main names the folder of this computer's own sign-in (no CODEX_HOME set).
  useProviderAccountsStore.setState({ snapshot: snapshot({ externalDefaults: [{ providerId: 'codex', home: '~/.codex' }] }), loaded: true })
  // The user said they use Codex: its configs can launch.
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, codexEnabled: true, codexAnswered: true } })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

// O5 (owner decision 2026-10-11): the line every confirmation of a launch on
// the sign-in already on this computer says, as its Accounts row does.
const RETIRING = 'This sign-in is being retired: on the Accounts page, add a Codex account, make it the default, then make this one inactive and archive it.'

describe('the per-launch confirm asked before a later launch', () => {
  const ask = (sessionId: string, over: Record<string, unknown> = {}) =>
    useLaunchAckStore.getState().request({ sessionId, sessionLabel: sessionId, accountName: "This computer's Codex (~/.codex)", email: 'alex@example.com', external: true, unknown: false, ...over } as never)
  const click = (testId: string) => act(() => { (document.querySelector(`[data-testid="${testId}"]`) as HTMLButtonElement).click() })
  /** A More menu item: the menu opened, then the item pressed. */
  const pick = (key: string) => { click('launch-ack-more'); click(`launch-ack-${key}`) }
  // Two clocks: the monotonic one the confirm arms on, and the wall clock,
  // which may step (NTP after sleep, a VM resume) and must not matter.
  let mono = 5_000
  let wall = 1_700_000_000_000
  beforeEach(() => {
    useLaunchAckStore.setState({ queue: [] })
    mono = 5_000
    wall = 1_700_000_000_000
    vi.spyOn(performance, 'now').mockImplementation(() => mono)
    vi.spyOn(Date, 'now').mockImplementation(() => wall)
  })
  afterEach(() => { vi.restoreAllMocks() })
  /** Let the question on screen arm. */
  const wait = () => { mono += LAUNCH_ACK_ARM_MS + 1; wall += LAUNCH_ACK_ARM_MS + 1 }

  it('a wall clock stepped backward never strands the question: it arms 300 ms after it was shown', async () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    let first!: Promise<boolean>
    let second!: Promise<boolean>
    act(() => { first = ask('s-1'); second = ask('s-2') })
    // An hour's step backward on the wall clock while the question is up.
    wall -= 3_600_000
    mono += LAUNCH_ACK_ARM_MS + 1
    click('launch-ack-launch')
    await expect(first).resolves.toBe(true)
    // ...and the question queued behind it is not stranded either.
    mono += LAUNCH_ACK_ARM_MS + 1
    click('launch-ack-cancel')
    await expect(second).resolves.toBe(false)
  })

  // 2.1.3-beta.34 lane ND (the approved "Notices and dialogs" mockup v1,
  // dlg-start): the title, one line (the account and its state), the More
  // menu, Cancel and Start. The Codex sign-in already on this computer reads
  // retiring (O5); its email is the account's hover, not a sentence.
  it('asks about the Codex sign-in on this computer: Start <config>?, the account and its state, with focus on Cancel', () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    expect(document.querySelector('[data-testid="launch-ack-confirm"]')).toBeNull()
    act(() => { void ask('s-1') })
    const panel = document.querySelector('[data-testid="launch-ack-confirm"]')!
    expect(panel.getAttribute('aria-describedby')).toBe('launch-ack-question')
    expect(panel.className.split(' ')).toContain('nd-dlg')
    expect(document.getElementById('launch-ack-title')!.textContent).toBe('Start s-1?')
    expect(document.getElementById('launch-ack-question')!.textContent).toBe("This computer's Codex (~/.codex) retiring")
    expect(document.querySelector('[data-testid="launch-ack-state"]')!.textContent).toBe('retiring')
    expect(document.querySelector('[data-testid="launch-ack-account"]')!.getAttribute('title')).toBe("This computer's Codex (~/.codex) (alex@example.com)")
    const buttons = Array.from(panel.querySelectorAll('button'))
    expect(buttons.map((b) => b.getAttribute('data-testid'))).toEqual(['launch-ack-more', 'launch-ack-cancel', 'launch-ack-launch'])
    expect(buttons.map((b) => b.textContent)).toEqual(['', 'Cancel', 'Start'])
    expect(buttons[0].getAttribute('aria-label')).toBe('More')
    expect(buttons[0].getAttribute('aria-haspopup')).toBe('menu')
    expect(buttons[2].className.split(' ')).toEqual(expect.arrayContaining(['kr-btn', 'kr-btn--go']))
    expect(document.activeElement).toBe(document.querySelector('[data-testid="launch-ack-cancel"]'))
    // None of the old sentences.
    for (const old of ['Launch with', 'Confirm the sign-in', 'cannot check who', 'every launch asks', 'being retired', 'Open Accounts instead', 'Or start it on another']) {
      expect(panel.textContent, old).not.toContain(old)
    }
  })

  it('an account added in the app reads not verified, with its own colour; the where-chip shows the tab\'s harness and machine', () => {
    useSessionStore.setState({ sessions: [{ id: 's-w', sessionType: 'local', provider: 'codex', providerAccountId: 'acc-work', label: 'Build' }] as never })
    try {
      act(() => { root.render(React.createElement(LaunchAckConfirm)) })
      act(() => { void ask('s-w', { sessionLabel: 'Build', accountName: 'Work', email: undefined, external: false }) })
      expect(document.getElementById('launch-ack-title')!.textContent).toBe('Start Build?')
      expect(document.getElementById('launch-ack-question')!.textContent).toBe('Work not verified')
      // Its identity's colour, as the Accounts page draws it (Work: indigo).
      expect((document.querySelector('#launch-ack-question .nd-dot') as HTMLElement).style.background).toBe('rgb(70, 181, 110)')
      const where = document.querySelector('[data-testid="launch-ack-where"]')!
      expect(where.querySelector('.hpill')!.getAttribute('data-harness')).toBe('codex')
      expect(document.querySelector('[data-testid="launch-ack-where-conn"]')).toBeNull()
      expect(document.querySelector('[data-testid="launch-ack-where-machine"]')!.textContent).toBe('Local')
    } finally {
      useLaunchAckStore.getState().withdraw('s-w')
      useSessionStore.setState({ sessions: [] as never })
    }
  })

  it('answers the waiting launch once armed', async () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    let answer!: Promise<boolean>
    act(() => { answer = ask('s-1') })
    wait()
    click('launch-ack-launch')
    await expect(answer).resolves.toBe(true)
    expect(document.querySelector('[data-testid="launch-ack-confirm"]')).toBeNull()
  })

  it('each new question starts with focus on Cancel, never where the last answer left it', () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    act(() => { void ask('s-1'); void ask('s-2') })
    wait()
    const launch = document.querySelector('[data-testid="launch-ack-launch"]') as HTMLButtonElement
    act(() => { launch.focus() })
    act(() => { launch.click() })
    expect(document.getElementById('launch-ack-question')).not.toBeNull()
    expect(document.activeElement).toBe(document.querySelector('[data-testid="launch-ack-cancel"]'))
  })

  it('ignores a click that lands before the question has been on screen long enough', async () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    act(() => { void ask('s-1') })
    click('launch-ack-launch')
    expect(useLaunchAckStore.getState().isPending('s-1')).toBe(true)
  })

  it('two quick activations never approve the next session', async () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    let first!: Promise<boolean>
    let second!: Promise<boolean>
    act(() => { first = ask('s-1'); second = ask('s-2') })
    wait()
    click('launch-ack-launch')
    // The second click of a double activation lands on s-2's question.
    click('launch-ack-launch')
    await expect(first).resolves.toBe(true)
    expect(useLaunchAckStore.getState().isPending('s-2')).toBe(true)
    expect(document.getElementById('launch-ack-title')!.textContent).toBe('Start s-2?')
    void second
  })

  it('a question withdrawn between render and click never lets the click land on the next one', async () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    let second!: Promise<boolean>
    act(() => { void ask('s-1'); second = ask('s-2') })
    wait()
    const launchForS1 = document.querySelector('[data-testid="launch-ack-launch"]') as HTMLButtonElement
    // s-1's view goes away (a restart) while its question is on screen...
    act(() => { useLaunchAckStore.getState().withdraw('s-1') })
    // ...and a click aimed at s-1's button arrives afterwards.
    act(() => { launchForS1.click() })
    expect(useLaunchAckStore.getState().isPending('s-2')).toBe(true)
    // Nor does a click on the new question count before it has armed.
    click('launch-ack-launch')
    expect(useLaunchAckStore.getState().isPending('s-2')).toBe(true)
    wait()
    click('launch-ack-cancel')
    await expect(second).resolves.toBe(false)
  })

  it('stays hidden while a boot gate owns the screen, keeping the question queued', () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm, { suppressed: true })) })
    act(() => { void ask('s-2') })
    expect(document.querySelector('[data-testid="launch-ack-confirm"]')).toBeNull()
    expect(useLaunchAckStore.getState().isPending('s-2')).toBe(true)
    useLaunchAckStore.getState().withdraw('s-2')
  })

  it('says not checked when the account list could not be read', () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    act(() => { void ask('api-server', { unknown: true, external: false, email: undefined, accountName: 'this Codex account' }) })
    expect(document.getElementById('launch-ack-title')!.textContent).toBe('Start api-server?')
    expect(document.getElementById('launch-ack-question')!.textContent).toBe('this Codex account not checked')
    useLaunchAckStore.getState().withdraw('api-server')
  })

  it('O5: on the sign-in already on this computer it reads retiring; Open Accounts (in More) answers No (once armed) and opens the Accounts page', async () => {
    const opened = vi.fn()
    window.addEventListener('app:openAccounts', opened)
    try {
      act(() => { root.render(React.createElement(LaunchAckConfirm)) })
      let answer!: Promise<boolean>
      act(() => { answer = ask('s-1') })
      expect(document.querySelector('[data-testid="launch-ack-state"]')!.textContent).toBe('retiring')
      // Focus still starts on Cancel.
      expect(document.activeElement).toBe(document.querySelector('[data-testid="launch-ack-cancel"]'))
      // Too early: nothing is answered, nothing opens.
      pick('open-accounts')
      expect(useLaunchAckStore.getState().isPending('s-1')).toBe(true)
      expect(opened).not.toHaveBeenCalled()
      wait()
      pick('open-accounts')
      await expect(answer).resolves.toBe(false)
      expect(opened).toHaveBeenCalledTimes(1)
      // It still launches with a yes.
      let again!: Promise<boolean>
      act(() => { again = ask('s-2') })
      wait()
      click('launch-ack-launch')
      await expect(again).resolves.toBe(true)
      // An unverified account added in the app is not said to be retiring.
      act(() => { void ask('s-3', { external: false, accountName: 'Work' }) })
      expect(document.querySelector('[data-testid="launch-ack-state"]')!.textContent).toBe('not verified')
      useLaunchAckStore.getState().withdraw('s-3')
    } finally {
      window.removeEventListener('app:openAccounts', opened)
    }
  })

  it('O5: Open Accounts answers only the question on screen; every other queued launch, even on that sign-in, is still asked as before', async () => {
    const opened = vi.fn()
    window.addEventListener('app:openAccounts', opened)
    try {
      act(() => { root.render(React.createElement(LaunchAckConfirm)) })
      // A restart that restored several tabs on that sign-in queues one each.
      let a!: Promise<boolean>, b!: Promise<boolean>, agentRetry!: Promise<boolean>
      act(() => {
        a = ask('tab-1')
        b = ask('tab-2')
        void ask('tab-work', { external: false, accountName: 'Work' })
        agentRetry = ask('agent-1', { retryAgent: true })
      })
      wait()
      pick('open-accounts')
      await expect(a).resolves.toBe(false)
      expect(opened).toHaveBeenCalledTimes(1)
      // Nothing else was answered: the next launch on that sign-in is the
      // question on screen now, and it arms afresh.
      expect(useLaunchAckStore.getState().queue.map((p) => p.sessionId)).toEqual(['tab-2', 'tab-work', 'agent-1'])
      expect(document.getElementById('launch-ack-title')!.textContent).toBe('Start tab-2?')
      pick('open-accounts')
      expect(useLaunchAckStore.getState().isPending('tab-2')).toBe(true)
      expect(opened).toHaveBeenCalledTimes(1)
      // It can still be launched, as before.
      wait()
      click('launch-ack-launch')
      await expect(b).resolves.toBe(true)
      wait()
      click('launch-ack-cancel')
      // A Cloud Agent Retry on that sign-in is asked as a retry, and Open
      // Accounts answers it alone.
      expect(useLaunchAckStore.getState().queue.map((p) => p.sessionId)).toEqual(['agent-1'])
      wait()
      pick('open-accounts')
      await expect(agentRetry).resolves.toBe(false)
      expect(opened).toHaveBeenCalledTimes(2)
      expect(useLaunchAckStore.getState().queue).toEqual([])
    } finally {
      window.removeEventListener('app:openAccounts', opened)
    }
  })

  it('Escape with the More menu open closes the menu and leaves the question up; a second Escape is Cancel', async () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    let answer!: Promise<boolean>
    act(() => { answer = ask('s-1') })
    wait()
    click('launch-ack-more')
    expect(document.querySelector('[data-testid="launch-ack-more-menu"]')).not.toBeNull()
    const esc = () => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    expect(document.querySelector('[data-testid="launch-ack-more-menu"]')).toBeNull()
    expect(useLaunchAckStore.getState().isPending('s-1')).toBe(true)
    esc()
    await expect(answer).resolves.toBe(false)
  })
})

// 2.1.3-beta.34 lane ND (the approved "Notices and dialogs" mockup v1,
// dlg-start): "Use another account" in the More menu; 2.1.3-beta.44: it shows
// the tab and opens the one Switch account list at its status line, whose
// press starts it on the account picked through the switch's own path. It
// replaces the O5 picker that sat in the confirm: no new flow.
describe('the per-launch confirm: Use another account opens the Switch account list', () => {
  const ask = (sessionId: string, over: Record<string, unknown> = {}) =>
    useLaunchAckStore.getState().request({ sessionId, sessionLabel: sessionId, accountName: "This computer's Codex (~/.codex)", email: 'alex@example.com', external: true, unknown: false, accountId: 'acc-local', ...over } as never)
  const click = (testId: string) => act(() => { (document.querySelector(`[data-testid="${testId}"]`) as HTMLButtonElement).click() })
  const items = () => Array.from(document.querySelectorAll('[data-testid="launch-ack-more-menu"] [role="menuitem"]')).map((i) => i.textContent)
  let mono = 5_000
  beforeEach(() => {
    useLaunchAckStore.setState({ queue: [] })
    useSwitchMenuStore.setState({ open: null, signIns: {} })
    useSessionStore.setState({ sessions: [{ id: 's-1', sessionType: 'local', provider: 'codex', providerAccountId: 'acc-local', label: 's-1' }] as never })
    mono = 5_000
    vi.spyOn(performance, 'now').mockImplementation(() => mono)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    useSwitchMenuStore.setState({ open: null, signIns: {} })
    useSessionStore.setState({ sessions: [] as never })
  })
  const wait = () => { mono += LAUNCH_ACK_ARM_MS + 1 }

  it('the More menu: Use another account, then Open Accounts, for a tab the app holds', () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    act(() => { void ask('s-1') })
    click('launch-ack-more')
    expect(items()).toEqual(['Use another account…', 'Open Accounts'])
    // The old picker is gone.
    expect(document.querySelector('[data-testid="launch-ack-account-select"]')).toBeNull()
    expect(document.querySelector('[data-testid="launch-ack-switch-note"]')).toBeNull()
    expect(document.body.textContent).not.toContain('Use this account')
    useLaunchAckStore.getState().withdraw('s-1')
  })

  it('answers No once armed, then shows the tab and opens the list for it; too early does neither', async () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    let answer!: Promise<unknown>
    act(() => { answer = ask('s-1') })
    click('launch-ack-more'); click('launch-ack-use-other')
    expect(useLaunchAckStore.getState().isPending('s-1')).toBe(true)
    expect(useSwitchMenuStore.getState().open).toBeNull()
    const shown: string[] = []
    const stop = listenGoToSession((id) => shown.push(id))
    wait()
    click('launch-ack-more'); click('launch-ack-use-other')
    await expect(answer).resolves.toBe(false)
    expect(useSwitchMenuStore.getState().open).toMatchObject({ sessionId: 's-1', from: 'strip' })
    expect(shown).toEqual(['s-1'])
    stop()
    expect(document.querySelector('[data-testid="launch-ack-confirm"]')).toBeNull()
  })

  it('not offered for an agent retry, nor for a tab the app does not hold: Open Accounts alone', () => {
    act(() => { root.render(React.createElement(LaunchAckConfirm)) })
    act(() => { void useLaunchAckStore.getState().request({ sessionId: 'agent-1', sessionLabel: 'agent-1', accountName: 'x', external: true, unknown: false, retryAgent: true }) })
    click('launch-ack-more')
    expect(items()).toEqual(['Open Accounts'])
    useLaunchAckStore.getState().withdraw('agent-1')
    act(() => { void ask('s-elsewhere') })
    click('launch-ack-more')
    expect(items()).toEqual(['Open Accounts'])
    useLaunchAckStore.getState().withdraw('s-elsewhere')
  })

  it('the store: a question is answered yes or no and nothing else; withdrawn is a no', async () => {
    // No third answer: O5's "launch on another account instead" went with
    // the confirm's in-place picker, and with it the store's way to give it.
    expect(Object.keys(useLaunchAckStore.getState())).not.toContain('switchAccount')
    expect(Object.keys(useLaunchAckStore.getState())).not.toContain('requestChoice')
    let plain!: Promise<boolean>
    act(() => { plain = ask('p-1') })
    expect(Object.keys(useLaunchAckStore.getState().queue[0])).not.toContain('offerSwitch')
    const id = useLaunchAckStore.getState().queue[0].requestId
    useLaunchAckStore.getState().answer(id, true)
    await expect(plain).resolves.toBe(true)
    // Withdrawn is a no, as before.
    let gone!: Promise<unknown>
    act(() => { gone = ask('w-1') })
    useLaunchAckStore.getState().withdraw('w-1')
    await expect(gone).resolves.toBe(false)
  })
})

