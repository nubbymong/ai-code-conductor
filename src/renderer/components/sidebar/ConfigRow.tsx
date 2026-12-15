import React from 'react'
import { TerminalConfig } from '../../stores/configStore'
import { SshReattachBadge } from './Badges'
import { configIsPersistent, containerNameOf, resolveTransportBadge } from './transportBadge'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../../shared/identity-colors'
import { useResolvedTheme } from '../../hooks/useThemeController'
import {
  cannotSelectCopy,
  flattenPopoverCopy,
  isMultiSpawnLaunchBlocked,
  launchBlockedReason,
  launchBlockedTag,
  useLaunchGateSettings,
} from '../../hooks/useLaunchConfig'
import { useDetachedRemotesStore } from '../../stores/detachedRemotesStore'
import { useDetachedLivenessStore } from '../../stores/livenessStore'
import { useHostReachabilityStore } from '../../stores/hostReachability'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { matchDetachedRemotes } from '../../utils/detachedRemotes'
import { verifiedLiveCount } from '../../utils/detachedRemotesLiveness'
import { machineLabel, sessionMachine } from '../../utils/hostAccounts'
import { usePersistentKeeper } from '../../hooks/usePersistentKeeper'
import EntryRow, { SAVED_ROW_IDS, type EntryConn, type EntryHarness, type EntryRowIds } from './EntryRow'

interface ConfigRowProps {
  config: TerminalConfig
  onLaunch: () => void
  onContextMenu: (e: React.MouseEvent) => void
  /** Its "..." (the row's menu from that button), and whether that menu is open. */
  onMore?: (button: HTMLElement) => void
  menuOpen?: boolean
  /** How many live sessions this config has (owner revision 2026-08-24: a
   *  config is a template — it may relaunch while running, so the row shows a
   *  COUNT pill instead of locking; clicking the pill opens the session). */
  runningCount?: number
  onOpenSession?: () => void
  draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  /** planning #542: the drop line, while a row of this list is dragged over
   *  this one: above it ('before') or below it ('after'). Only a drop that
   *  would move something draws it. */
  dropLine?: 'before' | 'after'
  onDragLeave?: (e: React.DragEvent) => void
  /** planning #542: Alt+Up (-1) / Alt+Down (+1) on the focused row moves it
   *  one place inside its own list. The row is focusable for it. */
  onMove?: (step: -1 | 1) => void
  /** Allow Multi Spawn (phase 4) — select mode is on for the whole Saved list. */
  selectMode?: boolean
  selected?: boolean
  onToggleSelected?: () => void
  /** Launch `n` copies from the ×N control (Multi Spawn configs only). */
  onLaunchMany?: (n: number) => void
  /** Persist the ×N control's stepped copy count on the config. */
  onSpawnCountChange?: (n: number) => void
  /** Raise the "can't be selected" popover for a refused SELECTION. */
  onBlockedSelect?: (anchor: HTMLElement) => void
  /** Pointer left a blocked affordance — start the popover's close grace. */
  onPromptHoverOut?: () => void
  /** 2.1.3-beta.33 lane SB (mockup v8): dimmed while the search does not
   *  match it; lit for a moment when the search has gone to it. */
  dim?: boolean
  found?: boolean
  /** Its last start ended with nothing started; a session of it is on its
   *  way (sidebar/savedConfigsView.ts). Both from the Sidebar's sessions. */
  failed?: boolean
  starting?: boolean
}

/**
 * What a saved entry's row says about it, the same in Saved and in Quick
 * Start (2.1.3-beta.33 lane SB, mockup v8: one drawing for one entry, in both
 * views): its harness, colour, connection and machine, why it cannot start,
 * and whether a running one-at-a-time entry blocks another start.
 */
