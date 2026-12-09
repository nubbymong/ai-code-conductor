// The parts of the Machines page's cards that read the app's stores
// (2.1.3-beta.32, lane L6; the approved mockup "Accounts and Machines" v3):
// the card's shell and its facts line, and the accounts the page names a
// session's account by. The rest of the page's parts are in machines/.
//
// Planning #518 (section 10 item 1) and #540: a session's account, and This
// computer's accounts, are named and coloured as the Accounts page names and
// colours them, from the same lookup that page draws its lines with
// (accounts/ledger.ts ledgerItems), so a row and the account's line never
// disagree.
import React, { useMemo } from 'react'
import type { ProviderId } from '../../shared/providers'
import { resolveIdentityColor } from '../../shared/identity-colors'
import { useClaudeOff } from '../lib/claudeOff'
import { usesCodex } from '../onboarding/provider-choice'
import { useSettingsStore } from '../stores/settingsStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useResolvedTheme } from '../hooks/useThemeController'
import { ledgerItems } from './accounts/ledger'
import type { AccountsPageData } from './accounts/model'

/** A machine's card: the panel's surface, a hairline, radius 10, 16 px
 *  padding, its own stacking context for the mark behind its text. */
export const MACHINE_CARD_CLASS = 'relative isolate block min-w-0 p-4 rounded-[10px]'

/** A machine's light (the mockup's v7 --lamp): a machine has no colour of
 *  its own, so its light is the neutral one. */
export const MACHINE_LAMP = 'var(--text-secondary)'
const lampOf = (light: string) => (pct: number, over = 'transparent') => `color-mix(in srgb, ${light} ${pct}%, ${over})`

/** Needs you (the mockup's v7 rule): a low amber gradient from the card's
 *  right edge, never a lit outline; still, so calm under reduced motion. */
const NEEDS_YOU_GLOW = 'radial-gradient(ellipse min(50%, 300px) 150% at 100% 50%, color-mix(in srgb, var(--status-warning) 16%, transparent) 0%, color-mix(in srgb, var(--status-warning) 6%, transparent) 46%, transparent 100%) padding-box'

/** The card's fill and border (the mockup's v7 card light). The card the bar
 *  is open on is lit: its light's line down the left edge, a soft spill of
 *  it over the raised surface, and its rim fading along the border. Every
 *  other card is off: the panel's surface and its hairline. A card that
 *  needs you (Needs Check) adds the amber gradient from its right edge.
 *
 *  The one card light every page shares: a machine has no colour of its own and
 *  keeps the neutral light; an account's card (accounts/AccountCard.tsx) passes
 *  the account's own colour as `light`, and `edge`, so that off it keeps the
 *  faint line of it down its left edge (the Accounts page v1: "An account has
 *  its colour: off, its card keeps a faint line of it").
 *
 *  Only the `background` shorthand, never a `backgroundRepeat` beside it: every
 *  layer is a gradient the size of its own padding or border box, so repeat
 *  changes nothing on screen, and a longhand set next to the shorthand makes
 *  React log "Updating a style property during rerender (background) when a
 *  conflicting property is set (backgroundRepeat)" at each change between lit
 *  and off. */
export function machineCardStyle(current = false, attention = false, light: string = MACHINE_LAMP, edge = false): React.CSSProperties {
  const glow = attention ? [NEEDS_YOU_GLOW] : []
  const lamp = lampOf(light)
  if (current) {
    return {
      border: '1px solid transparent',
      background: [
        ...glow,
        `linear-gradient(90deg, ${light} 0, ${light} 2.5px, transparent 3.5px) padding-box`,
        `radial-gradient(ellipse 220px 135% at 0% 50%, ${lamp(23)} 0%, ${lamp(10)} 46%, transparent 100%) padding-box`,
        `linear-gradient(90deg, ${lamp(18)} 0, ${lamp(6)} 141px, transparent 312px) padding-box`,
        'linear-gradient(var(--surface-raised), var(--surface-raised)) padding-box',
        `linear-gradient(90deg, ${lamp(95, 'var(--border-strong)')} 0, ${lamp(42, 'var(--border-strong)')} 78px, ${lamp(10, 'var(--border-strong)')} 174px, var(--border-strong) 260px) border-box`,
      ].join(', '),
      boxShadow: 'var(--highlight-inset), 0 8px 16px -8px rgba(0,0,0,.7)',
    }
  }
  // Off, the card answers the pointer (CARD_HOVER_CLASS, styles.css
  // .card-lift): its surface lifts toward the raised one, its outline firms,
  // and its colour's line goes from 30% to 60%. Each is a variable here that
  // the class eases, with the card's own resting value as the fallback.
  const edgeAt = `color-mix(in srgb, ${light} var(--mc-edge, 30%), transparent)`
  return {
    border: '1px solid var(--mc-line, var(--border-subtle))',
    background: [
      ...glow,
      ...(edge ? [`linear-gradient(90deg, ${edgeAt} 0, ${edgeAt} 2.5px, transparent 3.5px) padding-box`] : []),
      'linear-gradient(var(--mc-surface, var(--surface-panel)), var(--mc-surface, var(--surface-panel))) padding-box',
    ].join(', '),
    boxShadow: 'var(--highlight-inset)',
  }
}

