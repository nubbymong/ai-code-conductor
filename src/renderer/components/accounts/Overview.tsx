// The Accounts dashboard's overview (2.1.3-beta.31,
// nubbymong/aicc_planning#534, point 1): one tile per provider the code knows
// (src/shared/providers/ids.ts) that the page has on. A tile says how many of
// its accounts are available now, and its body is a chart with one column per
// account, as tall as the share of its week that is left (a stub with no
// reading), coloured by group: available, in use, not usable. A column is the
// same width in every tile. Pressing a tile is the provider context: the
// other tiles step back, and a token beside the contexts names the provider
// and clears it; pressing it again returns to every provider.
import React from 'react'
import type { ProviderId } from '../../../shared/providers'
import { PROVIDER_NAMES } from '../../provider-names'
import type { UsageBandId } from '../../utils/accountUsageGrid'
import { ProviderMark } from '../sidebar/Badges'
import { availableWords, tileSlot, type TileStats } from './dashboard'
import { TILE_CHART_MAX_PX, TILE_CHART_PX } from './layout'

/** A column's colour by its group. */
export const TILE_BAND_COLOUR: Readonly<Record<UsageBandId, string>> = {
  free: 'var(--color-green)',
  'in-use': 'var(--color-blue)',
  not: 'var(--border-strong)',
}

const BAND_WORD: Readonly<Record<UsageBandId, string>> = { free: 'available', 'in-use': 'in use', not: 'not usable now' }

const STUB_PX = 2

function Tile({ stats, pressed, stepsBack, slot, column, onPress }: {
  stats: TileStats
  pressed: boolean
  stepsBack: boolean
  slot: number
  column: number
  onPress: () => void
}) {
  const name = PROVIDER_NAMES[stats.providerId] ?? stats.providerId
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={`${name}: ${availableWords(stats.available)}`}
      onClick={onPress}
      className="flex-1 min-w-[200px] max-w-[440px] text-left rounded-[10px] border px-3 py-2.5 flex flex-col gap-2 focus-ring transition-opacity"
      style={{
        background: 'var(--surface-panel)',
        borderColor: pressed ? 'var(--brand)' : 'var(--border-subtle)',
        opacity: stepsBack ? 0.5 : 1,
      }}
      data-testid={`accounts-tile-${stats.providerId}`}
      data-pressed={pressed ? 'true' : 'false'}
    >
      <span className="flex items-center gap-2 min-w-0">
        <ProviderMark providerId={stats.providerId} size={16} mono />
        <span className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>{name}</span>
        <span className="ml-auto text-[12px] tabular-nums whitespace-nowrap" style={{ color: 'var(--text-secondary)' }} data-testid={`accounts-tile-${stats.providerId}-available`}>
          {availableWords(stats.available)}
        </span>
      </span>
      <span className="block overflow-x-auto" style={{ maxWidth: TILE_CHART_MAX_PX }}>
        <span className="flex items-end" style={{ height: TILE_CHART_PX }} aria-hidden data-testid={`accounts-tile-${stats.providerId}-chart`}>
          {stats.columns.map((c) => (
            <span key={c.key} className="flex shrink-0 items-end justify-center h-full" style={{ width: slot }}>
              <span
                className="block rounded-t-[2px]"
                style={{
                  width: column,
                  height: c.left === null ? STUB_PX : Math.max(STUB_PX, Math.round((c.left / 100) * TILE_CHART_PX)),
                  background: TILE_BAND_COLOUR[c.band],
                }}
                title={`${c.name}: ${c.left === null ? 'no reading' : `${c.left}% of the week left`}, ${BAND_WORD[c.band]}`}
                data-testid="accounts-tile-column"
                data-band={c.band}
                data-account={c.key}
              />
            </span>
          ))}
        </span>
      </span>
    </button>
  )
}

export function Overview({ tiles, pressed, onPress }: {
  tiles: readonly TileStats[]
  /** The pressed tile's provider, when one is. */
  pressed: ProviderId | undefined
  /** A tile pressed: its provider, or undefined to return to every provider. */
  onPress: (providerId: ProviderId | undefined) => void
}) {
  if (tiles.length === 0) return null
  const most = Math.max(...tiles.map((t) => t.columns.length))
  const { slot, column } = tileSlot(most, TILE_CHART_MAX_PX)
  return (
    <section className="flex flex-wrap gap-3" aria-label="Overview" data-testid="accounts-overview">
      {tiles.map((t) => (
        <Tile
          key={t.providerId}
          stats={t}
          pressed={pressed === t.providerId}
          stepsBack={pressed !== undefined && pressed !== t.providerId}
          slot={slot}
          column={column}
          onPress={() => onPress(pressed === t.providerId ? undefined : t.providerId)}
        />
      ))}
    </section>
  )
}
