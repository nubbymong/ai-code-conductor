// @vitest-environment jsdom
//
// The Accounts page as the 2.1.3-beta.31 dashboard
// (the approved v3 design; plan 3.1, section 5's L2 tests), with
// 2.1.3-beta.32's approved "Accounts page" mockup v1 (cards, no overview,
// no sentence: tests/unit/renderer/accounts-cards-page.test.tsx has its
// eight changes), drawn from the owner's seed (ten Claude Code profiles and
// a Codex registry account, tests/unit/renderer/fixtures/accounts-page-
// seeds.ts) with fake actions:
//  - the harness chips (2.1.3-beta.40), Claude and Codex, after the views,
//    while the page holds accounts of both: one assistant's accounts at a
//    time, a press on the pressed one lists both; the context a beta.31 tile
//    press saved shows as the pressed chip;
//  - the contexts: Availability (with Hide in use), All, a saved view;
//  - an account whose only session has no tab here (kept on a machine): In
//    use on the band and the pill, out under Hide in use, and its figure is
//    the reading's, not waiting for a session's;
//  - the three bar modes in one bar; the saved view editor with its live
//    count, Save view and Delete view at the far end;
//  - a rename and a colour from the bar on the line at once;
//  - the right-click menu; Make inactive moving the card;
//  - a throwaway's days left on its line (the spark went with mockup v2);
//  - what the ledger's page did and the dashboard keeps: Escape, no
//    accounts, a failed list, the foot, macOS's one account, one account.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { AccountsPage, resetAccountsPageMemory } from '../../../src/renderer/components/accounts/AccountsPage'
import type { AccountsPageActions, AccountsPageData, ActionResult } from '../../../src/renderer/components/accounts/model'
import type { AccountRunningSession, AccountView as SavedView } from '../../../src/shared/account-views'
import { TabOnScreen } from '../../../src/renderer/stores/paneOcclusionStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { WAITING_FIRST_LINE } from '../../../src/renderer/components/accounts/usage-parts'
import { changelog } from '../../../src/renderer/changelog'
import { DAY, NOW, emptySeed, firstSeed, loadErrorSeed, ownerSeed, pid, profileKey, registryKey, rid, type Seed } from './fixtures/accounts-page-seeds'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const OK: ActionResult = { ok: true }
function fakeActions(over: Partial<AccountsPageActions> = {}): AccountsPageActions {
  return {
    setContext: vi.fn(), saveView: vi.fn(async () => null), deleteView: vi.fn(async () => {}), setThrowaway: vi.fn(async () => null),
    addWith: vi.fn(async () => null), addAccount: vi.fn(), signInAgain: vi.fn(),
    setActive: vi.fn(async () => OK), rename: vi.fn(async () => null), recolour: vi.fn(async () => null),
    makeReviewer: vi.fn(async () => OK), setSettingsChoice: vi.fn(async () => OK), makeDefault: vi.fn(async () => OK), checkSignIn: vi.fn(async () => OK),
    signOut: vi.fn(async () => OK), remove: vi.fn(async () => OK), setAuthMethod: vi.fn(async () => OK),
    webSignIn: vi.fn(async () => OK), webSignOut: vi.fn(async () => OK), openArtifacts: vi.fn(async () => OK),
    openTokenomics: vi.fn(), openAccountsSettings: vi.fn(), reload: vi.fn(),
    reconcileSignIn: vi.fn(async () => OK), setAuthBrowser: vi.fn(async () => OK), detectBrowsers: vi.fn(async () => []),
    webCancel: vi.fn(), goToSession: vi.fn(), resolveConflict: vi.fn(async () => OK),
    signInOnMachine: vi.fn(() => null), adoptOnMachine: vi.fn(), openMachine: vi.fn(),
    ...over,
  }
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  resetAccountsPageMemory()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  vi.useRealTimers()
})

/** The owner's seed with no account's details open. */
function seed(over: Partial<Seed> = {}): Seed {
  return { ...ownerSeed(), initialOpen: null, ...over }
}

async function draw(s: Seed, actions: AccountsPageActions = fakeActions()) {
  const { initialOpen, reloadProfiles: _r, ...data } = s
  await act(async () => {
    root.render(<TabOnScreen shown><AccountsPage data={data as Omit<AccountsPageData, 'now'>} actions={actions} initialOpen={initialOpen ?? undefined} /></TabOnScreen>)
  })
  await act(async () => { await Promise.resolve() })
}

const all = (testId: string, r: ParentNode = document) => Array.from(r.querySelectorAll(`[data-testid="${testId}"]`)) as HTMLElement[]
const one = (testId: string, r: ParentNode = document) => r.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null
const lines = () => all('accounts-row')
const line = (key: string) => lines().find((l) => l.dataset.accountKey === key) ?? null
const bandKeys = (id: string) => all('accounts-row', one(`accounts-band-${id}`) ?? document.createElement('div')).map((l) => l.dataset.accountKey)
const click = async (el: Element | null) => {
  expect(el).not.toBeNull()
  await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })) })
}
const rightClick = async (el: Element | null) => {
  expect(el).not.toBeNull()
  await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 40 })) })
}
const type = async (el: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const choose = async (el: HTMLSelectElement, value: string) => {
  await act(async () => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })) })
}
const blur = async (el: HTMLElement) => { await act(async () => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) }) }

const HOUR_MS = 3_600_000
const RESEARCH = profileKey('res3arch')
const keptOn = (accountId: string): AccountRunningSession => ({ key: 'k-1', sessionId: 'k-1', providerId: 'claude', accountId, title: 'Left on the lab box', from: 'kept', machineId: 'dev-1' })
/** The merged sessions (#534) the seed's own tabs make (this window's tabs
 *  on Work, Studio and the registry's account), with `more` added. */
function merged(s: Seed, more: Record<string, AccountRunningSession[]> = {}): Map<string, AccountRunningSession[]> {
  const out = new Map<string, AccountRunningSession[]>()
  for (const [key, titles] of Object.entries(s.running)) {
    const at = key.indexOf(':')
    out.set(key, titles.map((title, i) => ({ key: `${key}#${i}`, sessionId: `${key}#${i}`, providerId: key.slice(0, at) as AccountRunningSession['providerId'], accountId: key.slice(at + 1), title, from: 'tab' as const })))
  }
  for (const [key, list] of Object.entries(more)) out.set(key, [...(out.get(key) ?? []), ...list])
  return out
}

