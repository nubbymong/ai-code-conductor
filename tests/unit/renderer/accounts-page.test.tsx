// @vitest-environment jsdom
//
// The Accounts page (nubbymong/aicc_planning#499) drawn from the seven
// fixture states: the groups (#510), lines that open and close on their own
// (#517), Escape on the line that holds the focus, a single
// account open by itself, the empty page, a failed account list, the
// profiles' provider off, the first drawing; and the neatness pass as the
// page's structure states it (four columns, one gutter, the name line holds
// the name and the plan, the provider mark only when both providers show, a
// parked line dims its words but never Make active, "Anthropic Console" short
// on the line, every open-part row on the one label track).
//
// The actions are fakes here; accounts-row-actions.test.tsx binds them to the
// app's bridge.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { AccountsPage, ACCOUNTS_RENEWAL_LINE, CLAUDE_ACCOUNTS_NOTE, READINGS_NOTE_ROOM_PX, resetAccountsPageMemory, WIDE_FROM_PX } from '../../../src/renderer/components/accounts/AccountsPage'
import { COLUMNS_ROW_HEIGHT, COLUMNS_ROW_PX, METER_COLS } from '../../../src/renderer/components/accounts/layout'
import { ROW_RULE, STRIP_CONTROL_HEIGHT } from '../../../src/renderer/components/rows/layout'
import { noBreakHyphens } from '../../../src/renderer/components/settings/accounts/accounts-ui'
import type { AccountsPageActions, ActionResult } from '../../../src/renderer/components/accounts/model'
import { FORM_LABEL_TRACK } from '../../../src/renderer/components/accounts/usage-parts'
import { CLAUDE_OFF_USAGE_LINE } from '../../../src/renderer/components/accounts/usage-parts'
import { TabOnScreen } from '../../../src/renderer/stores/paneOcclusionStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import {
  NOW, emptySeed, firstSeed, loadErrorSeed, ownerSeed, profilesOffSeed, readingSeed, troubleSeed, pid, rid, profileKey, registryKey, type Seed,
} from './fixtures/accounts-page-seeds'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const OK: ActionResult = { ok: true }
function fakeActions(over: Partial<AccountsPageActions> = {}): AccountsPageActions {
  return {
    setSort: vi.fn(), setProvider: vi.fn(), addAccount: vi.fn(), signInAgain: vi.fn(),
    setActive: vi.fn(async () => OK), rename: vi.fn(async () => null), recolour: vi.fn(async () => null),
    makeReviewer: vi.fn(async () => OK), makeDefault: vi.fn(async () => OK), checkSignIn: vi.fn(async () => OK),
    signOut: vi.fn(async () => OK), remove: vi.fn(async () => OK), setAuthMethod: vi.fn(async () => OK),
    webSignIn: vi.fn(async () => OK), webSignOut: vi.fn(async () => OK), openArtifacts: vi.fn(async () => OK),
    openTokenomics: vi.fn(), openAccountsSettings: vi.fn(), reload: vi.fn(),
    reconcileSignIn: vi.fn(async () => OK), setAuthBrowser: vi.fn(async () => OK), detectBrowsers: vi.fn(async () => []),
    webCancel: vi.fn(), goToSession: vi.fn(), resolveConflict: vi.fn(async () => OK),
    ...over,
  }
}

let container: HTMLDivElement
let root: Root
let width = 0
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  resetAccountsPageMemory()
  width = 0
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return (this as HTMLElement).dataset?.testid === 'accounts-body' ? width : 0 } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  vi.useRealTimers()
})