/** The class every card drawn with machineCardStyle wears so it answers the
 *  pointer (2.1.3-beta.33 lane V2; the approved mockups' `.mcard:hover`,
 *  `.acard:hover`): styles.css .card-lift. It carries the card's
 *  transitions too, on the app's state curve (--m, none under reduced
 *  motion), so a card sets no transition of its own. */
export const CARD_HOVER_CLASS = 'card-lift'

/** While one card is open the others step back (the mockup's v7 rule): their
 *  words and parts, not their mark, at .72, full again under the pointer or
 *  the focus. A card that needs you, or does not answer, never steps back. */
export function stepBackClass(stepBack: boolean): string {
  return stepBack ? 'opacity-[.72] group-hover/card:opacity-100 group-focus-within/card:opacity-100' : ''
}

/** The card's text edge: 56 px in, past the mark. */
export const CARD_TEXT_EDGE = 'pl-14'

/** A card's facts line: 12 px quiet text, each fact after a middle dot,
 *  wrapping with no dot at a line's start (styles.css .machine-facts). */
export function Facts({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <div className="machine-facts mt-1 text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid={testId}>
      <div>{children}</div>
    </div>
  )
}

/** One fact on that line; `strong`: the system's name, in the line's
 *  stronger colour. */
export function Fact({ strong = false, testId, children }: { strong?: boolean; testId?: string; children: React.ReactNode }) {
  return <span className="machine-fact" style={strong ? { color: 'var(--text-secondary)' } : undefined} data-copy="data" data-testid={testId}>{children}</span>
}

/** An account by the Accounts page's name and colour. */
export interface RowAccount { name: string; colour: string }

/** One account the app holds, as the Accounts page lists it. */
export interface LedgerAccount { provider: ProviderId; id: string; name: string; colour: string }

/** Every account the Accounts page lists, in its order, named and coloured
 *  as it does: from the stores the app keeps without the page's own reads.
 *  The registry's accounts (Codex's) are in it only while the saved Codex
 *  switch is on (usesCodex, as the Accounts page reads it). */
export function useLedgerAccounts(): LedgerAccount[] {
  const claudeOff = useClaudeOff()
  const codexOn = useSettingsStore((s) => usesCodex(s.settings))
  const colourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const theme = useResolvedTheme()
  return useMemo(() => {
    const data: AccountsPageData = {
      now: Date.now(),
      platform: (window.electronPlatform as AccountsPageData['platform']) ?? 'win32',
      profiles: { on: !claudeOff, list: claudeOff ? [] : profiles, auth: {}, usage: {}, lastOkAt: {}, web: {}, cliAuthMethod: {}, colourOverrides },
      registry: { on: codexOn, usage: {}, web: {} },
      accounts: snapshot,
      running: {},
      sort: undefined,
      provider: undefined,
    }
    return ledgerItems(data).map((i) => ({ provider: i.providerId, id: i.account.id, name: i.name, colour: resolveIdentityColor(i.colourKey, theme) }))
  }, [claudeOff, codexOn, colourOverrides, profiles, snapshot, theme])
}

/**
 * The account a session runs on, by its provider and id, as the Accounts
 * page names and colours it. Undefined for an id the app does not hold.
 */
export function useRowAccounts(): (provider: ProviderId, id: string | undefined) => RowAccount | undefined {
  const accounts = useLedgerAccounts()
  return useMemo(() => {
    const byKey = new Map(accounts.map((a) => [`${a.provider}:${a.id}`, { name: a.name, colour: a.colour }] as const))
    return (provider, id) => (id ? byKey.get(`${provider}:${id}`) : undefined)
  }, [accounts])
}