describe('the provider context (#534 point 1; its tiles went in 2.1.3-beta.32, its chips came in 2.1.3-beta.40)', () => {
  it('a provider context saved by a beta.31 tile press: only its cards, its chip pressed and no token; a press on it clears it', async () => {
    const actions = fakeActions()
    await draw(seed({ context: { kind: 'availability', providerId: 'codex' } }), actions)
    expect(one('accounts-overview')).toBeNull()
    expect(one('accounts-provider-token')).toBeNull()
    expect(one('accounts-harness-filter-codex')?.getAttribute('aria-pressed')).toBe('true')
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('false')
    expect(lines().length).toBeGreaterThan(0)
    expect(lines().every((l) => l.dataset.accountKey!.startsWith('codex:'))).toBe(true)
    await click(one('accounts-harness-filter-codex'))
    expect(actions.setContext).toHaveBeenLastCalledWith({ kind: 'availability' })
    expect(one('accounts-harness-filter-codex')?.getAttribute('aria-pressed')).toBe('false')
    expect(lines().some((l) => l.dataset.accountKey!.startsWith('claude:'))).toBe(true)
  })

  it('while the page holds both assistants: a Claude chip and a Codex chip in their own group, after the views and outside the scrolling row', async () => {
    await draw(seed())
    const group = document.querySelector<HTMLElement>('[role="group"][aria-label="Assistant"]')
    expect(group).not.toBeNull()
    const chips = all('accounts-harness-filter-claude').concat(all('accounts-harness-filter-codex'))
    expect(chips).toHaveLength(2)
    for (const chip of chips) {
      expect(group!.contains(chip)).toBe(true)
      expect(one('accounts-contexts-row')!.contains(chip)).toBe(false)
      expect(chip.getAttribute('aria-pressed')).toBe('false')
      // The logo, then the word: the chip is its assistant's name, no sentence.
      expect(one('accounts-harness', chip)).not.toBeNull()
      expect(chip.title).toBe('')
    }
    expect(chips.map((c) => c.textContent)).toEqual(['Claude', 'Codex'])
    expect(lines().some((l) => l.dataset.accountKey!.startsWith('claude:'))).toBe(true)
    // After the views: the group follows the contexts' row in the page, and a
    // hairline of its own sets it apart, a second choice and not another view.
    expect(one('accounts-contexts-row')!.compareDocumentPosition(group!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const divider = one('accounts-harness-divider')
    expect(divider).not.toBeNull()
    expect(divider!.getAttribute('aria-hidden')).toBe('true')
    expect(divider!.style.background).toBe('var(--border-subtle)')
    expect(divider!.compareDocumentPosition(group!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(one('accounts-contexts-row')!.compareDocumentPosition(divider!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('the Claude chip lists only Claude Code\'s accounts and is saved with the context; All keeps it; Add account opens on the assistant chosen', async () => {
    const actions = fakeActions()
    await draw(seed(), actions)
    await click(one('accounts-harness-filter-claude'))
    expect(actions.setContext).toHaveBeenLastCalledWith({ kind: 'availability', providerId: 'claude' })
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('true')
    expect(lines().length).toBeGreaterThan(0)
    expect(lines().every((l) => l.dataset.accountKey!.startsWith('claude:'))).toBe(true)
    await click(one('accounts-context-all'))
    expect(actions.setContext).toHaveBeenLastCalledWith({ kind: 'all', providerId: 'claude' })
    expect(lines().every((l) => l.dataset.accountKey!.startsWith('claude:'))).toBe(true)
    await click(one('accounts-add'))
    // The button and the form it opens have an id each.
    expect(all('accounts-add')).toHaveLength(1)
    expect(all('accounts-add-form')).toHaveLength(1)
    expect(one('accounts-add-provider-claude')?.getAttribute('aria-checked')).toBe('true')
    // Pressing the other chip moves the filter, and Add account follows it.
    await click(one('accounts-harness-filter-codex'))
    expect(actions.setContext).toHaveBeenLastCalledWith({ kind: 'all', providerId: 'codex' })
    expect(lines().every((l) => l.dataset.accountKey!.startsWith('codex:'))).toBe(true)
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('false')
  })

  it('Add account opens with the pressed assistant chosen', async () => {
    await draw(seed())
    await click(one('accounts-harness-filter-codex'))
    await click(one('accounts-add'))
    expect(one('accounts-add-provider-codex')?.getAttribute('aria-checked')).toBe('true')
    expect(one('accounts-add-provider-claude')?.getAttribute('aria-checked')).toBe('false')
  })

  it('no chips while one assistant holds every account', async () => {
    await draw({ ...firstSeed(), initialOpen: null })
    expect(lines().length).toBeGreaterThan(0)
    expect(one('accounts-harness-filter-claude')).toBeNull()
    expect(one('accounts-harness-filter-codex')).toBeNull()
    expect(document.querySelector('[role="group"][aria-label="Assistant"]')).toBeNull()
  })

  it('an assistant saved as the filter that holds no account keeps its chip, pressed, so it can be let go; the list says No account matches', async () => {
    const actions = fakeActions()
    const s = seed({ context: { kind: 'availability', providerId: 'codex' } })
    // Build, the one registry account in use, archived: nothing of that assistant is left to list.
    const accounts = s.accounts!.accounts.map((a) => (a.id === rid(1) ? { ...a, lifecycle: 'archived' as const, archivedAt: NOW - DAY, isProviderDefault: false } : a))
    await draw({ ...s, accounts: { ...s.accounts!, accounts } }, actions)
    expect(lines()).toHaveLength(0)
    expect(one('accounts-harness-filter-codex')?.getAttribute('aria-pressed')).toBe('true')
    expect(one('accounts-harness-filter-claude')).not.toBeNull()
    expect(one('accounts-context-empty')?.textContent).toBe('No account matches')
    await click(one('accounts-harness-filter-codex'))
    expect(actions.setContext).toHaveBeenLastCalledWith({ kind: 'availability' })
    expect(lines().length).toBeGreaterThan(0)
    // Let go, that assistant is switched on and holds nothing: no chip for it,
    // so no chip for either, and no group. An assistant needs an account to
    // have a chip (the rule's own case: the first-seed case above has the
    // other assistant switched off, which this does not).
    expect(one('accounts-harness-filter-codex')).toBeNull()
    expect(one('accounts-harness-filter-claude')).toBeNull()
    expect(document.querySelector('[role="group"][aria-label="Assistant"]')).toBeNull()
  })

  it('letting go of the pressed chip of an assistant that holds nothing, with the keyboard, leaves the focus in the row (the chip goes with its group)', async () => {
    const s = seed({ context: { kind: 'availability', providerId: 'codex' } })
    const accounts = s.accounts!.accounts.map((a) => (a.id === rid(1) ? { ...a, lifecycle: 'archived' as const, archivedAt: NOW - DAY, isProviderDefault: false } : a))
    await draw({ ...s, accounts: { ...s.accounts!, accounts } })
    const chip = one('accounts-harness-filter-codex')!
    chip.focus()
    expect(document.activeElement).toBe(chip)
    await click(chip)
    expect(one('accounts-harness-filter-codex')).toBeNull()
    // Not the window's body: the next Tab goes on from the row.
    expect(document.activeElement).toBe(one('accounts-new-view'))
  })

  it('a press that leaves the group in place leaves the focus where it was', async () => {
    await draw(seed())
    const chip = one('accounts-harness-filter-claude')!
    chip.focus()
    await click(chip)
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('true')
    expect(document.activeElement).toBe(one('accounts-harness-filter-claude'))
  })

  it('an account added for the other assistant while a chip is pressed is listed: the chip is let go; one added for the pressed assistant keeps it', async () => {
    // As the real actions answer a Claude Code profile: the account is made (onAdded) as the add answers.
    const actions = fakeActions({ addWith: vi.fn(async (_p, _c, onAdded) => { onAdded?.(); return null }) })
    await draw(seed(), actions)
    await click(one('accounts-harness-filter-claude'))
    expect(lines().every((l) => l.dataset.accountKey!.startsWith('claude:'))).toBe(true)
    const calls = (actions.setContext as ReturnType<typeof vi.fn>).mock.calls.length
    // Add account for the pressed assistant: the filter stays.
    await click(one('accounts-add'))
    await click(one('accounts-add-sign-in'))
    expect(actions.addWith).toHaveBeenLastCalledWith('claude', expect.anything(), expect.any(Function), expect.any(Function))
    expect((actions.setContext as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls)
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('true')
    // For the other assistant: the chip is let go before the bar closes, so the new card is not hidden by it.
    await click(one('accounts-add'))
    await click(one('accounts-add-provider-codex'))
    await click(one('accounts-add-sign-in'))
    expect(actions.addWith).toHaveBeenLastCalledWith('codex', expect.anything(), expect.any(Function), expect.any(Function))
    expect(actions.setContext).toHaveBeenLastCalledWith({ kind: 'availability' })
    expect(one('accounts-bar-host')).toBeNull()
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('false')
    expect(lines().some((l) => l.dataset.accountKey!.startsWith('codex:'))).toBe(true)
  })

  it('an account that could not be added leaves the chip pressed and the bar open', async () => {
    const actions = fakeActions({ addWith: vi.fn(async () => 'Could not add') })
    await draw(seed(), actions)
    await click(one('accounts-harness-filter-claude'))
    const calls = (actions.setContext as ReturnType<typeof vi.fn>).mock.calls.length
    await click(one('accounts-add'))
    await click(one('accounts-add-provider-codex'))
    await click(one('accounts-add-sign-in'))
    expect(actions.addWith).toHaveBeenCalledWith('codex', expect.anything(), expect.any(Function), expect.any(Function))
    expect((actions.setContext as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls)
    expect(one('accounts-bar-host')).not.toBeNull()
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('true')
  })

  it('an add that answers before its account is there (a sign-in opened) keeps the chip and closes the bar; the chip goes when the account is found', async () => {
    const actions = fakeActions()
    await draw(seed(), actions)
    await click(one('accounts-harness-filter-claude'))
    const calls = (actions.setContext as ReturnType<typeof vi.fn>).mock.calls.length
    await click(one('accounts-add'))
    await click(one('accounts-add-provider-codex'))
    await click(one('accounts-add-sign-in'))
    expect(actions.addWith).toHaveBeenCalledWith('codex', expect.anything(), expect.any(Function), expect.any(Function))
    // The bar is closed (the add answered null) and nothing was added yet: the chip is as it was.
    expect(one('accounts-bar-host')).toBeNull()
    expect((actions.setContext as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls)
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('true')
    // The account is found: the step the page handed over lets the chip go.
    const added = (actions.addWith as ReturnType<typeof vi.fn>).mock.calls.at(-1)![2] as () => void
    await act(async () => { added() })
    expect(actions.setContext).toHaveBeenLastCalledWith({ kind: 'availability' })
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('false')
    // An add for the pressed assistant never lets it go.
    await click(one('accounts-harness-filter-claude'))
    const again = (actions.setContext as ReturnType<typeof vi.fn>).mock.calls.length
    await click(one('accounts-add'))
    await click(one('accounts-add-sign-in'))
    const own = (actions.addWith as ReturnType<typeof vi.fn>).mock.calls.at(-1)!
    expect(own[0]).toBe('claude')
    await act(async () => { (own[2] as () => void)() })
    expect((actions.setContext as ReturnType<typeof vi.fn>).mock.calls.length).toBe(again)
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('the contexts (#534 point 2)', () => {
  it('Availability shows the in-use and available lines; Hide in use leaves the in-use out; All shows every line', async () => {
    const actions = fakeActions()
    await draw(seed(), actions)
    expect(one('accounts-context-availability')?.getAttribute('aria-pressed')).toBe('true')
    expect(line(profileKey('t3ach'))).toBeNull()
    expect(line(profileKey('w0rk'))).not.toBeNull()
    await click(one('accounts-hide-in-use'))
    expect(actions.setContext).toHaveBeenLastCalledWith({ kind: 'availability', hideInUse: true })
    expect(line(profileKey('w0rk'))).toBeNull()
    expect(line(RESEARCH)).not.toBeNull()
    await click(one('accounts-context-all'))
    expect(line(profileKey('t3ach'))).not.toBeNull()
    expect(line(profileKey('w0rk'))).not.toBeNull()
    expect(one('accounts-hide-in-use')).toBeNull()
  })

  it('a saved view shows the lines its rules all hold for', async () => {
    const view: SavedView = { id: 'v-1', name: 'Registry only', rules: [{ kind: 'provider', providerId: 'codex' }] }
    await draw(seed({ views: [view], context: { kind: 'view', viewId: 'v-1' } }))
    expect(one('accounts-context-view-v-1')?.getAttribute('aria-pressed')).toBe('true')
    expect(lines().map((l) => l.dataset.accountKey)).toEqual([registryKey(1)])
  })
})

describe('an account whose only session has no tab here (plan 3.1, sessions per account)', () => {
  it('reads In use on the band and the pill, leaves Hide in use, and its figures do not wait for a session reading', async () => {
    // Its reading has no session reading (as a session that never reported
    // leaves it). No tab here runs on it, so its figures are the reading's
    // own all the same: never marked "~", and no note waits for a session.
    const base = seed()
    const row = base.profiles.usage[pid('res3arch')]
    const s: Seed = { ...base, profiles: { ...base.profiles, usage: { ...base.profiles.usage, [pid('res3arch')]: { ...row, sessionReading: false } } } }
    await draw({ ...s, sessions: merged(s) })
    expect(one('accounts-used', line(RESEARCH)!)?.textContent).toBe('3%')
    expect(bandKeys('free')).toContain(RESEARCH)
    expect(one('accounts-line-pill', line(RESEARCH)!)).toBeNull()
    await draw({ ...s, sessions: merged(s, { [RESEARCH]: [keptOn(pid('res3arch'))] }) })
    expect(bandKeys('in-use')).toContain(RESEARCH)
    expect(one('accounts-line-pill', line(RESEARCH)!)?.textContent).toBe('1 session')
    expect(one('accounts-used', line(RESEARCH)!)?.textContent).toBe('3%')
    expect(one('accounts-meters-pending', line(RESEARCH)!)).toBeNull()
    // The bar's Usage heading: the last reading, not live, and its tooltip
    // says when it was read, not a session's words.
    await click(line(RESEARCH))
    const read = one('accounts-usage-read')!
    expect(read.textContent).toMatch(/^Last reading /)
    expect(read.dataset.live).toBe('false')
    expect(read.title).toMatch(/^Updated /)
    expect(read.title).not.toContain(WAITING_FIRST_LINE)
    expect(read.title).not.toContain('Live from its open session')
    await click(one('accounts-hide-in-use'))
    expect(line(RESEARCH)).toBeNull()
  })

  it('a card with a tab here reads its figure as live from that session: "Live · N ago" on the Usage heading', async () => {
    const s = seed()
    await draw({ ...s, sessions: merged(s) })
    await click(line(profileKey('w0rk')))
    const read = one('accounts-usage-read')!
    expect(read.textContent).toMatch(/^Live · /)
    expect(read.dataset.live).toBe('true')
    expect(read.title).toMatch(/^Live from its open session/)
  })

  it('the bar names where it runs, with no Go to tab for a session no tab here shows', async () => {
    await draw(seed({ sessions: new Map([[RESEARCH, [keptOn(pid('res3arch'))]]]), machineNames: { 'dev-1': 'Lab box' } }))
    await click(line(RESEARCH))
    const s = one('accounts-bar-session')
    expect(s?.textContent).toContain('Left on the lab box')
    expect(one('accounts-bar-session-machine', s!)?.textContent).toBe('Lab box')
    expect(one('accounts-bar-session-go', s!)).toBeNull()
  })
})

describe('the right bar: three modes in one bar', () => {
  it('a line opens its details; Add account opens the add mode; New view the editor', async () => {
    // Three profiles and the registry's account hold slate-blue, violet, rose
    // and periwinkle, and the account being added holds the next one, pink: so
    // indigo is the first colour no one uses.
    const s = seed()
    await draw({ ...s, profiles: { ...s.profiles, list: s.profiles.list!.slice(0, 3) } })
    await click(line(RESEARCH))
    expect(all('accounts-bar-host')).toHaveLength(1)
    expect(one('accounts-bar-host')?.dataset.mode).toBe('details')
    // One bar stays mounted across the modes (its entrance plays once per
    // opening): the same element, its head following the mode.
    const bar = one('accounts-bar')
    expect(bar).not.toBeNull()
    expect(one('accounts-bar-title')?.textContent).toBe('Research')
    expect((one('accounts-bar-name') as HTMLInputElement).value).toBe('Research')
    expect(one('accounts-bar-usage')).not.toBeNull()
    expect(one('accounts-bar-throwaway-tick')).not.toBeNull()
    await click(one('accounts-add'))
    expect(all('accounts-bar-host')).toHaveLength(1)
    expect(one('accounts-bar-host')?.dataset.mode).toBe('add')
    expect(one('accounts-bar')).toBe(bar)
    expect(one('accounts-bar')?.dataset.mode).toBe('add')
    expect(one('accounts-bar-title')?.textContent).toBe('Add account')
    expect(one('accounts-bar-menu')).toBeNull()
    expect((one('accounts-add-name') as HTMLInputElement).value).toMatch(/^Claude Code \d+$/)
    // A colour no account uses is picked first.
    const pressed = Array.from(document.querySelectorAll('[data-testid^="accounts-add-colour-"][aria-pressed="true"]')) as HTMLElement[]
    expect(pressed.map((b) => b.dataset.testid)).toEqual(['accounts-add-colour-indigo'])
    expect(pressed[0].dataset.used).toBe('false')
    expect(one('accounts-add-colour-pink')?.dataset.used).toBe('true')
    expect(one('accounts-add-colour-rose')?.dataset.used).toBe('true')
    // The chip follows the colour picked.
    const chip = () => one('accounts-bar-chip')?.style.background
    const before = chip()
    await click(one('accounts-add-colour-rose'))
    expect(chip()).not.toBe(before)
    await click(one('accounts-new-view'))
    expect(one('accounts-bar-host')?.dataset.mode).toBe('view')
    expect(one('accounts-bar')).toBe(bar)
    expect(one('accounts-bar-title')?.textContent).toBe('New view')
    await type(one('accounts-view-name') as HTMLInputElement, 'Spare ones')
    expect(one('accounts-bar-title')?.textContent).toBe('Spare ones')
    await click(line(RESEARCH))
    expect(one('accounts-bar')).toBe(bar)
    expect(one('accounts-bar-title')?.textContent).toBe('Research')
    expect(one('accounts-bar-menu')).not.toBeNull()
  })

  it('the add mode signs in with its choices, and the bar closes', async () => {
    const actions = fakeActions()
    await draw(seed(), actions)
    await click(one('accounts-add'))
    await type(one('accounts-add-name') as HTMLInputElement, 'Spare')
    await click(one('accounts-add-throwaway'))
    expect(one('accounts-add-throwaway-date')).not.toBeNull()
    await click(one('accounts-add-sign-in'))
    expect(actions.addWith).toHaveBeenCalledWith('claude', expect.objectContaining({ name: 'Spare', throwaway: true }), expect.any(Function), expect.any(Function))
    expect((actions.addWith as ReturnType<typeof vi.fn>).mock.calls[0][1].nameIsDefault).toBeUndefined()
    expect(one('accounts-bar-host')).toBeNull()
  })

  it('the name the add mode filled in, left as it was, is sent as the default (main names the account and marks the name as one)', async () => {
    const actions = fakeActions()
    await draw(seed(), actions)
    await click(one('accounts-add'))
    const suggested = (one('accounts-add-name') as HTMLInputElement).value
    await click(one('accounts-add-sign-in'))
    expect(actions.addWith).toHaveBeenCalledWith('claude', expect.objectContaining({ name: suggested, nameIsDefault: true }), expect.any(Function), expect.any(Function))
  })

  it('another provider re-suggests the name only while the field still holds the last suggestion; a typed name stays', async () => {
    await draw({ ...emptySeed(), initialOpen: null })
    await click(one('accounts-add'))
    const name = () => one('accounts-add-name') as HTMLInputElement
    await click(one('accounts-add-provider-claude'))
    const first = name().value
    expect(first).toMatch(/^Claude Code/)
    await click(one('accounts-add-provider-codex'))
    expect(name().value).not.toBe(first)
    const second = name().value
    await type(name(), 'Lab spare')
    await click(one('accounts-add-provider-claude'))
    expect(name().value).toBe('Lab spare')
    expect(second).not.toBe('Lab spare')
  })
})

describe('the saved view editor (#534 point 3)', () => {
  it('counts the matches as the rules are built, shows them in the list, and saves the view', async () => {
    const actions = fakeActions()
    await draw(seed(), actions)
    await click(one('accounts-context-all'))
    const every = lines().length
    await click(one('accounts-new-view'))
    expect(one('accounts-view-count')?.textContent).toBe(`${every} accounts match`)
    await click(one('accounts-view-add-rule'))
    await choose(one('accounts-view-rule-0-kind') as HTMLSelectElement, 'provider')
    await choose(one('accounts-view-rule-0-provider') as HTMLSelectElement, 'codex')
    expect(one('accounts-view-count')?.textContent).toBe('1 account matches')
    expect(lines().map((l) => l.dataset.accountKey)).toEqual([registryKey(1)])
    await type(one('accounts-view-name') as HTMLInputElement, 'Registry')
    await click(one('accounts-view-save'))
    await act(async () => { await Promise.resolve() })
    expect(actions.saveView).toHaveBeenCalledWith(expect.objectContaining({ name: 'Registry', rules: [{ kind: 'provider', providerId: 'codex' }] }))
    expect(actions.setContext).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'view' }))
  })

  it('the rule picker offers the five kinds of the plan; a saved view with an Active rule (main still reads one) still shows it', async () => {
    await draw(seed())
    await click(one('accounts-new-view'))
    await click(one('accounts-view-add-rule'))
    const kinds = (sel: HTMLElement) => Array.from((sel as HTMLSelectElement).options).map((o) => o.value)
    expect(kinds(one('accounts-view-rule-0-kind')!)).toEqual(['inUse', 'weeklyLeft', 'provider', 'throwaway', 'expiresWithin'])
    const view: SavedView = { id: 'v-9', name: 'Active ones', rules: [{ kind: 'active', is: true }] }
    await draw(seed({ views: [view], context: { kind: 'view', viewId: 'v-9' } }))
    await click(one('accounts-context-view-v-9'))
    const sel = one('accounts-view-rule-0-kind') as HTMLSelectElement
    expect(sel.value).toBe('active')
    expect(kinds(sel)).toEqual(['inUse', 'weeklyLeft', 'provider', 'throwaway', 'expiresWithin', 'active'])
  })

  it('a view that could not be deleted: its reason in the editor, which stays open on it', async () => {
    const view: SavedView = { id: 'v-2', name: 'Throwaways', rules: [{ kind: 'throwaway', is: true }] }
    const actions = fakeActions({ deleteView: vi.fn(async () => 'Not deleted') })
    await draw(seed({ views: [view], context: { kind: 'view', viewId: 'v-2' } }), actions)
    await click(one('accounts-context-view-v-2'))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    try {
      await click(one('accounts-view-delete'))
      await act(async () => { await Promise.resolve() })
    } finally { confirm.mockRestore() }
    expect(actions.deleteView).toHaveBeenCalledWith('v-2')
    expect(one('accounts-view-error')?.textContent).toBe('Not deleted')
    expect(one('accounts-bar-host')?.dataset.mode).toBe('view')
    expect(actions.setContext).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'availability' }))
  })

  it('a view that matches no account says so in three words', async () => {
    const view: SavedView = { id: 'v-3', name: 'None', rules: [{ kind: 'weeklyLeft', op: 'atLeast', percent: 100 }, { kind: 'weeklyLeft', op: 'atMost', percent: 0 }] }
    await draw(seed({ views: [view], context: { kind: 'view', viewId: 'v-3' } }))
    expect(one('accounts-context-empty')?.textContent).toBe('No account matches')
  })

  it('a saved view, pressed again, opens in the editor with Delete view at the far end from Save view', async () => {
    const view: SavedView = { id: 'v-2', name: 'Throwaways', rules: [{ kind: 'throwaway', is: true }] }
    await draw(seed({ views: [view], context: { kind: 'view', viewId: 'v-2' } }))
    await click(one('accounts-context-view-v-2'))
    expect(one('accounts-bar-host')?.dataset.mode).toBe('view')
    const buttons = Array.from(one('accounts-view-actions')!.querySelectorAll('button')).map((b) => b.dataset.testid)
    expect(buttons[0]).toBe('accounts-view-delete')
    expect(buttons[buttons.length - 1]).toBe('accounts-view-save')
  })
})

describe('a change in the bar shows on the line at once', () => {
  it('a rename and a colour land on the line before main answers', async () => {
    const actions = fakeActions({ rename: vi.fn(() => new Promise<string | null>(() => {})), recolour: vi.fn(() => new Promise<string | null>(() => {})) })
    await draw(seed(), actions)
    await click(line(RESEARCH))
    const name = one('accounts-bar-name') as HTMLInputElement
    await type(name, 'Research lab')
    await blur(name)
    expect(actions.rename).toHaveBeenCalledWith({ providerId: 'claude', id: pid('res3arch'), source: 'profile' }, 'Research lab')
    expect(one('accounts-line-name', line(RESEARCH)!)?.textContent).toBe('Research lab')
    await click(one('accounts-bar-colour-pink'))
    expect(actions.recolour).toHaveBeenCalledWith({ providerId: 'claude', id: pid('res3arch'), source: 'profile' }, 'pink')
    expect(line(RESEARCH)?.dataset.colour).toBe('pink')
  })

  // 2.1.3-beta.32 (the approved "Accounts page" mockup v1): the default
  // name's ask went; the field still selects it whole, so typing replaces it.
  it('a default name: no ask under it; the field is ready to replace it, and a rename sends the new name', async () => {
    const s = seed()
    const list = s.profiles.list!.map((p) => (p.id === pid('res3arch') ? { ...p, name: 'Claude Code 3', nameIsDefault: true } : p))
    const actions = fakeActions({ rename: vi.fn(() => new Promise<string | null>(() => {})) })
    await draw({ ...s, profiles: { ...s.profiles, list } }, actions)
    await click(line(RESEARCH))
    expect(one('accounts-bar-name-default')).toBeNull()
    expect(document.body.textContent).not.toContain('A default name')
    const name = one('accounts-bar-name') as HTMLInputElement
    expect(name.placeholder).toBe('Name')
    await act(async () => { name.focus(); name.dispatchEvent(new FocusEvent('focusin', { bubbles: true })) })
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, name.value.length])
    expect(name.value.length).toBeGreaterThan(0)
    await type(name, 'Research lab')
    await blur(name)
    expect(actions.rename).toHaveBeenCalled()
  })

  it('a refused rename is undone, with its reason', async () => {
    const actions = fakeActions({ rename: vi.fn(async () => 'That name is taken.') })
    await draw(seed(), actions)
    await click(line(RESEARCH))
    const name = one('accounts-bar-name') as HTMLInputElement
    await type(name, 'Other')
    await blur(name)
    await act(async () => { await Promise.resolve() })
    expect(one('accounts-line-name', line(RESEARCH)!)?.textContent).toBe('Research')
    expect(one('accounts-row-message-text')?.textContent).toContain('That name is taken.')
    expect(name.value).toBe('Research')
  })

  it('a rename refused while its field keeps the focus (Enter) puts the field back with the line, and can be tried again', async () => {
    const actions = fakeActions({ rename: vi.fn(async () => 'That name is taken.') })
    await draw(seed(), actions)
    await click(line(RESEARCH))
    const name = one('accounts-bar-name') as HTMLInputElement
    const enter = async () => { await act(async () => { name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) }); await act(async () => { await Promise.resolve() }) }
    name.focus()
    await type(name, 'Other')
    await enter()
    expect(actions.rename).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(name)
    expect(one('accounts-line-name', line(RESEARCH)!)?.textContent).toBe('Research')
    expect(name.value).toBe('Research')
    await type(name, 'Other')
    await enter()
    expect(actions.rename).toHaveBeenCalledTimes(2)
  })
})

describe('the right-click menu (#534 point 9) and Make inactive (point 10)', () => {
  it('offers Open details, Rename, Make inactive and Mark as throwaway; the primary has no Make inactive', async () => {
    await draw(seed())
    await rightClick(line(RESEARCH))
    expect(all('accounts-line-menu')).toHaveLength(1)
    const keys = Array.from(one('accounts-line-menu')!.querySelectorAll('[role="menuitem"]')).map((b) => (b as HTMLElement).dataset.testid)
    expect(keys).toEqual(['accounts-line-menu-details', 'accounts-line-menu-rename', 'accounts-line-menu-make-inactive', 'accounts-line-menu-throwaway'])
    await click(one('accounts-line-menu-details'))
    expect(one('accounts-bar-host')?.dataset.mode).toBe('details')
    await rightClick(line(profileKey('w0rk')))
    expect(one('accounts-line-menu')).not.toBeNull()
    expect(one('accounts-line-menu-make-inactive')).toBeNull()
  })

  it('offers only what the details bar allows: Make inactive, Make active and Rename where the bar has them', async () => {
    // Build is its provider's default with another active account (another
    // default is chosen first); account 5 is inactive and blocked (it is
    // reconciled first) and has no identity (no name to change yet).
    const s = seed()
    const snap = s.accounts!
    const build = snap.accounts.find((a) => a.id === rid(1))!
    const other = { ...build, id: rid(6), identityId: 'ident-c0de0006', isProviderDefault: false }
    const blocked = { ...build, id: rid(5), identityId: 'ident-c0de0005', isProviderDefault: false, lifecycle: 'inactive' as const, operationalState: 'blocked' as const }
    const identities = [...snap.identities, { id: 'ident-c0de0006', friendlyName: 'Other', colourKey: 'pink' }]
    await draw({ ...s, accounts: { ...snap, identities, accounts: [...snap.accounts, other, blocked] } })
    await click(one('accounts-context-all'))
    const offered = () => Array.from(one('accounts-line-menu')!.querySelectorAll('[role="menuitem"]')).map((b) => (b as HTMLElement).dataset.testid)
    await rightClick(line(registryKey(1)))
    expect(offered()).toEqual(['accounts-line-menu-details', 'accounts-line-menu-rename', 'accounts-line-menu-throwaway'])
    await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    await rightClick(line(registryKey(6)))
    expect(offered()).toEqual(['accounts-line-menu-details', 'accounts-line-menu-rename', 'accounts-line-menu-make-inactive', 'accounts-line-menu-throwaway'])
    await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    await rightClick(line(registryKey(5)))
    expect(offered()).toEqual(['accounts-line-menu-details', 'accounts-line-menu-throwaway'])
  })

  it("an inactive account's details: its usage says it is not read, and the Active switch is the one control", async () => {
    await draw(seed())
    await click(one('accounts-context-all'))
    await click(line(profileKey('t3ach')))
    expect(one('accounts-parked')?.textContent).toBe('Not read')
    expect(one('accounts-parked')?.title).toBe('Inactive: not read.')
    expect(one('accounts-make-active')).toBeNull()
    expect(one('accounts-bar-active')?.getAttribute('aria-checked')).toBe('false')
    expect((one('accounts-bar-active') as HTMLButtonElement).disabled).toBe(false)
  })

  it('Make inactive moves the card to Not usable now, and it says Inactive', async () => {
    let s = seed()
    const actions = fakeActions({
      setActive: vi.fn(async (key: { id: string }, active: boolean) => {
        const list = s.profiles.list!.map((p) => (p.id === key.id ? { ...p, active } : p))
        s = { ...s, profiles: { ...s.profiles, list } }
        return OK
      }),
    })
    await draw(s, actions)
    await click(one('accounts-context-all'))
    expect(bandKeys('free')).toContain(RESEARCH)
    await rightClick(line(RESEARCH))
    await click(one('accounts-line-menu-make-inactive'))
    expect(actions.setActive).toHaveBeenCalledWith({ providerId: 'claude', id: pid('res3arch'), source: 'profile' }, false)
    await draw(s, actions)
    expect(bandKeys('not')).toContain(RESEARCH)
    expect(one('accounts-line-inactive', line(RESEARCH)!)?.textContent).toBe('Inactive')
  })

  // 2.1.3-beta.37, lane MENU: the menu closed on any scroll anywhere in the window. A scroll no user made now moves it
  // with the line it opened from; a user's wheel still closes it (the rule's own tests: menu-scroll.test.tsx). jsdom
  // lays nothing out: every box is the window's, the line's is its own, the menu's is jsdom's.
  it('a scroll no user made moves the menu with its line and keeps it open; a wheel elsewhere closes it (red before lane MENU: it closed)', async () => {
    const proto = HTMLElement.prototype.getBoundingClientRect
    const W = window.innerWidth
    const H = window.innerHeight
    let lineTop = 120
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.dataset.testid === 'accounts-line-menu') return proto.call(this)
      const r = this.dataset.testid === 'accounts-row' && this.dataset.accountKey === RESEARCH
        ? { top: lineTop, left: 0, width: W, height: 32 }
        : { top: 0, left: 0, width: W, height: H }
      return { ...r, bottom: r.top + r.height, right: r.left + r.width, x: r.left, y: r.top, toJSON() { return this } } as DOMRect
    }
    try {
      await draw(seed())
      await rightClick(line(RESEARCH))
      const top = parseFloat(one('accounts-line-menu')!.style.top)
      lineTop = 90
      await act(async () => { container.dispatchEvent(new Event('scroll')) })
      // The menu looks in the next animation frame, once for the scrolls and resizes of it.
      await act(async () => { await new Promise<void>((r) => requestAnimationFrame(() => r())) })
      expect(one('accounts-line-menu'), 'the menu is still open').not.toBeNull()
      expect(parseFloat(one('accounts-line-menu')!.style.top)).toBe(top - 30)
      await act(async () => { document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 })) })
      expect(one('accounts-line-menu')).toBeNull()
    } finally {
      HTMLElement.prototype.getBoundingClientRect = proto
    }
  })
})

describe('a throwaway\'s days left; no spark (lane V2, mockup v2)', () => {
  it('shows from 7 days out, red once it is a day away; nothing further out', async () => {
    const s = seed()
    const list = s.profiles.list!.map((p) => {
      const until = p.id === pid('res3arch') ? '2026-12-04' : p.id === pid('fam1ly') ? '2026-12-08' : p.id === pid('pers0nal') ? '2026-12-20' : null
      return until ? { ...p, throwaway: true, throwawayUntil: until } : p
    })
    await draw({ ...s, profiles: { ...s.profiles, list } })
    await click(one('accounts-context-all'))
    const near = one('accounts-line-throwaway', line(RESEARCH)!)
    expect(near?.textContent).toBe('1d left')
    expect(near?.dataset.red).toBe('true')
    expect(one('accounts-line-throwaway', line(profileKey('fam1ly'))!)?.dataset.red).toBe('false')
    expect(one('accounts-line-throwaway', line(profileKey('pers0nal'))!)).toBeNull()
  })

  it('a kept history draws nothing on a card: no spark, no rail, the week\'s pie alone', async () => {
    const history = {
      [`profile:${pid('res3arch')}`]: {
        source: 'profile' as const, id: pid('res3arch'), weekly: [{ at: NOW - DAY, percent: 2 }],
        days: [{ day: '2026-12-01', rise: 0 }, { day: '2026-12-02', rise: 45 }, { day: '2026-12-03', rise: 6 }],
      },
    }
    await draw(seed({ history }))
    for (const gone of ['accounts-spark', 'accounts-spark-day', 'accounts-card-spark', 'accounts-meter', 'accounts-meter-rail']) expect(all(gone, line(RESEARCH)!), gone).toHaveLength(0)
    expect(all('accounts-card-pie', line(RESEARCH)!)).toHaveLength(1)
  })

  // Review finding 4 (superseded by mockup v2): the bar draws no curve, so
  // there is no curve to leave an empty box; its Usage section is the head
  // row and the windows' pies, nothing else drawn.
  it('the bar\'s Usage draws no curve, even with a kept week to draw one from: the windows\' pies alone', async () => {
    const history = {
      [`profile:${pid('res3arch')}`]: { source: 'profile' as const, id: pid('res3arch'), weekly: [{ at: NOW - DAY, percent: 2, reset: true as const }, { at: NOW - HOUR_MS, percent: 3 }], days: [] },
    }
    await draw(seed({ history }))
    await click(line(RESEARCH))
    const usage = one('accounts-bar-usage')!
    expect(all('accounts-weekly-curve', usage)).toHaveLength(0)
    expect(all('accounts-weekly-reset', usage)).toHaveLength(0)
    const svgs = [...usage.querySelectorAll('svg')] as SVGElement[]
    expect(svgs.length).toBeGreaterThan(0)
    expect(svgs.every((g) => g.dataset.testid === 'accounts-window-pie'), svgs.map((g) => g.dataset.testid).join()).toBe(true)
  })
})

describe('what the page kept from the ledger', () => {
  const escape = async (el: HTMLElement) => { await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) }) }
  const frame = async () => { await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))) }) }

  it('Escape closes the bar and gives the focus back to the line it was open on', async () => {
    await draw(seed())
    await click(line(RESEARCH))
    const name = one('accounts-bar-name') as HTMLInputElement
    name.focus()
    await escape(name)
    expect(one('accounts-bar-host')).toBeNull()
    await frame()
    expect(document.activeElement).toBe(line(RESEARCH))
  })

  it('Escape with the focus on the line (after a click or Enter) closes the bar, and the focus stays on the line', async () => {
    await draw(seed())
    await click(line(RESEARCH))
    line(RESEARCH)!.focus()
    await escape(line(RESEARCH)!)
    expect(one('accounts-bar-host')).toBeNull()
    await frame()
    expect(document.activeElement).toBe(line(RESEARCH))
  })

  it('Escape in the line menu closes only the menu, and gives the focus back to its line', async () => {
    await draw(seed())
    await click(line(RESEARCH))
    await rightClick(line(profileKey('fam1ly')))
    const item = one('accounts-line-menu-details')!
    item.focus()
    await escape(item)
    expect(one('accounts-line-menu')).toBeNull()
    expect(one('accounts-bar-host')).not.toBeNull()
    expect(document.activeElement).toBe(line(profileKey('fam1ly')))
  })

  it('a choice in the line menu, or Tab, gives the focus back to its line', async () => {
    await draw(seed())
    await rightClick(line(RESEARCH))
    await click(one('accounts-line-menu-throwaway'))
    expect(one('accounts-line-menu')).toBeNull()
    expect(document.activeElement).toBe(line(RESEARCH))
    ;(document.activeElement as HTMLElement).blur()
    await rightClick(line(profileKey('fam1ly')))
    const item = one('accounts-line-menu-details')!
    item.focus()
    await act(async () => { item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })) })
    expect(one('accounts-line-menu')).toBeNull()
    expect(document.activeElement).toBe(line(profileKey('fam1ly')))
  })

  it('an Escape a menu in the bar takes closes only that menu', async () => {
    await draw(seed())
    await click(line(RESEARCH))
    await click(one('accounts-bar-menu'))
    const item = document.body.querySelector('[data-testid^="accounts-bar-menu-"]') as HTMLElement
    expect(item).not.toBeNull()
    await escape(item)
    expect(one('accounts-bar-host')).not.toBeNull()
  })

  it('no accounts: "No accounts yet" and Add account in the middle, which opens the add mode with every provider', async () => {
    await draw({ ...emptySeed(), initialOpen: null })
    expect(one('accounts-empty')!.textContent).toBe('No accounts yetAdd account')
    expect(lines()).toHaveLength(0)
    expect(all('accounts-add')).toHaveLength(1)
    expect(one('accounts-empty')!.contains(one('accounts-add'))).toBe(true)
    await click(one('accounts-add'))
    expect(one('accounts-bar-host')?.dataset.mode).toBe('add')
    expect(one('accounts-add-provider-claude')).not.toBeNull()
    expect(one('accounts-add-provider-codex')).not.toBeNull()
  })

  it('a failed account list: "Accounts not loaded", its reason the tooltip, and Try again; the registry\'s cards still show', async () => {
    const actions = fakeActions()
    await draw({ ...loadErrorSeed(), initialOpen: null }, actions)
    expect(one('accounts-load-error')!.textContent).toBe('Accounts not loaded' + 'Try again')
    expect(one('accounts-load-error')!.querySelector('[data-reason]')?.getAttribute('title')).toBe('EBUSY: resource busy or locked')
    await click(one('accounts-context-all'))
    expect(all('accounts-line-name').map((n) => n.textContent)).toEqual(['Build'])
    await click(one('accounts-load-error')!.querySelector('button'))
    expect(actions.reload).toHaveBeenCalledTimes(1)
  })

  // Owner, 2026-12-08, on the beta.30 page: "Whats all of this fluff text at
  // bottom of accounts ... It reads like a word document not a dashboard."
  it('no foot and no paragraph of explanation: Tokenomics, and what Settings still manages, are quiet links in the header', async () => {
    const actions = fakeActions()
    await draw(seed(), actions)
    for (const id of ['accounts-foot', 'accounts-claude-note', 'accounts-mac-note', 'accounts-readings', 'accounts-isolation', 'accounts-isolation-changes']) {
      expect(one(id), id).toBeNull()
    }
    const text = container.textContent ?? ''
    for (const words of ['Allowances only', 'the email is the account', 'memory, settings and history', 'How readings work', 'What account isolation changed', 'Manage in Settings, Accounts.']) {
      expect(text, words).not.toContain(words)
    }
    // Links, not sentences, in the header's strip, the conditional one first
    // so Tokenomics keeps its place.
    const strip = one('page-strip-controls')!
    expect([...strip.querySelectorAll('button')].map((b) => b.dataset.testid)).toEqual(['accounts-leftovers', 'accounts-tokenomics', 'accounts-add'])
    expect(one('accounts-tokenomics')!.textContent).toBe('Tokenomics')
    expect(one('accounts-tokenomics')!.title).toBe('Token use and estimated cost')
    expect(one('accounts-leftovers')!.textContent).toBe('2 archived in Settings')
    expect(one('accounts-leftovers')!.title).toBe('Manage in Settings, Accounts')
    await click(one('accounts-tokenomics'))
    expect(actions.openTokenomics).toHaveBeenCalledTimes(1)
    await click(one('accounts-leftovers'))
    expect(actions.openAccountsSettings).toHaveBeenCalledTimes(1)
  })

  it('the Settings link shows only while Settings has something; Tokenomics stays, with or without Add account', async () => {
    await draw({ ...firstSeed(), platform: 'darwin' }, fakeActions())
    expect(one('accounts-add')).toBeNull()
    expect(one('accounts-leftovers')).toBeNull()
    expect(one('page-strip-controls')!.contains(one('accounts-tokenomics'))).toBe(true)
    expect(one('accounts-mac-note')).toBeNull()
  })

  it('on macOS a second Claude Code account cannot be added (its Keychain holds one sign-in)', async () => {
    const actions = fakeActions()
    await draw({ ...firstSeed(), platform: 'darwin' }, actions)
    expect(one('accounts-add')).toBeNull()
    expect(actions.addWith).not.toHaveBeenCalled()
  })

  it('a single account\'s details open by themselves, with no group note', async () => {
    await draw({ ...firstSeed(), initialOpen: undefined } as Seed)
    expect(one('accounts-bar-host')?.dataset.mode).toBe('details')
    expect(lines()[0].dataset.selected).toBe('true')
    expect(one('accounts-band-note')).toBeNull()
  })
})