async function draw(s: Seed, actions: AccountsPageActions = fakeActions(), opts: { wide?: boolean; shown?: boolean } = {}) {
  width = opts.wide ? WIDE_FROM_PX : 900
  const { initialOpen, reloadProfiles: _r, ...data } = s
  await act(async () => {
    root.render(<TabOnScreen shown={opts.shown ?? true}><AccountsPage data={data} actions={actions} initialOpen={initialOpen} /></TabOnScreen>)
  })
  await act(async () => { await Promise.resolve() })
  return actions
}
const all = (id: string, r: ParentNode = container) => [...r.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
const one = (id: string, r: ParentNode = container) => r.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const rowOf = (key: string) => all('accounts-row').find((r) => r.dataset.accountKey === key)!
const names = (r: ParentNode = container) => all('accounts-name', r).map((e) => e.textContent)
const click = async (el: Element | null) => { await act(async () => { (el as HTMLElement).click() }) }
async function pickMenu(row: HTMLElement, key: string) {
  await click(one('accounts-menu', row))
  await click(document.body.querySelector(`[data-testid="accounts-menu-${key}"]`))
}

describe('the groups: In use, Not in use, Not usable now (#510)', () => {
  it('each line in its group, the groups in that order, most room first in Not in use', async () => {
    await draw(ownerSeed())
    const bands = all('accounts-band-heading').map((h) => one('accounts-band-title', h)!.textContent)
    expect(bands).toEqual(['In use', 'Not in use', 'Not usable now'])
    const sections = [...container.querySelectorAll('section')]
    expect(names(sections[0])).toEqual(['Work', 'Studio', 'Build'])
    expect(names(sections[1])).toEqual(['Family', 'Research', 'Lab', 'Hobby', 'Personal'])
    expect(names(sections[2])).toEqual(['Client A', 'Client C', 'Teaching'])
  })

  it('the summary names the free account with the most room; each group heading is its title and one quiet phrase', async () => {
    await draw(ownerSeed())
    // Family's figures are an estimate: its line marks them "~", and so does
    // the summary (#517 UX review: the two never disagree).
    expect(one('accounts-summary')!.textContent).toBe('Most room now: Family, ~0% of 5h and ~18% of the week used.')
    const h = all('accounts-band-heading')[0]
    expect(one('accounts-band-count', h)!.textContent).toBe('3 · a session is open on it now')
    // Neatness 8: summary 28, column headings 24 (at least: a wrapped wait
    // makes them two lines, below), group heading 32.
    expect(one('accounts-summary')!.className).toContain('h-7')
    expect(COLUMNS_ROW_PX).toBe(24)
    expect(one('accounts-columns')!.className.split(' ')).toEqual(expect.arrayContaining(COLUMNS_ROW_HEIGHT.split(' ')))
    // 24 px with its rule (border-box): one 20 px line, 1 px above and below.
    expect(COLUMNS_ROW_HEIGHT).toBe('min-h-6 py-px')
    expect(h.className).toContain('h-8')
  })

  it('a line keeps its place while readings arrive (the first drawing has no groups), and the page says it is reading', async () => {
    await draw(readingSeed())
    expect(all('accounts-band-heading')).toHaveLength(0)
    expect(one('accounts-summary')!.textContent).toBe('Reading each account’s usage…')
    expect(all('accounts-meters-pending').length).toBeGreaterThan(5)
    expect(one('accounts-unavailable')).toBeNull()
  })
})

/** Escape, from wherever the keyboard focus is. */
const escape = async () => {
  await act(async () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
}
/** Let the page's focus move (a frame) land. */
const frame = async () => { await act(async () => { await new Promise<void>((r) => requestAnimationFrame(() => r())) }) }

describe('lines open and close on their own (#517)', () => {
  it('the seed\'s line opens first; opening another leaves it open; a toggle closes its own line only', async () => {
    await draw(ownerSeed())
    expect(all('accounts-open')).toHaveLength(1)
    expect(rowOf(profileKey('w0rk')).dataset.open).toBe('true')
    await click(one('accounts-row-toggle', rowOf(profileKey('stud10'))))
    expect(rowOf(profileKey('w0rk')).dataset.open).toBe('true')
    expect(rowOf(profileKey('stud10')).dataset.open).toBe('true')
    expect(all('accounts-open')).toHaveLength(2)
    await click(one('accounts-row-toggle', rowOf(profileKey('w0rk'))))
    expect(rowOf(profileKey('w0rk')).dataset.open).toBeUndefined()
    expect(rowOf(profileKey('stud10')).dataset.open).toBe('true')
    expect(container.textContent).not.toMatch(/open all|close all/i)
  })

  it('Escape closes the open line that holds the focus, and focuses its toggle; focus anywhere else closes nothing', async () => {
    await draw(ownerSeed())
    await click(one('accounts-row-toggle', rowOf(profileKey('stud10'))))
    // Focus outside any open line: nothing closes.
    ;(document.activeElement as HTMLElement | null)?.blur()
    await escape()
    expect(all('accounts-open')).toHaveLength(2)
    one('accounts-row-toggle', rowOf(profileKey('l4b')))!.focus()
    await escape()
    expect(all('accounts-open')).toHaveLength(2)
    // Focus in Studio's open part: Studio closes, Work stays open.
    one('accounts-open', rowOf(profileKey('stud10')))!.querySelector<HTMLElement>('button')!.focus()
    await escape()
    expect(rowOf(profileKey('stud10')).dataset.open).toBeUndefined()
    expect(rowOf(profileKey('w0rk')).dataset.open).toBe('true')
    await frame()
    expect(document.activeElement).toBe(one('accounts-row-toggle', rowOf(profileKey('stud10'))))
    // On Studio's own closed toggle now: the next Escape closes nothing.
    await escape()
    expect(rowOf(profileKey('w0rk')).dataset.open).toBe('true')
  })

  // #517 UX review: a click on the open part's plain text moved the focus to
  // the page body, and Escape then closed nothing. The open part takes the
  // focus itself (tabIndex -1, never a tab stop), so the focus stays in the
  // line.
  it('Escape after a click on the open part\'s plain text closes that line', async () => {
    await draw(ownerSeed())
    await click(one('accounts-row-toggle', rowOf(profileKey('stud10'))))
    const region = one('accounts-open', rowOf(profileKey('stud10')))!.closest<HTMLElement>('[role="region"]')!
    expect(region.getAttribute('tabindex')).toBe('-1')
    // What a click on its words does in a browser: the nearest focusable
    // ancestor takes the focus.
    region.focus()
    expect(document.activeElement).toBe(region)
    await escape()
    expect(rowOf(profileKey('stud10')).dataset.open).toBeUndefined()
    expect(rowOf(profileKey('w0rk')).dataset.open).toBe('true')
  })

  it('a refusal\'s late answer opens its own line and closes none opened meanwhile', async () => {
    let answer: (r: ActionResult) => void = () => {}
    const actions = fakeActions({ setActive: vi.fn(() => new Promise<ActionResult>((r) => { answer = r })) })
    await draw(ownerSeed(), actions)
    await click(one('accounts-row-toggle', rowOf(profileKey('stud10'))))
    await click(one('accounts-make-inactive', rowOf(profileKey('stud10'))))
    // While it is asked: Studio closed, Lab opened.
    await click(one('accounts-row-toggle', rowOf(profileKey('stud10'))))
    await click(one('accounts-row-toggle', rowOf(profileKey('l4b'))))
    await act(async () => { answer({ ok: false, message: 'In use.', sessions: [{ id: 's-1', title: 'landing-page' }] }) })
    await act(async () => { await Promise.resolve() })
    expect(rowOf(profileKey('stud10')).dataset.open).toBe('true')
    expect(rowOf(profileKey('l4b')).dataset.open).toBe('true')
    expect(rowOf(profileKey('w0rk')).dataset.open).toBe('true')
  })

  it('Escape does nothing while the page is behind another tab', async () => {
    await draw(ownerSeed(), fakeActions(), { shown: false })
    one('accounts-row-toggle', rowOf(profileKey('w0rk')))!.focus()
    await escape()
    expect(all('accounts-open')).toHaveLength(1)
  })

  it('a single account is open by itself, with no summary and no group note', async () => {
    await draw(firstSeed())
    expect(all('accounts-open')).toHaveLength(1)
    expect(one('accounts-summary')).toBeNull()
    expect(one('accounts-band-note')).toBeNull()
  })
})

describe('whole-page states', () => {
  it('no accounts: one sentence and Add account in the middle', async () => {
    const actions = await draw(emptySeed())
    expect(one('accounts-empty')!.textContent).toContain('No accounts yet')
    expect(all('accounts-row')).toHaveLength(0)
    // Both providers can add: the menu offers each by name.
    expect(all('accounts-add')).toHaveLength(1)
    expect(one('accounts-empty')!.contains(one('accounts-add'))).toBe(true)
    await click(one('accounts-add'))
    expect(document.body.querySelector('[data-testid="accounts-add-codex"]')!.textContent).toBe('Codex account')
    await click(document.body.querySelector('[data-testid="accounts-add-claude"]'))
    expect(actions.addAccount).toHaveBeenCalledWith('claude')
  })

  it('a failed account list: the reason and Try again; the registry\'s lines still show', async () => {
    const actions = await draw(loadErrorSeed())
    expect(one('accounts-load-error')!.textContent).toBe('Could not load your accounts. EBUSY: resource busy or locked' + 'Try again')
    expect(names()).toEqual(['Build'])
    await click(one('accounts-load-error')!.querySelector('button'))
    expect(actions.reload).toHaveBeenCalledTimes(1)
  })

  it('the profiles\' provider off: the one line saying so, and the registry\'s lines', async () => {
    await draw(profilesOffSeed())
    expect(one('accounts-claude-off')!.textContent).toBe(CLAUDE_OFF_USAGE_LINE)
    expect(names().sort()).toEqual(['Build', 'Fresh', 'Metered'])
  })

  it('the foot: Tokenomics, and the archived and unfinished Settings still manages', async () => {
    const actions = await draw(ownerSeed())
    await click([...one('accounts-foot')!.querySelectorAll('button')].find((b) => b.textContent === 'Tokenomics')!)
    expect(actions.openTokenomics).toHaveBeenCalledTimes(1)
    expect(one('accounts-leftovers')!.textContent).toBe('2 archived, 1 unfinished setup. Manage in Settings, Accounts.')
    await click(one('accounts-leftovers')!.querySelector('button'))
    expect(actions.openAccountsSettings).toHaveBeenCalledTimes(1)
  })
})

describe('the neatness pass, as the page is built', () => {
  it('four columns (no Setup token column yet), and two layouts: wide from WIDE_FROM_PX, folded below it', async () => {
    await draw(ownerSeed(), fakeActions(), { wide: true })
    expect(one('accounts-body')!.dataset.layout).toBe('wide')
    expect(all('accounts-columns')[0].children).toHaveLength(5)
    // The Usage heading's own word (the seed's rate limit follows it, #517).
    expect(one('accounts-column-usage-title')!.firstElementChild!.textContent).toBe('Usage')
    expect(['account', 'sign-in', 'web'].map((k) => one(`accounts-column-${k}`)!.textContent)).toEqual(['Account', 'Sign-in', 'Web session'])
    expect(container.textContent).not.toMatch(/Setup token|Lend/)
    act(() => root.unmount())
    root = createRoot(container)
    await draw(ownerSeed(), fakeActions(), { wide: false })
    expect(one('accounts-body')!.dataset.layout).toBe('narrow')
    expect(one('accounts-column-sign-in')!.textContent).toBe('Sign-ins')
    expect(one('accounts-column-web')).toBeNull()
  })

  // Planning #518 (the owner, on beta.27): the reset date and time get a
  // column of their own. Its heading sits in the header row on the meters'
  // own tracks, so it stands over every line's reset time, in both layouts.
  it("a Resets heading in the header row, on the meters' tracks, over each line's reset times", async () => {
    for (const wide of [true, false]) {
      await draw(ownerSeed(), fakeActions(), { wide })
      const usage = one('accounts-column-usage')!
      expect(usage.className).toContain(METER_COLS)
      expect(usage.className).toContain('gap-x-2.5')
      expect([...usage.children].map((c) => (c as HTMLElement).dataset.testid)).toEqual(['accounts-column-usage-title', 'accounts-column-resets'])
      // "Usage" over the label, bar and figure; "Resets" in the fourth track, the one each line's reset is in.
      expect(one('accounts-column-usage-title')!.className).toContain('col-span-3')
      expect(one('accounts-column-resets')!.textContent).toBe('Resets')
      for (const meters of all('accounts-meters')) {
        expect(meters.className).toContain(METER_COLS)
        expect(meters.className).toContain('gap-x-2.5')
        const resets = all('accounts-reset', meters)
        resets.forEach((r) => expect([...meters.children].indexOf(r) % 4).toBe(3))
      }
      expect(all('accounts-reset').length).toBeGreaterThan(0)
      act(() => root.unmount())
      root = createRoot(container)
    }
  })

  it('the Account heading, the names and the group titles share one left edge: the 34 px gutter', async () => {
    await draw(ownerSeed())
    expect(one('accounts-column-account')!.className).toContain('pl-[34px]')
    expect(all('accounts-band-heading')[0].className).toContain('pl-[34px]')
    for (const cell of all('accounts-account-cell')) expect(cell.className).toContain('pl-[34px]')
  })

  it('the name line holds the name and the plan only; the provider mark leads the email line, only when both providers show', async () => {
    await draw(ownerSeed())
    const work = rowOf(profileKey('w0rk'))
    const nameLine = one('accounts-row-toggle', work)!.parentElement!
    expect(nameLine.textContent).toBe('WorkUltra')
    expect(one('accounts-subline', work)!.querySelector('svg')).not.toBeNull()
    expect(one('accounts-email', work)!.textContent).toBe('w***@example.com')
    expect(one('accounts-roles', work)!.textContent).toBe('Primary · Reviewer')
    act(() => root.unmount())
    root = createRoot(container)
    await draw(firstSeed())
    expect(one('accounts-subline')!.querySelector('svg')).toBeNull()
  })

  it('a parked line dims its account and sign-in cells, never its Make active button', async () => {
    await draw(ownerSeed())
    const teaching = rowOf(profileKey('t3ach'))
    expect(one('accounts-account-cell', teaching)!.className).toContain('opacity-60')
    expect(one('accounts-sign-in-cell', teaching)!.parentElement!.className).toContain('opacity-60')
    const make = one('accounts-make-active', teaching)!
    for (let e: HTMLElement | null = make; e && e !== teaching; e = e.parentElement) expect(e.className).not.toContain('opacity-60')
  })

  it('"Anthropic Console (API billing)" reads "Anthropic Console" on the line; the picker keeps the full label', async () => {
    const actions = await draw(troubleSeed())
    const research = rowOf(profileKey('res3arch'))
    expect(one('accounts-auth-method', research)!.textContent).toBe('Anthropic Console')
    await click(one('accounts-auth-method-change', research))
    const select = one('accounts-auth-method-select', research) as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toContain('Anthropic Console (API billing)')
    await act(async () => { select.value = 'claudeai'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(actions.setAuthMethod).toHaveBeenCalledWith(pid('res3arch'), 'claudeai')
  })

  it('the open part is one form: every row on the one label track, a hairline above it', async () => {
    await draw(ownerSeed())
    const open = one('accounts-open')!
    expect(open.className).toContain('border-t')
    const rows = [...open.querySelectorAll('[data-form-row]')] as HTMLElement[]
    expect(rows.length).toBeGreaterThanOrEqual(7)
    for (const r of rows) expect(r.className).toContain(FORM_LABEL_TRACK)
    expect(FORM_LABEL_TRACK).toBe('grid-cols-[96px_minmax(0,1fr)]')
    expect(rows.map((r) => r.firstElementChild!.textContent)).toEqual(['Name and colour', 'Status', 'Running', 'Credits', 'Usage read', 'Claude Code', 'claude.ai', 'Other machines'])
    // A label is not a button: no tooltip repeating its own word (#517).
    for (const r of rows) expect(r.firstElementChild!.getAttribute('title')).toBeNull()
    expect(one('accounts-other-machines', open)!.textContent).toContain('Claude Code signs in on the machine the first time a tab opens there')
  })
})

describe('an open line\'s actions reach the page\'s actions with the line\'s own account', () => {
  it('Sign in again, the web session\'s buttons, and Make inactive', async () => {
    const actions = await draw(ownerSeed())
    const work = rowOf(profileKey('w0rk'))
    const key = { providerId: 'claude', id: pid('w0rk'), source: 'profile' }
    await click(one('accounts-sign-in-again', work))
    expect(actions.signInAgain).toHaveBeenCalledWith(key, undefined)
    await click(one('accounts-open-artifacts', work))
    expect(actions.openArtifacts).toHaveBeenCalledWith(key)
    await click(one('accounts-web-sign-out', work))
    expect(actions.webSignOut).toHaveBeenCalledWith(key)
    // The primary is always active: no Make inactive.
    expect(one('accounts-make-inactive', work)).toBeNull()
    await click(one('accounts-row-toggle', rowOf(profileKey('res3arch'))))
    const research = rowOf(profileKey('res3arch'))
    await click(one('accounts-web-sign-in', research))
    expect(actions.webSignIn).toHaveBeenCalledWith({ providerId: 'claude', id: pid('res3arch'), source: 'profile' })
    await click(one('accounts-make-inactive', research))
    expect(actions.setActive).toHaveBeenCalledWith({ providerId: 'claude', id: pid('res3arch'), source: 'profile' }, false)
  })

  it('a refusal opens the line and names the tabs that hold the account', async () => {
    const actions = fakeActions({ setActive: vi.fn(async () => ({ ok: false as const, message: 'In use.', sessions: [{ id: 's-1', title: 'landing-page' }] })) })
    await draw(ownerSeed(), actions)
    await click(one('accounts-row-toggle', rowOf(profileKey('stud10'))))
    const studio = rowOf(profileKey('stud10'))
    await click(one('accounts-make-inactive', studio))
    await act(async () => { await Promise.resolve() })
    // Lane 1.2: each tab with Go to, as the Settings row named them.
    expect(one('accounts-row-message', studio)!.textContent).toBe('Studio can’t be made inactive while these use it:Go to landing-page')
    expect(one('accounts-row-message', studio)!.getAttribute('role')).toBe('alert')
  })

  it('a registry account: Check sign-in shows its answer quietly; chatgpt.com\'s Sign out', async () => {
    const actions = fakeActions({ checkSignIn: vi.fn(async () => ({ ok: true as const, note: 'Still signed in.' })) })
    await draw(ownerSeed(), actions)
    await click(one('accounts-row-toggle', rowOf(registryKey(1))))
    const build = rowOf(registryKey(1))
    await click(one('accounts-check-sign-in', build))
    await act(async () => { await Promise.resolve() })
    expect(actions.checkSignIn).toHaveBeenCalledWith({ providerId: 'codex', id: rid(1), source: 'registry' })
    expect(one('accounts-row-message', build)!.textContent).toBe('Still signed in.')
    await click(one('accounts-web-sign-out', build))
    expect(actions.webSignOut).toHaveBeenCalledWith({ providerId: 'codex', id: rid(1), source: 'registry' })
  })

  it('the menu: Sign in again now and Remove (asked first) for a profile; Make reviewer; a registry account\'s Make default, Sign out and Archive', async () => {
    const actions = await draw(ownerSeed())
    const studio = rowOf(profileKey('stud10'))
    await pickMenu(studio, 'sign-in-now')
    expect(actions.signInAgain).toHaveBeenCalledWith({ providerId: 'claude', id: pid('stud10'), source: 'profile' }, undefined)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    await pickMenu(rowOf(profileKey('res3arch')), 'remove')
    expect(actions.remove).not.toHaveBeenCalled()
    await pickMenu(rowOf(profileKey('res3arch')), 'remove')
    expect(confirm).toHaveBeenCalledWith('Remove this account from AI Code Conductor? Your Claude login is not affected.')
    expect(actions.remove).toHaveBeenCalledWith({ providerId: 'claude', id: pid('res3arch'), source: 'profile' })
    await pickMenu(rowOf(profileKey('res3arch')), 'make-reviewer')
    expect(actions.makeReviewer).toHaveBeenCalledWith({ providerId: 'claude', id: pid('res3arch'), source: 'profile' })
    // The primary cannot be removed.
    await click(one('accounts-menu', rowOf(profileKey('w0rk'))))
    expect(document.body.querySelector('[data-testid="accounts-menu-remove"]')).toBeNull()
  })

  it('a registry account\'s menu', async () => {
    const s = ownerSeed()
    const second = { ...s.accounts!.accounts.find((a) => a.id === rid(1))!, id: rid(7), isProviderDefault: false, identityId: 'ident-c0de0007' }
    // An inactive one, which Archive is offered for.
    const third = { ...second, id: rid(8), lifecycle: 'inactive' as const, identityId: 'ident-c0de0008' }
    const seeded: Seed = { ...s, accounts: { ...s.accounts!, accounts: [...s.accounts!.accounts, second, third], identities: [...s.accounts!.identities, { id: 'ident-c0de0007', friendlyName: 'Spare', colourKey: 'rose' }, { id: 'ident-c0de0008', friendlyName: 'Old', colourKey: 'plum' }] } }
    const actions = await draw(seeded)
    const spare = rowOf(registryKey(7))
    const key = { providerId: 'codex', id: rid(7), source: 'registry' }
    await pickMenu(spare, 'make-default')
    expect(actions.makeDefault).toHaveBeenCalledWith(key)
    await pickMenu(spare, 'sign-out')
    expect(actions.signOut).toHaveBeenCalledWith(key)
    await pickMenu(spare, 'make-reviewer')
    expect(actions.makeReviewer).toHaveBeenCalledWith(key)
    // Archive: an inactive account, never an active one.
    await click(one('accounts-menu', spare))
    expect(document.body.querySelector('[data-testid="accounts-menu-archive"]')).toBeNull()
    await click(one('accounts-menu', spare))
    await pickMenu(rowOf(registryKey(8)), 'archive')
    expect(actions.remove).toHaveBeenCalledWith({ providerId: 'codex', id: rid(8), source: 'registry' })
  })

  it('the header: Add account by provider, the provider filter and the sort', async () => {
    const actions = await draw(ownerSeed())
    await click(one('accounts-add'))
    await click(document.body.querySelector('[data-testid="accounts-add-codex"]'))
    expect(actions.addAccount).toHaveBeenCalledWith('codex')
    await click([...one('accounts-sort')!.querySelectorAll('button')].find((b) => b.textContent === 'Weekly')!)
    expect(actions.setSort).toHaveBeenCalledWith('weekly')
    await click([...one('accounts-provider')!.querySelectorAll('button')].find((b) => b.textContent === 'Codex')!)
    expect(actions.setProvider).toHaveBeenCalledWith('codex')
  })

  it('on macOS a second Claude Code account cannot be added (its Keychain holds one sign-in)', async () => {
    const actions = await draw({ ...firstSeed(), platform: 'darwin' })
    expect(one('accounts-add')).toBeNull()
    expect(actions.addAccount).not.toHaveBeenCalled()
  })
})

// F13, F17, #517: the Account cell's two lines. The name and plan; then the
// email and the roles on one line, the email cut first so the roles stay
// whole (the provider's mark, when both providers show, in the gutter beside
// it). How many tabs run on it is
// the open line's Running row, never the closed line's.
describe("the Account cell's lines", () => {
  it('line 2 is the email, then the roles, the email giving way first; the mark in the gutter; no third line', async () => {
    await draw(ownerSeed())
    const work = rowOf(profileKey('w0rk'))
    const sub = one('accounts-subline', work)!
    expect(sub.className).toContain('-ml-[34px]')
    expect(sub.className).toContain('h-5')
    expect(sub.children).toHaveLength(2)
    const gutter = sub.children[0] as HTMLElement
    expect(gutter.dataset.testid).toBe('accounts-mark-gutter')
    expect(gutter.className).toContain('w-[34px]')
    expect(gutter.querySelector('svg')).not.toBeNull()
    const text = sub.children[1] as HTMLElement
    expect(text.dataset.testid).toBe('accounts-subtext')
    expect(text.className).toBe('flex min-w-0')
    expect(text.textContent).toBe('w***@example.com · Primary · Reviewer')
    // The email gives way first, down to 4 characters, so the roles (said
    // nowhere else on a closed line) stay whole: "w***@exam… · Primary ·
    // Reviewer" (#517 UX review). The separator is its own item, kept whole
    // with its spaces.
    expect([...text.children].map((c) => (c as HTMLElement).dataset.testid)).toEqual(['accounts-email', 'accounts-subtext-separator', 'accounts-roles'])
    const email = one('accounts-email', text)!
    const roles = one('accounts-roles', text)!
    expect(email.textContent).toBe('w***@example.com')
    expect(email.className.split(' ')).toEqual(expect.arrayContaining(['truncate', 'min-w-[4ch]', 'shrink-[1000]']))
    expect(one('accounts-subtext-separator', text)!.className).toBe('shrink-0 whitespace-pre')
    expect(one('accounts-subtext-separator', text)!.textContent).toBe(' · ')
    expect(roles.textContent).toBe('Primary · Reviewer')
    expect(roles.className).toBe('truncate min-w-0')
    // No tooltip that repeats words already on screen (titleWhenCut).
    expect(text.getAttribute('title')).toBeNull()
    expect(one('accounts-roles-line', work)).toBeNull()
    // Work has two tabs running: its Running row says so, its line does not.
    expect(one('accounts-line', work)!.textContent).not.toMatch(/\d running/)
    for (const line of all('accounts-line')) expect(line.textContent).not.toMatch(/\d running/)
  })

  // #517 UX review: the toggle is stretched over the line and takes every
  // pointer event there, so a tooltip on the text under it never showed. The
  // text that can be cut is marked data-cut; the toggle shows it whole.
  it('the line\'s cut text shows whole as the toggle\'s tooltip; text that fits, or none, takes it away', async () => {
    await draw(ownerSeed(), fakeActions(), { wide: true })
    const work = rowOf(profileKey('w0rk'))
    const toggle = one('accounts-row-toggle', work)!
    const email = one('accounts-email', work)!
    const name = one('accounts-name', work)!
    const lab = rowOf(profileKey('l4b'))
    const cutBox = (el: HTMLElement, cut: boolean) => {
      Object.defineProperty(el, 'scrollWidth', { configurable: true, value: cut ? 400 : 100 })
      Object.defineProperty(el, 'clientWidth', { configurable: true, value: 100 })
    }
    let under: Element[] = []
    const doc = document as unknown as { elementsFromPoint?: (x: number, y: number) => Element[] }
    const had = doc.elementsFromPoint
    doc.elementsFromPoint = () => under
    const move = () => act(() => { toggle.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 50, clientY: 30 })) })
    try {
      // Every piece of the line that can be cut is marked, with its whole words.
      expect(email.dataset.cut).toBe('w***@example.com · Primary · Reviewer')
      expect(one('accounts-roles', work)!.dataset.cut).toBe('w***@example.com · Primary · Reviewer')
      expect(name.dataset.cut).toBe('Work')
      for (const id of ['accounts-window-label', 'accounts-reset', 'accounts-sign-in-cell', 'accounts-web-cell']) {
        const els = all(id, one('accounts-line', work)!)
        expect(els.length, id).toBeGreaterThan(0)
        for (const el of els) expect(el.dataset.cut, id).toBe(el.textContent)
      }
      // Lab's Opus window, at 92%, is named over its last line's bar (planning
      // #518: never in a reset's place): the phrase is marked with its whole
      // words, and both lines' resets are marked like every other line's.
      const labLine = one('accounts-line', lab)!
      expect(all('accounts-window-label', labLine).map((e) => e.dataset.cut)).toEqual(['5h', 'Weekly'])
      expect(all('accounts-reset', labLine)).toHaveLength(2)
      for (const el of all('accounts-reset', labLine)) expect(el.dataset.cut).toBe(el.textContent)
      expect(one('accounts-model-hot-name', lab)!.dataset.cut).toBe('Opus 92% used')
      // The pointer over the cut email (the cover first, as the browser lists it).
      cutBox(email, true)
      under = [toggle, email, one('accounts-subtext', work)!, work]
      move()
      expect(toggle.getAttribute('title')).toBe('w***@example.com · Primary · Reviewer')
      // The email fits: no tooltip.
      cutBox(email, false)
      move()
      expect(toggle.getAttribute('title')).toBeNull()
      // A cut element of another line under the pointer is not this line's.
      const other = one('accounts-email', rowOf(profileKey('stud10')))!
      cutBox(other, true)
      under = [toggle, other]
      move()
      expect(toggle.getAttribute('title')).toBeNull()
      // The pointer leaves straight off a cut element (no later move clears
      // the title): the title goes with it, so a screen reader that focuses
      // the toggle later does not read another cell's text.
      cutBox(email, true)
      under = [toggle, email, one('accounts-subtext', work)!, work]
      move()
      expect(toggle.getAttribute('title')).toBe('w***@example.com · Primary · Reviewer')
      act(() => { toggle.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })) })
      expect(toggle.getAttribute('title')).toBeNull()
    } finally {
      if (had === undefined) delete doc.elementsFromPoint
      else doc.elementsFromPoint = had
    }
  })

  // Planning #518 (the owner, 4 Dec 2026): the Resets column counts down
  // ("in 1h 52m"), and the exact day and time it counts to is its tooltip,
  // shown by the toggle over it whether or not its words are cut.
  it("over a reset, the toggle's tooltip is the exact day and time, cut or not", async () => {
    await draw(ownerSeed(), fakeActions(), { wide: true })
    const work = rowOf(profileKey('w0rk'))
    const toggle = one('accounts-row-toggle', work)!
    const [fiveHour, week] = all('accounts-reset', work)
    expect(fiveHour.textContent).toBe('in 1h 52m')
    expect(fiveHour.title).toMatch(/^Resets Today \d{1,2}:10/)
    expect(week.textContent).toBe('in 3d 16h')
    expect(week.title).toMatch(/^Resets \S+ \S+ \d{1,2}:00/)
    let under: Element[] = []
    const doc = document as unknown as { elementsFromPoint?: (x: number, y: number) => Element[] }
    const had = doc.elementsFromPoint
    doc.elementsFromPoint = () => under
    const move = () => act(() => { toggle.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 400, clientY: 20 })) })
    try {
      // The words fit (jsdom: no width at all is no cut).
      under = [toggle, fiveHour, one('accounts-meters', work)!, work]
      move()
      expect(toggle.getAttribute('title')).toBe(fiveHour.title)
      under = [toggle, week, one('accounts-meters', work)!, work]
      move()
      expect(toggle.getAttribute('title')).toBe(week.title)
      // Cut, the tooltip is still the day and time, which says more.
      Object.defineProperty(week, 'scrollWidth', { configurable: true, value: 400 })
      Object.defineProperty(week, 'clientWidth', { configurable: true, value: 40 })
      move()
      expect(toggle.getAttribute('title')).toBe(week.title)
      // Off the reset, over a bar, no tooltip.
      under = [toggle, all('accounts-bar', work)[0], work]
      move()
      expect(toggle.getAttribute('title')).toBeNull()
    } finally {
      if (had === undefined) delete doc.elementsFromPoint
      else doc.elementsFromPoint = had
    }
  })

  it('no roles: the email alone', async () => {
    await draw(ownerSeed())
    const research = rowOf(profileKey('res3arch'))
    expect(one('accounts-subtext', research)!.textContent).toBe('r***@example.org')
    expect(one('accounts-roles', research)).toBeNull()
  })

  it('no email: the roles alone on line 2', async () => {
    const s = ownerSeed()
    const accounts = s.accounts!.accounts.map((a) => (a.id === rid(1) ? { ...a, providerLabel: undefined } : a))
    await draw({ ...s, accounts: { ...s.accounts!, accounts } })
    const build = rowOf(registryKey(1))
    expect(one('accounts-email', build)).toBeNull()
    expect(one('accounts-subtext', build)!.textContent).toBe('Default')
    expect(one('accounts-roles', one('accounts-subline', build)!)!.textContent).toBe('Default')
  })
})