export function useEntryFacts(config: TerminalConfig, runningCount: number) {
  const theme = useResolvedTheme()
  const colour = resolveIdentityColor(config.identityColorKey ?? bucketLegacyColorToKey(config.color), theme)
  // A config can't launch while its provider is switched off (Codex: user
  // decision 2026-07-02; Claude Code: a Codex-only install, WP2): mark the row
  // disabled with the reason, naming that provider, instead of a dead play
  // button. The one rule (isConfigLaunchBlocked), reactive so flipping either
  // switch in Settings updates rows live.
  const launchGate = useLaunchGateSettings()
  const blockedReason = launchBlockedReason(config, launchGate)
  const typeKind = config.shellOnly ? 'shell' : (config.provider ?? 'claude') === 'codex' ? 'codex' : 'claude'
  // SSH Persistent (resume liveness): the count of VERIFIED-live detached
  // sessions re-attachable for this config, demoted by the host map so it
  // stops claiming sessions on a box that has stopped answering.
  const detachedEntries = useDetachedRemotesStore((s) => s.entries)
  const livenessMap = useDetachedLivenessStore((s) => s.bySession)
  const hostReach = useHostReachabilityStore((s) => s.byHost)
  const reattachCount = React.useMemo(
    () => verifiedLiveCount(matchDetachedRemotes(detachedEntries, config), livenessMap, hostReach),
    [detachedEntries, livenessMap, hostReach, config],
  )
  // ONE transport, chosen by the shared truth table: container beats
  // SSH-Persistent beats SSH. A saved config predicts persistence from its own
  // `detachable`; its title names what keeps its sessions.
  const transport = resolveTransportBadge({
    isSsh: config.sessionType === 'ssh',
    ssh: config.sshConfig,
    persistent: configIsPersistent(config.sshConfig),
  })
  const conn: EntryConn = transport === 'container' ? 'box' : transport === 'persistent' ? 'pssh' : transport === 'ssh' ? 'ssh' : 'local'
  const keeperOf = usePersistentKeeper()
  const machines = useHostAccountsStore((s) => s.machines)
  const m = config.sshConfig ? sessionMachine(config, machines) : undefined
  const machine = config.sshConfig ? (m ? machineLabel(m) : config.sshConfig.host) : undefined
  return {
    colour,
    harness: typeKind as EntryHarness,
    conn,
    keeper: conn === 'pssh' ? keeperOf(config) : undefined,
    container: containerNameOf(config.sshConfig),
    machine,
    blockedReason,
    blockedTag: blockedReason !== undefined ? launchBlockedTag(config, launchGate) : undefined,
    // Allow Multi Spawn (phase 4): ONE rule, asked here exactly as the launch
    // action asks it: a running config that is not Multi Spawn runs one at a
    // time, so it cannot launch again and cannot be ticked.
    spawnBlocked: isMultiSpawnLaunchBlocked(config, runningCount),
    multiSpawn: config.allowMultiSpawn === true,
    reattach: config.sessionType === 'ssh' ? <SshReattachBadge count={reattachCount} /> : null,
    cannotSelectSay: flattenPopoverCopy(cannotSelectCopy(config.label)),
  }
}

/** A row of Saved: the one-line session card (sidebar/EntryRow.tsx). */
export default function ConfigRow({ config, onLaunch, onContextMenu, onMore, menuOpen, runningCount = 0, onOpenSession, draggable, onDragStart, onDragOver, onDrop, onDragEnd, dropLine, onDragLeave, onMove, selectMode, selected, onToggleSelected, onLaunchMany, onSpawnCountChange, onBlockedSelect, onPromptHoverOut, dim, found, failed, starting, ids = SAVED_ROW_IDS, harness }: ConfigRowProps & { ids?: EntryRowIds; harness?: EntryHarness }) {
  const f = useEntryFacts(config, runningCount)
  return (
    <EntryRow
      config={config}
      ids={ids}
      {...f}
      harness={harness ?? f.harness}
      runningCount={runningCount}
      selectMode={selectMode}
      selected={selected}
      onStart={onLaunch}
      onLaunchMany={onLaunchMany}
      onSpawnCountChange={onSpawnCountChange}
      onOpen={onOpenSession}
      onToggleSelected={onToggleSelected}
      onBlockedSelect={onBlockedSelect}
      onPromptHoverOut={onPromptHoverOut}
      onContextMenu={onContextMenu}
      onMore={onMore}
      menuOpen={menuOpen}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      dropLine={dropLine}
      onMove={onMove}
      dim={dim}
      found={found}
      failed={failed}
      starting={starting}
    />
  )
}
