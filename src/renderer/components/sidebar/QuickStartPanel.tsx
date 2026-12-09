import React from 'react'
import { TerminalConfig } from '../../stores/configStore'
import { CardGlyph, SshReattachBadge, TransportBadge, harnessGlyph, harnessName, rgbChannels } from './Badges'
import { configIsPersistent, containerNameOf, resolveTransportBadge } from './transportBadge'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../../shared/identity-colors'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { useSettingsStore } from '../../stores/settingsStore'
import {
  alreadyRunningLaunchCopy,
  cannotSelectCopy,
  flattenPopoverCopy,
  isMultiSpawnLaunchBlocked,
  launchBlockedReason,
  launchBlockedTag,
  useLaunchGateSettings,
} from '../../hooks/useLaunchConfig'
import { MULTI_SPAWN_MAX_COUNT, resolveMultiSpawnCount, stepMultiSpawnCount } from '../../utils/multiSpawn'
import { quickStartConfigs, resolveQuickStartCollapsed, runningCountLabel } from './sessionsPanelState'
import { useDetachedRemotesStore } from '../../stores/detachedRemotesStore'
import { useDetachedLivenessStore } from '../../stores/livenessStore'
import { useHostReachabilityStore } from '../../stores/hostReachability'
import { matchDetachedRemotes } from '../../utils/detachedRemotes'
import { verifiedLiveCount } from '../../utils/detachedRemotesLiveness'
import { usePersistentKeeper } from '../../hooks/usePersistentKeeper'
import { GroupActMark, GroupTwisty } from './GroupHead'

interface QuickStartPanelProps {
  configs: TerminalConfig[]
  running: ReadonlyMap<string, number>
  onLaunch: (config: TerminalConfig) => void
  onContextMenu: (e: React.MouseEvent, configId: string) => void
  /** Allow Multi Spawn (phase 4) — ×N launch, blocked start, select mode. */
  onLaunchMany?: (config: TerminalConfig, n: number) => void
  onSpawnCountChange?: (config: TerminalConfig, n: number) => void
  onBlockedLaunch?: (config: TerminalConfig, anchor: HTMLElement) => void
  onBlockedSelect?: (config: TerminalConfig, anchor: HTMLElement) => void
  onPromptHoverOut?: () => void
  /** Select mode is shared with the Saved tab — one mode, one selection. */
  selectMode?: boolean
  selectedIds?: ReadonlySet<string>
  onToggleSelected?: (configId: string) => void
  /** Start all: every pin that can start and is not running (the header's
   *  action, as a group's Start all). */
  onStartAll?: (configs: TerminalConfig[]) => void
  /** Clear what is ticked (the header's one action while rows are ticked). */
  onClearPicks?: () => void
}

/**
 * Quick Start — the launch-only strip at the top of the Running tab (design
 * pass 2026-08-24; replaces the always-below PinnedConfigsPanel). Fed by
 * `pinned` configs. A running pin STAYS (owner revision 2026-08-24: a config
 * is a template — Start spawns another instance) and carries a count pill.
 * The header collapses, persisted in settings.
 */