// #517: the background check's rate limit is the host's, the same for every
// account waiting on it: said once, in the Usage heading, never on a closed line.
describe('the rate limit, once, in the Usage heading (#517)', () => {
  it('the wait of an idle Claude Code line, named as the background check\'s, at the right end before Resets; no closed line says it', async () => {
    await draw(ownerSeed())
    const heading = one('accounts-column-usage-title')!
    // The word stands alone at the left; the note, with its subject, at the
    // right end (#517 UX review: "Usage Rate limited" read as the usage being
    // limited), which is now the end of the label, bar and figure, before
    // the Resets heading (planning #518).
    expect(heading.className.split(' ')).toEqual(expect.arrayContaining(['flex', 'items-center', 'justify-between', 'min-w-0']))
    expect(heading.firstElementChild!.textContent).toBe('Usage')
    const note = one('accounts-rate-limited-page', heading)!
    expect(heading.lastElementChild).toBe(note)
    expect(note.textContent).toBe('Background check rate limited · retries in 9:32')
    // Planning #518: it shares the column with the Resets heading, so at the
    // column's floor its words wrap at the right end instead of being cut.
    expect(note.className.split(' ')).toContain('text-right')
    expect(note.className.split(' ')).not.toContain('truncate')
    // The header row grows with it (accounts-widths.test.ts measures that it
    // wraps at the floor): never shorter than its words, so the second line
    // stays inside the row, over its sticky background and above its rule.
    // A fixed h-6 let it run over the rule and the lines scrolling under it.
    const row = one('accounts-columns')!.className.split(' ')
    expect(row).toContain('min-h-6')
    expect(row.filter((c) => /^(max-)?h-/.test(c))).toEqual([])
    // Phrasing content inside the heading's span: a span, not a paragraph.
    expect(note.tagName).toBe('SPAN')
    // The words are a status; the time, which changes every second, is not
    // announced each time it does.
    expect(note.getAttribute('role')).toBe('status')
    const time = one('accounts-rate-limited-page-countdown', note)!
    expect(time.textContent).toBe('9:32')
    expect(time.getAttribute('aria-live')).toBe('off')
    expect(all('accounts-rate-limited')).toHaveLength(0)
    // Its own open line still says it, in the line's own words.
    await click(one('accounts-row-toggle', rowOf(profileKey('h0bby'))))
    expect(all('accounts-rate-limited', rowOf(profileKey('h0bby')))).toHaveLength(1)
    expect(one('accounts-rate-limited', rowOf(profileKey('h0bby')))!.textContent).toBe('Rate limited · next check in 9:32')
    // The open line's own note is cut as before (it has the whole read row).
    expect(one('accounts-rate-limited', rowOf(profileKey('h0bby')))!.className.split(' ')).toContain('truncate')
  })

  // Spec 2.7 says "the shown profile lines that are not in use". The build
  // also leaves out parked, off, pending and sign-in lines, as the lines
  // themselves did before #517 (their Usage cell says something else, and no
  // background check of theirs waits): a deliberate reading of the spec.
  it('only an idle line that would have said it: not a parked or a sign-in line; the earliest of several; only among the shown lines', async () => {
    const s = ownerSeed()
    const u = s.profiles.usage
    const waits = (over: Record<string, number | undefined>): Seed => ({
      ...s,
      profiles: { ...s.profiles, usage: Object.fromEntries(Object.entries(u).map(([id, r]) => [id, { ...r, rateLimitedUntil: over[id] }])) },
    })
    // Teaching (parked) and Client C (to sign in again) carry a wait, and
    // nothing else does: the word alone.
    await draw(waits({ [pid('t3ach')]: NOW + 3 * 60_000, [pid('cl1entc')]: NOW + 2 * 60_000 }))
    expect(one('accounts-column-usage-title')!.textContent).toBe('Usage')
    act(() => root.unmount())
    root = createRoot(container)
    // Two idle lines: the earlier wait.
    await draw(waits({ [pid('h0bby')]: NOW + 9 * 60_000 + 32_000, [pid('pers0nal')]: NOW + 4 * 60_000 + 10_000 }))
    expect(one('accounts-rate-limited-page')!.textContent).toBe('Background check rate limited · retries in 4:10')
    act(() => root.unmount())
    root = createRoot(container)
    // Only Codex shown: no Claude Code line waits on the page.
    await draw({ ...waits({ [pid('h0bby')]: NOW + 9 * 60_000 + 32_000 }), provider: 'codex' as unknown })
    expect(all('accounts-row').map((r) => r.dataset.accountKey)).toEqual([registryKey(1)])
    expect(one('accounts-column-usage-title')!.textContent).toBe('Usage')
    expect(one('accounts-rate-limited-page')).toBeNull()
  })

  it('a line in use does not pause the page; nothing waiting: the word alone', async () => {
    const s = ownerSeed()
    const inUse = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('h0bby')]: { ...s.profiles.usage[pid('h0bby')], inSession: true } } } }
    await draw(inUse)
    expect(one('accounts-column-usage-title')!.textContent).toBe('Usage')
    expect(one('accounts-rate-limited-page')).toBeNull()
  })
})

