import React, { useState } from 'react'
import { TerminalConfig } from '../../stores/configStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { launchBlockedReason, useLaunchGateSettings } from '../../hooks/useLaunchConfig'
import { quickStartConfigs, resolveQuickStartCollapsed } from './sessionsPanelState'
import { GroupActMark, GroupTwisty } from './GroupHead'
import { ItemMenu, type MenuAt } from '../ui/ItemMenu'
import { quickStartMenu } from './sidebarMenus'
import ConfigRow from './ConfigRow'
import { QUICK_START_ROW_IDS } from './EntryRow'

interface QuickStartPanelProps {
  configs: TerminalConfig[]
  running: ReadonlyMap<string, number>
  onLaunch: (config: TerminalConfig) => void
  onContextMenu: (e: React.MouseEvent, configId: string) => void
  /** A row's "...", and the row whose menu is open. */
  onMore?: (button: HTMLElement, configId: string) => void
  menuFor?: string | null
  /** Allow Multi Spawn (phase 4) — ×N launch, blocked start, select mode. */
  onLaunchMany?: (config: TerminalConfig, n: number) => void
  onSpawnCountChange?: (config: TerminalConfig, n: number) => void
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
  /** A running row's click: open its latest session. */
  onOpenSession?: (config: TerminalConfig) => void
  /** Whether the sidebar's search dims this name (it dims, never hides). */
  dim?: (name: string) => boolean
  /** The configs whose last start ended with nothing started, and those with
   *  a session on its way (sidebar/savedConfigsView.ts). */
  failed?: ReadonlySet<string>
  starting?: ReadonlySet<string>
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
  onMore,
  menuFor,
  onLaunchMany,
  onSpawnCountChange,
  onBlockedSelect,
  onPromptHoverOut,
  selectMode,
  selectedIds,
  onToggleSelected,
  onStartAll,
  onClearPicks,
  onOpenSession,
  dim,
  failed,
  starting,
}: QuickStartPanelProps) {
  const collapsed = resolveQuickStartCollapsed(useSettingsStore((s) => s.settings.quickStartCollapsed))
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  // Both providers' switches, subscribed: a pin whose provider is off cannot
  // start (the one rule, isConfigLaunchBlocked, worded per provider).
  const launchGate = useLaunchGateSettings()
  // The header's right-click menu: Start all, and Compact view (mockup v8).
  const [menu, setMenu] = useState<MenuAt | null>(null)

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
      <div
        className="grp-head q2-head"
        onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, from: e.currentTarget }) }}
      >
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
        {/* Clear is not under the pointer's rule: while rows are ticked it is
            there, after Start all, at the header's far end (v8 .q2-clear). */}
        {picking && onClearPicks && (
          <button type="button" className="grp-act q2-clear" data-do="close" onClick={onClearPicks} title="Clear" aria-label="Clear" data-testid="quick-start-clear">
            <GroupActMark glyph="close" />
          </button>
        )}
      </div>
      {menu && (
        <ItemMenu
          label="Quick Start"
          // The same set the header's own Start all starts; with rows
          // ticked it is the Select button that starts them.
          items={quickStartMenu({ startable: startable.length, picking, onStartAll: onStartAll ? () => onStartAll(startable) : undefined })}
          at={menu}
          onClose={() => setMenu(null)}
          testId="head-menu"
        />
      )}
      <div className="q2-list" data-ticking={selectMode ? '' : undefined} data-picking={picking ? '' : undefined}>
      {!collapsed && items.map((config) => (
        <QuickStartRow
          key={config.id}
          config={config}
          runningCount={running.get(config.id) ?? 0}
          onLaunch={() => onLaunch(config)}
          onContextMenu={(e) => onContextMenu(e, config.id)}
          onMore={(el) => onMore?.(el, config.id)}
          menuOpen={menuFor === config.id}
          onOpenSession={onOpenSession ? () => onOpenSession(config) : undefined}
          selectMode={selectMode}
          selected={!!selectedIds?.has(config.id)}
          onToggleSelected={() => onToggleSelected?.(config.id)}
          onLaunchMany={(n) => onLaunchMany?.(config, n)}
          onSpawnCountChange={(n) => onSpawnCountChange?.(config, n)}
          onBlockedSelect={(el) => onBlockedSelect?.(config, el)}
          onPromptHoverOut={onPromptHoverOut}
          dim={dim?.(config.label)}
          failed={failed?.has(config.id)}
          starting={starting?.has(config.id)}
        />
      ))}
      </div>
    </div>
  )
}

/**
 * A Quick Start row: the same one-line session card as Saved's (mockup v8,
 * one drawing for one entry in both views; sidebar/EntryRow.tsx), with Quick
 * Start's own test ids. It names the harness as the rows always have.
 */
function QuickStartRow(props: React.ComponentProps<typeof ConfigRow>) {
  const { config } = props
  const typeKind = config.shellOnly ? 'shell' : (config.provider ?? 'claude') === 'codex' ? 'codex' : 'claude'
  return <ConfigRow {...props} ids={QUICK_START_ROW_IDS} harness={typeKind} />
}
