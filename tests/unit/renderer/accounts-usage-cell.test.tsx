// @vitest-environment jsdom
//
// The Accounts page's Usage cell (nubbymong/aicc_planning#499), carrying the
// Account usage card's behaviour over (#507 what is used, #509 readings, #510
// states, #511 per-model windows), with the neatness pass:
//  - the bar is the column's subject: label 44, bar at least 140, "N% used"
//    in 60, reset in 128 (item 4);
//  - closed, a line shows the account-wide windows and at most one per-model
//    window at 90% or more, else at most one quiet note: two lines or three
//    (item 3); open, every window, and the notes move to the Readings row;
//  - only a used-up window's "back at" is coloured; a rate limit is quiet
//    (item 7); sizes 12 and 11, weights 400 and 500 (item 2).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { ledgerItems, type LedgerItem } from '../../../src/renderer/components/accounts/ledger'
import {
  UsageCell, usageMoreRows, shownBuckets, keptWindowAges, creditsCount, METER_COLS, MODEL_SHOWN_FROM, PARKED_SHORT_LINE, type UsageCellProps,
} from '../../../src/renderer/components/accounts/UsageCell'
import { FormRow, NO_READING_LINE, NO_SESSION_YET_LINE, PER_TOKEN_LINE, codexCreditsText, creditsText } from '../../../src/renderer/components/accounts/usage-parts'
import { formatResetTime } from '../../../src/renderer/utils/terminalFormatting'
import { HOUR, MIN, NOW, DEC, on, model, ownerSeed, troubleSeed, pid, rid, type Seed } from './fixtures/accounts-page-seeds'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

const itemOf = (s: Seed, name: string): LedgerItem => ledgerItems({ ...s, now: NOW }).find((i) => i.name === name)!
const props = (item: LedgerItem, over: Partial<UsageCellProps> = {}): UsageCellProps => ({
  item, now: NOW, sort: '5h', expanded: false, reading: false, nameOf: () => 'Work', onSignInAgain: vi.fn(), ...over,
})
function draw(p: UsageCellProps) {
  act(() => root.render(
    <div>
      <UsageCell {...p} />
      <div data-testid="more">{usageMoreRows(p).map((r) => <FormRow key={r.key} label={r.label} testId={r.testId}>{r.value}</FormRow>)}</div>
    </div>,
  ))
}
const all = (id: string) => [...container.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
const one = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const labels = () => all('accounts-window-label').map((e) => e.textContent)
// The figures are shown in the reader's own locale (usage-parts.tsx fmtMoney, the
// Account usage page's behaviour), so a test builds its expected text from the same
// Intl call: "US$37.60" here, "$37.60" on another locale, never a pasted literal.
const count = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n)
const money = (n: number, currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n)

