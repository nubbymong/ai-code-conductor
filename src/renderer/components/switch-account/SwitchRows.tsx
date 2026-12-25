// The parts of a Switch Account row the menu and the dialog share
// (2.1.3-beta.33, the approved mockup v3): the
// account's dot, its name (cut with an ellipsis) and role, its share as a
// pill in its band, and the hours to its reset as one number.
import React from 'react'
import { resolveIdentityColor } from '../../../shared/identity-colors'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { HOURS_UNIT, IN_USE, NO_FIGURE, NOT_IN_USE, sharePill } from '../accounts/words'
import type { SwitchBand, SwitchGroupId, SwitchRow } from './model'

/** Each band's colour (the app's palette, as the usage dots draw it). */
const BAND_COLOUR: Readonly<Record<SwitchBand, string>> = {
  green: 'var(--color-green)',
  amber: 'var(--color-yellow)',
  red: 'var(--color-red)',
  none: 'var(--text-muted)',
}

export const GROUP_WORDS: Readonly<Record<SwitchGroupId, string>> = { free: NOT_IN_USE, used: IN_USE }

/** The dot of an account the page has no colour for (neutral, never an
 *  identity colour made up for it). */
export const NO_COLOUR = 'var(--text-muted)'

/** The account's colour, as its card draws it. */
export function useRowColour(): (row: Pick<SwitchRow, 'colourKey'>) => string {
  const theme = useResolvedTheme()
  return (row) => (row.colourKey ? resolveIdentityColor(row.colourKey, theme) : NO_COLOUR)
}

/** The colour of the tick on an account of colour `colour`: its own, mixed
 *  toward white. RowTick draws it, and the Start session dialog's Account
 *  menu and a session row's Switch account layer give it to the one menu
 *  part's tick. */
export const rowTickColour = (colour: string): string => `color-mix(in srgb, ${colour} 78%, white)`

/** The tick on the account the tab runs on (hidden on every other row, so
 *  the names line up). */
export function RowTick({ on, colour, to = false, big = false }: { on: boolean; colour: string; to?: boolean; big?: boolean }) {
  const size = big ? 14 : 12
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden
      className="shrink-0 transition-opacity duration-150 motion-reduce:transition-none"
      style={{ opacity: on || to ? 1 : 0, color: rowTickColour(colour) }} data-tick={on ? 'on' : to ? 'to' : 'off'}>
      {/* An arrow: the account the tab is going to. */}
      <path d={to ? 'M2 6h8M7 3l3 3-3 3' : 'M2.5 6.2l2.3 2.3 4.7-5'} />
    </svg>
  )
}

export function RowDot({ colour, big = false, testId }: { colour: string; big?: boolean; testId?: string }) {
  const size = big ? 8 : 7
  return <span aria-hidden className="shrink-0 rounded-full" style={{ width: size, height: size, background: colour }} data-testid={testId} />
}

/** The name, cut with an ellipsis, and its role beside it. Every row's name
 *  is equally bright, as the approved v3 draws them: the tick alone marks the
 *  account the tab runs on (2.1.3-beta.33's VM review, finding 10). */
export function RowName({ row }: { row: Pick<SwitchRow, 'name' | 'role'> }) {
  return (
    <span className="min-w-0 flex-1 flex items-baseline gap-1.5 overflow-hidden whitespace-nowrap" title={row.name}>
      <span className="min-w-0 truncate text-xs font-semibold leading-[18px]" style={{ color: 'var(--text-primary)' }} data-testid="switch-row-name">{row.name}</span>
      {row.role && <span className="shrink-0 text-[10.5px] leading-4" style={{ color: 'var(--text-muted)' }} data-testid="switch-row-role">{row.role}</span>}
    </span>
  )
}

/** The share as a pill in its band: "20%", "~20%", or a dash with none. */
export function SharePill({ row, testId, big = false }: { row: Pick<SwitchRow, 'used' | 'approx' | 'band' | 'usedTitle'>; testId?: string; big?: boolean }) {
  const c = BAND_COLOUR[row.band]
  return (
    <span
      className={`shrink-0 inline-flex items-center justify-center rounded-full font-semibold tabular-nums ${big ? 'text-[11px]' : 'text-[10px]'}`}
      style={{ width: big ? 52 : 48, height: big ? 20 : 18, color: row.band === 'none' ? c : `color-mix(in srgb, ${c} 72%, #fff)`, background: `color-mix(in srgb, ${c} 16%, transparent)` }}
      title={row.usedTitle}
      data-band={row.band}
      data-testid={testId}
    >
      {row.used === null ? NO_FIGURE : sharePill(row.used, row.approx)}
    </span>
  )
}

/** The hours to the reset, one number, rounded up ("100h"), a dash with none. */
export function ResetHours({ row, testId }: { row: Pick<SwitchRow, 'hours' | 'hoursTitle'>; testId?: string }) {
  return (
    <span className="shrink-0 text-right tabular-nums whitespace-nowrap leading-4" style={{ width: 40 }} title={row.hoursTitle || undefined} data-testid={testId}>
      {row.hours === null
        ? <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{NO_FIGURE}</span>
        : <><span className="text-[15px] font-medium" style={{ color: 'var(--text-primary)' }}>{row.hours}</span><span className="ml-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>{HOURS_UNIT}</span></>}
    </span>
  )
}

/** A group's name over its rows (10 px, as the app's group headers), in the
 *  text colour as the approved v3 draws it (.sw-gh), not the muted one. */
export function GroupHead({ id, testId, inset }: { id: SwitchGroupId; testId?: string; inset: string }) {
  return (
    <div className={`text-[10px] leading-4 tracking-[0.06em] whitespace-nowrap py-1 ${inset}`} style={{ color: 'var(--color-text)' }} data-testid={testId} id={testId}>
      {GROUP_WORDS[id]}
    </div>
  )
}