export default function QuickStartPanel({
  configs,
  running,
  onLaunch,
  onContextMenu,
  onLaunchMany,
  onSpawnCountChange,
  onBlockedLaunch,
  onBlockedSelect,
  onPromptHoverOut,
  selectMode,
  selectedIds,
  onToggleSelected,
  onStartAll,
  onClearPicks,
}: QuickStartPanelProps) {
  const theme = useResolvedTheme()
  const collapsed = resolveQuickStartCollapsed(useSettingsStore((s) => s.settings.quickStartCollapsed))
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  // Both providers' switches, subscribed: a pin whose provider is off cannot
  // start (the one rule, isConfigLaunchBlocked, worded per provider).
  const launchGate = useLaunchGateSettings()
  // SSH Persistent (resume liveness): amber re-attachable counts, computed per
  // item below from the registry + liveness map (subscribed once here).
  const detachedEntries = useDetachedRemotesStore((s) => s.entries)
  const livenessMap = useDetachedLivenessStore((s) => s.bySession)
  // Tier-1 host reachability: demote-only, so an entry on a host that stopped
  // answering drops out of the count (see hostReachability.ts).
  const hostReach = useHostReachabilityStore((s) => s.byHost)
  // What keeps each pin's persistent sessions, for its chip's title: the same
  // rule as the Saved rows (2.1.3-beta.19 section 1.2).
  const keeperOf = usePersistentKeeper()

  const items = quickStartConfigs(configs)
  const picking = !!selectMode && (selectedIds?.size ?? 0) > 0
  const startable = items.filter((c) => launchBlockedReason(c, launchGate) === undefined && (running.get(c.id) ?? 0) === 0)
  // Nothing pinned at all: no strip, no empty state — Quick Start is opt-in
  // via the context menus and absent until used.
  if (items.length === 0) return null

  return (
    <div className="q2" data-testid="quick-start">
      {/* 2.1.3-beta.33 lane SB (mockup v8 .q2-head): Quick Start's header is
          a group header (sidebar/GroupHead.tsx's look): the fold, its bolt,
          the "Quick Start" label at 10px on 16px as typed, and its count;
          Start all is the action a group has, under the pointer. While rows
          are ticked it offers only to clear them: the one Start for what is
          ticked is the Select button's, in the control row above. */}
      <div className="grp-head q2-head">
        <button
          type="button"
          onClick={() => updateSettings({ quickStartCollapsed: !collapsed })}
          aria-expanded={!collapsed}
          className="q2-fold focus-ring"
          title={collapsed ? 'Expand' : 'Collapse'}
          aria-label={collapsed ? 'Expand Quick Start' : 'Collapse Quick Start'}
          data-testid="quick-start-header"
        >
          <span className="grp-tw" aria-hidden><GroupTwisty /></span>
          <svg viewBox="0 0 24 24" fill="currentColor" className="q2-bolt" aria-hidden>
            <path d="M13 2L3 14h7l-1 8 11-13h-8z" />
          </svg>
          <span className="grp-name" data-testid="quick-start-label">Quick Start</span>
          <span className="q2-count" data-testid="quick-start-count">{items.length}</span>
        </button>
        <span className="grp-acts">
          {picking && onClearPicks && (
            <button type="button" className="grp-act" data-do="close" onClick={onClearPicks} title="Clear" aria-label="Clear" data-testid="quick-start-clear">
              <GroupActMark glyph="close" />
            </button>
          )}
          {onStartAll && (
            <button
              type="button"
              className="grp-act"
              data-do="start"
              data-gone={picking || startable.length === 0 ? '' : undefined}
              aria-disabled={picking || startable.length === 0 || undefined}
              tabIndex={picking || startable.length === 0 ? -1 : undefined}
              onClick={() => { if (!picking && startable.length > 0) onStartAll(startable) }}
              title="Start all"
              aria-label="Start all"
              data-testid="quick-start-start-all"
            >
              <GroupActMark glyph="start" />
            </button>
          )}
        </span>
      </div>
      <div className="q2-list">
      {!collapsed && items.map((config) => {
        const chipColour = resolveIdentityColor(config.identityColorKey ?? bucketLegacyColorToKey(config.color), theme)
        const typeKind = config.shellOnly ? 'shell' : (config.provider ?? 'claude') === 'codex' ? 'codex' : 'claude'
        const blockedReason = launchBlockedReason(config, launchGate)
        const blocked = blockedReason !== undefined
        const liveCount = running.get(config.id) ?? 0
        // Allow Multi Spawn (phase 4): the SAME rule the config rows and the
        // launch action use — running + not Multi Spawn = one at a time.
        const multiSpawn = config.allowMultiSpawn === true
        const spawnBlocked = isMultiSpawnLaunchBlocked(config, liveCount)
        // Same rule as the config rows: the ×N control steps aside in select
        // mode and the ordinary start button takes over.
        const spawnControlShown = multiSpawn && !selectMode
        const launchCopy = alreadyRunningLaunchCopy(config.label)
        const copies = resolveMultiSpawnCount(config.multiSpawnCount)
        const copiesSay = copies === 1 ? '1 copy' : `${copies} copies`
        const selectCopy = cannotSelectCopy(config.label)
        const selected = !!selectedIds?.has(config.id)
        return (
          // planning #567 (the Accounts page v1, the latest approved surface
          // that draws the sidebar): a 28px row in the list's tray. Its own
          // colour is the short line at its left edge (styles.css
          // .q2-row::after, from --sc); its harness is the logo alone, in the
          // harness colour; then its name; a pin that cannot start says why in
          // a word or two; at its end where it runs, its running count, with
          // its start control over the count under the pointer or the keys
          // (never removed: a running Multi Spawn pin starts another with it,
          // and a one-at-a-time pin raises its refusal with it). Lit under the
          // pointer and while picked.
          <div
            key={config.id}
            className="q2-row"
            data-harness={typeKind}
            data-state={liveCount > 0 ? 'running' : 'ready'}
            data-off={blocked ? 'true' : undefined}
            data-picked={selected ? 'true' : undefined}
            style={{ ['--sc' as string]: rgbChannels(chipColour) } as React.CSSProperties}
            onContextMenu={(e) => onContextMenu(e, config.id)}
            data-testid="quick-start-item"
          >
            {/* Same far-left tick box / lock rule as the Saved rows. */}
            {selectMode && (spawnBlocked ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onBlockedSelect?.(config, e.currentTarget) }}
                onMouseEnter={(e) => onBlockedSelect?.(config, e.currentTarget)}
                onFocus={(e) => onBlockedSelect?.(config, e.currentTarget)}
                onMouseLeave={onPromptHoverOut}
                aria-label={flattenPopoverCopy(selectCopy)}
                title={flattenPopoverCopy(selectCopy)}
                data-testid="quick-start-select-lock"
                className="q2-tick w-3.5 h-3.5 flex items-center justify-center shrink-0 text-[var(--text-muted)] focus-ring rounded"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                role="checkbox"
                aria-checked={selected}
                onClick={(e) => { e.stopPropagation(); onToggleSelected?.(config.id) }}
                aria-label={`${selected ? 'Deselect' : 'Select'} ${config.label}`}
                data-testid="quick-start-select-checkbox"
                className={`q2-tick w-3.5 h-3.5 rounded shrink-0 flex items-center justify-center p-0 border focus-ring ${
                  selected
                    ? 'bg-[var(--brand)] border-[var(--brand)] text-white'
                    : 'bg-transparent border-[var(--border-strong)] text-transparent'
                }`}
              >
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </button>
            ))}
            <span className="q2-lead">
              <span className="q2-logo" role="img" aria-label={harnessName(typeKind)} title={harnessName(typeKind)} data-testid={`type-badge-${typeKind}`}>
                <CardGlyph name={harnessGlyph(typeKind)} />
              </span>
            </span>
            <span className="q2-name" title={config.label}>{config.label}</span>
            {blocked && <span className="q2-why" data-testid="quick-start-why">{launchBlockedTag(config, launchGate)}</span>}
            <span className="q2-end">
              {/* Where it runs: the same three-way transport chip as the
                  Saved rows (phase 6); nothing for this computer. */}
              <TransportBadge
                kind={resolveTransportBadge({
                  isSsh: config.sessionType === 'ssh',
                  ssh: config.sshConfig,
                  persistent: configIsPersistent(config.sshConfig),
                })}
                container={containerNameOf(config.sshConfig)}
                keeper={keeperOf(config)}
              />
              {config.sessionType === 'ssh' && <SshReattachBadge count={verifiedLiveCount(matchDetachedRemotes(detachedEntries, config), livenessMap, hostReach)} />}
              {liveCount > 0 && (
                <span className="q2-n" title={runningCountLabel(liveCount)} data-testid="quick-start-running-count">
                  {liveCount}
                </span>
              )}
              {/* A Multi Spawn pin's start button IS the ×N control — one launch
                  affordance per row, never both (phase 4 / approved mockup).
                  planning #567 (mockup v7 .q2-mult): drawn quiet, as v7 draws
                  it, "×N" joined to the start outline: the ×N steps how many
                  (1 to 9, kept on the config), the start starts that many. */}
              {spawnControlShown ? (
                <span className="q2-spawn" data-testid="quick-start-multi-spawn">
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onSpawnCountChange?.(config, stepMultiSpawnCount(copies)) }}
                    aria-label={`How many of ${config.label}: ${copies} of ${MULTI_SPAWN_MAX_COUNT}`}
                    title="How many"
                    data-testid="quick-start-multi-spawn-step"
                    className="q2-mult focus-ring"
                  >
                    <span aria-hidden>×</span><span data-testid="quick-start-multi-spawn-count">{copies}</span>
                  </button>
                  <button
                    type="button"
                    onClick={blocked ? undefined : (e) => { e.stopPropagation(); onLaunchMany?.(config, copies) }}
                    disabled={blocked}
                    aria-disabled={blocked}
                    aria-label={blocked ? blockedReason : `Launch ${copiesSay} of ${config.label}`}
                    title={blocked ? blockedReason : `Launch ${copiesSay}`}
                    data-testid="quick-start-multi-spawn-launch"
                    className="q2-start focus-ring"
                  >
                    <svg viewBox="0 0 8 10" fill="currentColor" aria-hidden><path d="M0 0l8 5-8 5z" /></svg>
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={
                    blocked
                      ? undefined
                      : spawnBlocked
                        ? (e) => { e.stopPropagation(); onBlockedLaunch?.(config, e.currentTarget) }
                        : () => onLaunch(config)
                  }
                  onMouseEnter={spawnBlocked && !blocked ? (e) => onBlockedLaunch?.(config, e.currentTarget) : undefined}
                  onFocus={spawnBlocked && !blocked ? (e) => onBlockedLaunch?.(config, e.currentTarget) : undefined}
                  onMouseLeave={spawnBlocked && !blocked ? onPromptHoverOut : undefined}
                  disabled={blocked}
                  aria-disabled={blocked || spawnBlocked}
                  data-testid={spawnBlocked && !blocked ? 'quick-start-start-blocked' : 'quick-start-start'}
                  // The approved start control: a quiet outline, always there;
                  // a refused start keeps its place and says no by its cursor.
                  className={`q2-start focus-ring${blocked || spawnBlocked ? ' cursor-not-allowed' : ''}`}
                  title={blockedReason ?? (spawnBlocked ? flattenPopoverCopy(launchCopy) : `Start ${config.label}`)}
                  aria-label={blockedReason ?? (spawnBlocked ? flattenPopoverCopy(launchCopy) : `Start ${config.label}`)}
                >
                  {/* Owner call 2026-08-26: glyph only — the word "Start" on every
                      pinned row read as clutter. The title/aria keep the verb. */}
                  <svg viewBox="0 0 8 10" fill="currentColor" aria-hidden><path d="M0 0l8 5-8 5z" /></svg>
                </button>
              )}
            </span>
          </div>
        )
      })}
      </div>
    </div>
  )
}