describe('the windows a line shows', () => {
  it('closed: the account-wide windows only, while no per-model window reaches 90%', () => {
    draw(props(itemOf(ownerSeed(), 'Work')))
    expect(labels()).toEqual(['5h', 'Weekly'])
  })

  it('closed: the per-model window at 90% or more takes the third line, one at most', () => {
    draw(props(itemOf(ownerSeed(), 'Lab')))
    expect(labels()).toEqual(['5h', 'Weekly', 'Opus'])
    expect(MODEL_SHOWN_FROM).toBe(90)
    const b = [model('Opus', 95, on(DEC, 5)), model('Sonnet', 91, on(DEC, 5)), model('Haiku', 89, on(DEC, 5))]
    expect(shownBuckets(b, NOW, false).map((x) => x.label)).toEqual(['Opus'])
    expect(shownBuckets(b, NOW, true).map((x) => x.label)).toEqual(['Opus', 'Sonnet', 'Haiku'])
  })

  it('open: every window', () => {
    draw(props(itemOf(ownerSeed(), 'Work'), { expanded: true }))
    expect(labels()).toEqual(['5h', 'Weekly', 'Opus', 'Sonnet'])
  })

  it('each window: its label, a bar filled to the share used, "N% used", and when it resets', () => {
    draw(props(itemOf(ownerSeed(), 'Studio')))
    const bars = all('accounts-bar')
    expect(bars.map((b) => b.getAttribute('aria-valuenow'))).toEqual(['16', '29'])
    expect(all('accounts-used').map((e) => e.textContent)).toEqual(['16% used', '29% used'])
    const s = ownerSeed().profiles.usage[pid('stud10')]
    expect(all('accounts-reset').map((e) => e.textContent)).toEqual(s.buckets.slice(0, 2).map((b) => `resets ${formatResetTime(b.resetsAt)}`))
    expect(one('accounts-meters')!.className).toContain(METER_COLS)
    expect(METER_COLS).toBe('grid-cols-[44px_minmax(140px,1fr)_60px_minmax(0,128px)]')
  })

  it('the window the sort measures room by is the medium one; the others are regular', () => {
    draw(props(itemOf(ownerSeed(), 'Studio'), { sort: '5h' }))
    expect(all('accounts-window-label').map((e) => e.className.includes('font-medium'))).toEqual([true, false])
    draw(props(itemOf(ownerSeed(), 'Studio'), { sort: 'weekly' }))
    expect(all('accounts-window-label').map((e) => e.className.includes('font-medium'))).toEqual([false, true])
    expect(container.innerHTML).not.toMatch(/font-(bold|semibold)/)
  })

  it('a window past its reset reads 0% used and the time it reset; a used-up window says when it is back, in red', () => {
    draw(props(itemOf(ownerSeed(), 'Family')))
    expect(all('accounts-used')[0].textContent).toBe('0% used')
    expect(all('accounts-reset')[0].textContent).toMatch(/^reset /)
    expect(all('accounts-reset')[0].style.color).toBe('var(--text-muted)')
    draw(props(itemOf(ownerSeed(), 'Client A')))
    expect(all('accounts-reset')[0].textContent).toMatch(/^back at /)
    expect(all('accounts-reset')[0].style.color).toBe('var(--status-danger)')
    expect(all('accounts-reset')[1].style.color).toBe('var(--text-muted)')
  })
})

describe('the quiet notes: at most one on the closed line, the rest on the open part\'s Readings row', () => {
  it('an idle account read some time ago: its age and that the bars are an estimate, on the third line', () => {
    draw(props(itemOf(ownerSeed(), 'Family')))
    expect(one('accounts-note')!.textContent).toBe('Last reading 3 h ago · estimate')
  })

  it('a rate limit counts down quietly (it never stops a session starting)', () => {
    draw(props(itemOf(ownerSeed(), 'Hobby')))
    const l = one('accounts-rate-limited')!
    expect(l.textContent).toBe('Rate limited · next check in 9:32')
    expect(l.style.color).toBe('var(--text-muted)')
  })

  it('a line whose third line is a per-model window shows no note there; the Readings row keeps it', () => {
    const s = ownerSeed()
    const lab = s.profiles.usage[pid('l4b')]
    const limited: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('l4b')]: { ...lab, rateLimitedUntil: NOW + 5 * MIN } } } }
    draw(props(itemOf(limited, 'Lab')))
    expect(labels()).toEqual(['5h', 'Weekly', 'Opus'])
    const usage = one('accounts-usage')!
    expect(usage.querySelector('[data-testid="accounts-rate-limited"]')).toBeNull()
    expect(one('more')!.querySelector('[data-testid="accounts-rate-limited"]')).not.toBeNull()
  })

  it('in use and waiting for its session\'s first report: says so, with the last reading\'s age', () => {
    draw(props(itemOf(troubleSeed(), 'Work')))
    expect(one('accounts-note')!.textContent).toBe('Waiting for its session’s first reading · last reading 14 min ago')
  })

  it('open: the line shows no note; the Readings row says where the figure is from and the age of a window kept from an older reading', () => {
    draw(props(itemOf(ownerSeed(), 'Work'), { expanded: true }))
    expect(one('accounts-usage')!.querySelector('[data-testid="accounts-note"]')).toBeNull()
    expect(one('accounts-source')!.textContent).toBe('Live from its open session')
    expect(one('accounts-window-age')!.textContent).toBe('Sonnet as of 3 h ago')
    expect(keptWindowAges(ownerSeed().profiles.usage[pid('w0rk')].buckets, NOW)).toEqual(['Sonnet as of 3 h ago'])
  })

  it('the credits row: a profile\'s money with its own age; a registry account\'s count', () => {
    draw(props(itemOf(ownerSeed(), 'Work'), { expanded: true }))
    expect(one('accounts-credits-row')!.textContent).toBe(`Credits${money(37.6, 'USD')} left · as of 12 min ago`)
    draw(props(itemOf(ownerSeed(), 'Build'), { expanded: true }))
    expect(one('accounts-credits')!.textContent).toBe(`Credits${count(412)}`)
    expect(one('accounts-source')!.textContent).toBe('Updated just now, from its open session')
    expect(creditsCount('1,250 credits')).toBe('1,250')
    expect(creditsCount('Unlimited')).toBe('Unlimited')
  })
})