// F18: the folded cell's two values start at one x.
it('narrow: each folded status phrase has its quiet label on a fixed 44 px track', async () => {
  await draw(ownerSeed(), fakeActions(), { wide: false })
  const labels = all('accounts-cell-label', rowOf(profileKey('w0rk')))
  expect(labels.length).toBeGreaterThan(0)
  for (const l of labels) expect(l.className).toBe('inline-block w-11 text-[11px]')
})

// F4: what Settings, Accounts' Claude card said, at the foot while Claude Code is on.
describe('the foot', () => {
  it('says what the email, the name and the accounts share, while Claude Code is on', async () => {
    await draw(ownerSeed())
    expect(one('accounts-claude-note')!.textContent).toBe(CLAUDE_ACCOUNTS_NOTE)
    // F1: the note is true of Claude Code accounts only, and says so (Codex history is not shared).
    expect(one('accounts-claude-note')!.textContent).toContain('Claude Code')
    expect(one('accounts-foot')!.contains(one('accounts-claude-note'))).toBe(true)
    act(() => root.unmount())
    root = createRoot(container)
    await draw(profilesOffSeed())
    expect(one('accounts-claude-note')).toBeNull()
  })

  // F16: the note opens where its first lines can be seen.
  it('in order: Tokenomics, the accounts note, the leftovers, How readings work on its own line, then what account isolation changed (#517)', async () => {
    const report = { profileId: 'x', sessionId: 's1', at: 2, preflight: { ok: true, findings: [{ id: 'ambient-authority-stripped', severity: 'info', title: 'Ambient variables removed', detail: 'Three variables were removed.' }] } }
    ;(window as any).electronAPI = { accountProfiles: { managedLaunchReports: vi.fn(async () => [report]) } }
    try {
      await draw(ownerSeed())
      await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
      const foot = one('accounts-foot')!
      expect(foot.className).toContain('pt-6')
      const parts = [...foot.children] as HTMLElement[]
      expect(parts.map((p) => p.dataset.testid ?? p.textContent)).toEqual([
        'Allowances only. Token use and estimated cost are in Tokenomics.',
        'accounts-claude-note',
        'accounts-leftovers',
        'How readings work',
        'accounts-isolation-changes',
      ])
      // How readings work is a line of its own, not the end of the first sentence.
      expect(parts[3].querySelector('[data-testid="accounts-readings"]')).not.toBeNull()
      expect(parts[0].querySelector('[data-testid="accounts-readings"]')).toBeNull()
      // The change is said once, for every Claude Code account; no line says it.
      expect(one('isolation-info-toggle', foot)!.textContent).toBe('What account isolation changed')
      expect(all('isolation-info-toggle')).toHaveLength(1)
      for (const cell of all('accounts-isolation')) expect(cell.textContent).toBe('')
      await click(one('isolation-info-toggle', foot))
      expect(one('isolation-finding-accounts', foot)!.textContent).toBe('All Claude Code accounts')
    } finally {
      delete (window as any).electronAPI
    }
  })

  it('How readings work opens upward with room above its link, downward without', async () => {
    // The note says what "~" means, the one place on the page that does, and
    // is one 20 px line taller for it (#517 UX review).
    expect(ACCOUNTS_RENEWAL_LINE).toContain('a window reads 0% used once its reset time passes. A figure marked ~ is an estimate from an older reading. A slow background check')
    expect(READINGS_NOTE_ROOM_PX).toBe(240)
    await draw(ownerSeed())
    const link = one('accounts-readings')!
    const at = (top: number) => { link.getBoundingClientRect = () => ({ top, bottom: top + 20, left: 0, right: 100, width: 100, height: 20, x: 0, y: top, toJSON: () => ({}) }) as DOMRect }
    at(600)
    await click(link)
    let note = one('accounts-readings-note')!
    expect(note.dataset.placement).toBe('above')
    expect(note.className).toContain('bottom-full')
    expect(note.textContent).toBe(noBreakHyphens(ACCOUNTS_RENEWAL_LINE))
    await click(link)
    expect(one('accounts-readings-note')).toBeNull()
    at(READINGS_NOTE_ROOM_PX - 1)
    await click(link)
    note = one('accounts-readings-note')!
    expect(note.dataset.placement).toBe('below')
    expect(note.className).toContain('top-full')
  })
})