// 2.1.3-beta.40: the surfaces a user reads say what the card and the contexts
// now show (the changelog is the one CI guards; the Feature Guide and the user
// guide drift unless held).
describe('the surfaces say the named harness pill and the harness chips', () => {
  const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '../../../', file), 'utf8').replace(/\r\n/g, '\n').replace(/\s+/g, ' ')

  it('the Feature Guide: the chips after the views, then the pill, then the card\'s name with its role, whole', () => {
    const k = read('src/shared/app-knowledge.ts')
    expect(k).toContain('and Delete view, in its editor, removes it. While the page holds accounts of both assistants, two chips after the views, Claude and Codex, list only that assistant\'s accounts; press the pressed one again for both. A card leads with its harness pill: the assistant\'s logo and its name, Claude or Codex. A card has the account\'s name with its role (Primary, or a provider\'s Default), its sessions,')
  })

  it('the user guide: the assistant in the card\'s harness pill, and the chips', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain('shows every account as a card: its assistant, **Claude** or **Codex**, in its harness pill, one pie of its week')
    expect(g).toContain('while you have accounts of both assistants, two chips after the views, **Claude** and **Codex**, list only that assistant\'s (press the pressed one again for both).')
  })

  it('the 2.1.3-beta.40 entry of What\'s New says both, as one improvement', () => {
    const entry = changelog.find((e) => e.version === '2.1.3-beta.40')!
    const line = entry.changes.filter((c) => c.description.includes('harness pill now names its assistant'))
    expect(line).toHaveLength(1)
    expect(line[0].type).toBe('improvement')
    expect(line[0].description).toContain('two chips after the views, Claude and Codex, list only that assistant\'s accounts; press the pressed one again for both.')
  })
})