describe('in place of meters', () => {
  it('a parked account: the short line and Make active, never a meter', () => {
    const onMakeActive = vi.fn()
    draw(props(itemOf(ownerSeed(), 'Teaching'), { onMakeActive }))
    expect(one('accounts-parked')!.textContent).toBe(PARKED_SHORT_LINE)
    expect(one('accounts-meters')).toBeNull()
    act(() => one('accounts-make-active')!.click())
    expect(onMakeActive).toHaveBeenCalledTimes(1)
  })

  it('an account that must sign in again: the one button, with its problem, and how old its last reading is', () => {
    const onSignInAgain = vi.fn()
    draw(props(itemOf(ownerSeed(), 'Client C'), { onSignInAgain }))
    const a = one('accounts-signin-action')!
    expect(a.textContent).toBe('Sign in againLast reading 5 days ago')
    act(() => a.querySelector('button')!.click())
    expect(onSignInAgain).toHaveBeenCalledWith({ providerId: 'claude', id: pid('cl1entc'), source: 'profile' }, null)
  })

  it('a duplicate signs in as its own account, and the open part says what its reason does not', () => {
    const onSignInAgain = vi.fn()
    draw(props(itemOf(troubleSeed(), 'Studio'), { onSignInAgain, expanded: true }))
    act(() => one('accounts-signin-action')!.querySelector('button')!.click())
    expect(onSignInAgain).toHaveBeenCalledWith({ providerId: 'claude', id: pid('stud10'), source: 'profile' }, { kind: 'duplicate', account: 'w***@example.com', profileIds: [pid('w0rk')] })
    expect(one('accounts-signin-note')!.textContent).toContain('w***@example.com')
  })

  it('no reading yet, and a read that failed with its reason', () => {
    draw(props(itemOf(troubleSeed(), 'Lab')))
    expect(one('accounts-no-reading')!.textContent).toBe(NO_READING_LINE)
    draw(props(itemOf(troubleSeed(), 'Client D')))
    expect(one('accounts-unavailable')!.textContent).toBe('Couldn’t load usage (HTTP 503).')
  })

  it('a registry account billed per token, one with no session yet, and one signed out', () => {
    draw(props(itemOf(troubleSeed(), 'Metered')))
    expect(container.textContent).toContain(PER_TOKEN_LINE)
    draw(props(itemOf(troubleSeed(), 'Fresh')))
    expect(container.textContent).toContain(NO_SESSION_YET_LINE)
    const onSignInAgain = vi.fn()
    draw(props(itemOf(troubleSeed(), 'Build'), { onSignInAgain }))
    expect(one('accounts-signin-action')!.textContent).toBe('Sign in againLast reading 2 days ago')
    act(() => one('accounts-signin-action')!.querySelector('button')!.click())
    expect(onSignInAgain).toHaveBeenCalledWith({ providerId: 'codex', id: rid(1), source: 'registry' })
  })

  it('the first drawing, before a line\'s reading: the meters\' placeholder, never "couldn\'t load"', () => {
    const s = ownerSeed()
    const item = itemOf({ ...s, reading: true, profiles: { ...s.profiles, usage: {} } }, 'Studio')
    draw(props(item, { reading: true }))
    expect(one('accounts-meters-pending')).not.toBeNull()
    expect(one('accounts-unavailable')).toBeNull()
  })

  it('an account the background check read a while ago keeps "Updated <age>" as its source', () => {
    draw(props(itemOf(ownerSeed(), 'Research'), { expanded: true }))
    expect(one('accounts-source')!.textContent).toBe('Updated 6 min ago')
    expect(HOUR).toBeGreaterThan(0)
  })
})