// F9 (R10): a menu's Escape is the menu's. #517: the menu hands the focus
// back to its trigger, on the line, so the next Escape closes that line.
it("Escape in an open line's menu closes the menu only; the next Escape closes the line", async () => {
  await draw(ownerSeed())
  await click(one('accounts-menu', rowOf(profileKey('w0rk'))))
  const menu = document.body.querySelector<HTMLElement>('[role="menu"]')!
  expect(menu).not.toBeNull()
  const item = menu.querySelector<HTMLElement>('button')!
  await act(async () => { item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  expect(document.body.querySelector('[role="menu"]')).toBeNull()
  expect(rowOf(profileKey('w0rk')).dataset.open).toBe('true')
  expect(rowOf(profileKey('w0rk')).contains(document.activeElement)).toBe(true)
  await escape()
  expect(rowOf(profileKey('w0rk')).dataset.open).toBeUndefined()
})

// Round 2, F3: the page's own guard. How readings work takes its Escape at the
// document and marks it handled without stopping it, so only the page's
// defaultPrevented check keeps that one Escape from closing the open line the
// focus is in too.
it("Escape in How readings work's note closes the note only; the next Escape closes the line", async () => {
  await draw(ownerSeed())
  one('accounts-row-toggle', rowOf(profileKey('w0rk')))!.focus()
  await click(one('accounts-readings')!)
  expect(one('accounts-readings-note')).not.toBeNull()
  await escape()
  expect(one('accounts-readings-note')).toBeNull()
  expect(rowOf(profileKey('w0rk')).dataset.open).toBe('true')
  await escape()
  expect(rowOf(profileKey('w0rk')).dataset.open).toBeUndefined()
})

// F21, F24 to F28: the neatness findings, as the page is built.
describe('the neatness findings, as built', () => {
  it('the whole-page lines start at the 34 px edge', async () => {
    await draw(profilesOffSeed())
    expect(one('accounts-claude-off')!.className).toContain('pl-[34px]')
    act(() => root.unmount())
    root = createRoot(container)
    await draw(loadErrorSeed())
    expect(one('accounts-load-error')!.className).toContain('pl-[34px]')
  })

  it("the summary's dot sits under the chips; each group's rule is as wide as its lines", async () => {
    await draw(ownerSeed())
    const dot = one('accounts-summary-dot')!
    expect(dot.className).toContain('-ml-[14px]')
    expect(dot.className).toContain('mr-2')
    for (const rows of all('accounts-band-rows')) {
      expect(rows.className).toContain('-mx-3 px-3')
      expect(rows.className).toContain('border-t')
    }
  })

  // #517: one strong rule parts one account from the next, and each group
  // from the one above; the open part's own hairline stays the quiet one.
  it('the rule between lines and above each group is ROW_RULE (--border-strong); the open part keeps its hairline', async () => {
    expect(ROW_RULE).toBe('var(--border-strong)')
    await draw(ownerSeed())
    for (const rows of all('accounts-band-rows')) expect(rows.style.borderColor).toBe(ROW_RULE)
    for (const row of all('accounts-row')) expect(row.style.borderColor).toBe(ROW_RULE)
    expect(one('accounts-open')!.style.borderColor).not.toBe(ROW_RULE)
    act(() => root.unmount())
    root = createRoot(container)
    await draw({ ...readingSeed(), profiles: { ...readingSeed().profiles, list: null } })
    expect(all('accounts-pending-row').length).toBeGreaterThan(0)
    for (const p of all('accounts-pending-row')) expect(p.style.borderColor).toBe(ROW_RULE)
    // Lines with no group yet: a rule above them as wide as they are.
    const unplaced = one('accounts-unplaced')!
    expect(unplaced.className).toContain('mt-2 border-t')
    expect(unplaced.className).toContain('-mx-3 px-3')
    expect(unplaced.style.borderColor).toBe(ROW_RULE)
  })

  it('a closed line tints on hover as one box with its row; an open one does not', async () => {
    await draw(ownerSeed())
    const closed = rowOf(profileKey('stud10'))
    expect(closed.className).toContain('hover:bg-')
    expect(one('accounts-line', closed)!.className).not.toContain('hover:bg-')
    expect(rowOf(profileKey('w0rk')).className).not.toContain('hover:bg-')
  })

  it("the header's Add account reads at 12 px", async () => {
    await draw(ownerSeed())
    const label = [...one('accounts-add')!.querySelectorAll('span')].find((e) => e.textContent === 'Add account')!
    expect(label.className).toBe('text-[12px]')
  })

  it("a line's pending meters sit on the meters' own grid", async () => {
    await draw(readingSeed())
    const rows = all('accounts-meters-pending-row')
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) {
      expect(r.className).toContain(METER_COLS)
      expect(r.className).toContain('h-5')
      expect(r.children).toHaveLength(4)
    }
  })
})

// Planning #518, the design note's section 5: the page's strip is the
// Machines page's 43 px however many accounts it lists. Its choices show
// only for two accounts or more, so its controls stand in a box as tall as a
// Segmented (machines-page-518.test.tsx holds the sum).
describe('the header strip: one height with any number of accounts', () => {
  it('several, one, none: the controls stand in the 30 px box', async () => {
    for (const [seed, sort] of [[ownerSeed, true], [firstSeed, false], [emptySeed, false]] as const) {
      await draw(seed())
      const box = one('page-strip-controls')!
      expect(box.className.split(/\s+/), seed.name).toContain(STRIP_CONTROL_HEIGHT)
      expect(one('accounts-sort') !== null, seed.name).toBe(sort)
      if (sort) expect(box.contains(one('accounts-sort')), seed.name).toBe(true)
    }
  })
})

// Planning #518 (the owner, 4 Dec 2026): the Resets column counts down from
// now, so it moves on while the page is open, on the page's one clock (at
// least once a minute, no timer of its own per line), and on no clock at all
// while the page is kept open behind another tab, or closed.
describe('the Resets countdown is live while the page can be seen', () => {
  /** The owner seed with no rate limit counting down (its 1 s clock), and
   *  no line open (an open part eases in on an animation frame). */
  const calm = (): Seed => {
    const s = ownerSeed()
    const { rateLimitedUntil: _r, ...hobby } = s.profiles.usage[pid('h0bby')]
    return { ...s, initialOpen: null, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('h0bby')]: hobby } } }
  }
  const workFiveHour = () => all('accounts-reset', rowOf(profileKey('w0rk')))[0].textContent
  const clock = () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(NOW)
  }

  it('on screen: the values move on within a minute, on one page-level clock for every line', async () => {
    clock()
    await draw(calm())
    // 4:10 pm from 2:18 pm.
    expect(workFiveHour()).toBe('in 1h 52m')
    // Eleven lines, and two timers: the page's tick and its drawing at the
    // next reset (useRenderAtNextReset), never a timer per line.
    expect(all('accounts-row')).toHaveLength(11)
    expect(vi.getTimerCount()).toBe(2)
    await act(async () => { vi.advanceTimersByTime(60_000) })
    expect(workFiveHour()).toBe('in 1h 51m')
  })

  it('kept open behind another tab: no timer, and the values are the clock\'s again once it is shown', async () => {
    clock()
    await draw(calm(), fakeActions(), { shown: false })
    expect(workFiveHour()).toBe('in 1h 52m')
    expect(vi.getTimerCount()).toBe(0)
    await act(async () => { vi.advanceTimersByTime(120_000) })
    expect(workFiveHour()).toBe('in 1h 52m')
    await draw(calm(), fakeActions(), { shown: true })
    expect(workFiveHour()).toBe('in 1h 50m')
    expect(vi.getTimerCount()).toBeGreaterThan(0)
  })

  it('closed: no timer left behind', async () => {
    clock()
    await draw(calm())
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    act(() => root.unmount())
    expect(vi.getTimerCount()).toBe(0)
    root = createRoot(container)
  })
})