// Ported from account-usage-panel.test.tsx ("the credits row", P3.14): the
// Credits row moved from under a card's bars to the open part's Credits row;
// its words are the same helpers'.
describe('the Credits row (P3.14, carried over)', () => {
  describe('Codex: codexCreditsText', () => {
    it('a balance reads in Codex credits, the count the CLI itself prints, at most two fraction digits', () => {
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 1250 })).toBe(`${count(1250)} credits`)
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0.5 })).toBe(`${count(0.5)} credits`)
      const text = codexCreditsText({ hasCredits: true, unlimited: false, balance: 1.23456 })!
      expect(text).toBe(`${count(1.23)} credits`)
      expect(text).not.toContain('456')
    })

    it('a positive balance under the smallest figure shown reads "<0.01 credits", never "0 credits"', () => {
      const small = `<${count(0.01)} credits`
      for (const balance of [0.004, 0.001, 0.0049, 1e-12]) {
        expect(codexCreditsText({ hasCredits: true, unlimited: false, balance }), String(balance)).toBe(small)
      }
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0.005 })).toBe(`${count(0.01)} credits`)
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0 })).toBe(`${count(0)} credits`)
    })

    it('unlimited reads "Unlimited"; nothing to say is no text; never money', () => {
      expect(codexCreditsText({ hasCredits: true, unlimited: true, balance: null })).toBe('Unlimited')
      expect(codexCreditsText({ hasCredits: false, unlimited: true, balance: 5 })).toBe('Unlimited')
      expect(codexCreditsText({ hasCredits: false, unlimited: false, balance: null })).toBeNull()
      expect(codexCreditsText({ hasCredits: false, unlimited: false, balance: 12 })).toBeNull()
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: null })).toBeNull()
      const text = codexCreditsText({ hasCredits: true, unlimited: false, balance: 1250 })!
      expect(text).not.toMatch(/USD|GBP|EUR/)
      for (const symbol of ['$', String.fromCharCode(0xa3), String.fromCharCode(0x20ac)]) expect(text).not.toContain(symbol)
    })
  })

  describe('Claude Code: creditsText', () => {
    it('"<money> left", "<money> used", "Out of credits · <money> used" and "Off"', () => {
      expect(creditsText({ currency: 'GBP', remaining: 12.5, used: 7.5, limit: 20, enabled: true })).toBe(`${money(12.5, 'GBP')} left`)
      expect(creditsText({ currency: 'GBP', remaining: null, used: 4, limit: null, enabled: true })).toBe(`${money(4, 'GBP')} used`)
      expect(creditsText({ currency: 'GBP', remaining: 0, used: 20, limit: 20, enabled: false, disabledReason: 'out_of_credits' })).toBe(`Out of credits ${String.fromCharCode(0xb7)} ${money(20, 'GBP')} used`)
      expect(creditsText({ currency: 'GBP', remaining: null, used: 0, limit: null, enabled: false })).toBe('Off')
    })
  })

  describe('a Codex account\'s row', () => {
    const build = (change: (s: Seed) => void) => { const s = ownerSeed(); change(s); return itemOf(s, 'Build') }
    const view = (s: Seed) => s.registry.usage[rid(1)]!

    it('a balance is the count alone beside its "Credits" label; unlimited reads "Unlimited"', () => {
      draw(props(build(() => {}), { expanded: true }))
      expect(one('accounts-credits')!.textContent).toBe(`Credits${count(412)}`)
      draw(props(build((s) => { s.registry.usage[rid(1)] = { ...view(s), credits: { hasCredits: true, unlimited: true, balance: null } } }), { expanded: true }))
      expect(one('accounts-credits')!.textContent).toBe('CreditsUnlimited')
    })

    it('no row with nothing to say, no bars to sit beside, a signed-out account or a parked one', () => {
      const cases: Array<[string, (s: Seed) => void]> = [
        ['no credits', (s) => { s.registry.usage[rid(1)] = { ...view(s), credits: { hasCredits: false, unlimited: false, balance: 40 } } }],
        ['no bars', (s) => { s.registry.usage[rid(1)] = { ...view(s), buckets: [] } }],
        ['signed out', (s) => { s.registry.usage[rid(1)] = { ...view(s), status: 'not-signed-in', source: 'last-seen' } }],
        ['parked', (s) => { s.accounts!.accounts = s.accounts!.accounts.map((a) => (a.id === rid(1) ? { ...a, lifecycle: 'inactive' as const } : a)); s.registry.usage[rid(1)] = { ...view(s), status: 'inactive' } }],
      ]
      for (const [what, change] of cases) {
        draw(props(build(change), { expanded: true }))
        expect(one('accounts-credits'), what).toBeNull()
      }
    })
  })
})
