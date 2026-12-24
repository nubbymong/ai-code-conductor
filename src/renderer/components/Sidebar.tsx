import React, { useState, useEffect, useRef, useMemo } from 'react'
import { useSessionStore, Session } from '../stores/sessionStore'
import { useSessionsBesidesFigures } from '../lib/sessionsOn'
import { useConfigStore, TerminalConfig, ConfigGroup, ConfigSection } from '../stores/configStore'
import { useDetachedRemotesStore } from '../stores/detachedRemotesStore'
import { listenForReach } from '../stores/reachStore'
import { useCommandStore } from '../stores/commandStore'
import { commandSecretKeys } from '../../shared/command-secret'
import { reorderWithinScope, moveWithinScope, neighbourInScope, scopeIndex, dropPlaceAt, nextDropMark, leaveDropMark, type DropMark, type DropPlace } from '../utils/reorderWithinScope'
import { useInsightsStore } from '../stores/insightsStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useAccountAuthStore } from '../stores/accountAuthStore'
import { useClaudeOff } from '../lib/claudeOff'
import ConfigEditor, { type ConfigEditorLaunchAck } from './ConfigEditor'
import { grantLaunchAcknowledgement } from '../stores/launchAckStore'
import { requestCloseSession } from '../stores/sshCloseStore'
import { ViewType } from '../types/views'
import { trackUsage } from '../stores/tipsStore'
import { generateId } from '../utils/id'
import { matchesShortcut, DEFAULT_SHORTCUTS } from '../utils/shortcuts'
import { canSwitchAccountForSession, sshMappedProfileId } from '../utils/sessionLaunch'
import { useLaunchConfig, useLaunchGateSettings, isConfigLaunchBlocked, launchBlockedReason, launchBlockedTag, isMultiSpawnLaunchBlocked, alreadyRunningLaunchCopy, cannotSelectCopy } from '../hooks/useLaunchConfig'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { resolveMultiSpawnCount, type PopoverAnchor } from '../utils/multiSpawn'
import { useRegionTypography } from '../hooks/useTypography'
import SidebarNav from './sidebar/SidebarNav'
import ConfigRow from './sidebar/ConfigRow'
import SessionRow from './sidebar/SessionRow'
import SessionContextMenu from './sidebar/SessionContextMenu'
import ConfigEditGuardDialog from './sidebar/ConfigEditGuardDialog'
import { configEditGuardState } from './sidebar/configEditGuard'
import { openArtifactsPerSetting, showClosedSignIn, claudeWebActionProfileId, codexWebActionAccountId } from '../lib/claude-web-targets'
import { useCodexWebStore } from '../stores/codexWebStore'
import SectionHeader from './sidebar/SectionHeader'
import GroupHeader from './sidebar/GroupHeader'
import type { GroupDrag } from './sidebar/GroupHead'
import GroupBlock from './sidebar/GroupBlock'
import SessionSectionHeader from './sidebar/SessionSectionHeader'
import SessionGroupHeader from './sidebar/SessionGroupHeader'
import UngroupedSessionsHeader from './sidebar/UngroupedSessionsHeader'
import { attentionShown, cardStateOf, groupFlagsOf } from './sidebar/cardState'
import type { GroupFlags } from './sidebar/Badges'
import UngroupedConfigsHeader from './sidebar/UngroupedConfigsHeader'
import { runningConfigCounts, sessionInstanceOrdinals, failedStartConfigIds, startingConfigIds } from './sidebar/savedConfigsView'
import AskConductorDock from './sidebar/AskConductorDock'
import QuickStartPanel from './sidebar/QuickStartPanel'
import MultiSpawnPopover from './sidebar/MultiSpawnPopover'
import LeftRunningSection from './sidebar/LeftRunningSection'
import { resolveDefaultPanelTab, resolveSidebarWidth, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX, launchableInGroup, launchableInSection, type PanelTab } from './sidebar/sessionsPanelState'
import FirstRunCard from './FirstRunCard'
import ColourMigrationNotice from './ColourMigrationNotice'
import ConfigHydrationNotice from './ConfigHydrationNotice'
import ConfigLoadFailedNotice from './ConfigLoadFailedNotice'
import ConfigLoadFailedRailIndicator from './sidebar/ConfigLoadFailedRailIndicator'
import { useAppMetaStore } from '../stores/appMetaStore'
import { deriveOnboarding } from '../onboarding/gate'
import { useHelloCodexStore } from '../onboarding/hello-codex-open'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useSwitchAccount } from '../hooks/useSwitchAccount'
import { useHelperTabHost } from '../hooks/useHelperTabHost'
import { useCliSignInMachines } from '../hooks/useCliSignInMachines'
import { claudeCodeMenuState } from '../utils/cliSignIn'
import { switchAccountItems } from '../utils/switchAccountItems'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useTokenomicsStore } from '../stores/tokenomicsStore'
import { injectAttentionStyles } from '../utils/injectAttentionStyles'
import { closeSessionBatch } from '../utils/closeSessionBatch'
import { saveConfigSecrets, secretFlagsKept, tabToTell, tellSecretsNotSaved } from '../utils/configSecrets'
import { writeSessionInput } from './terminal/tmuxWheelScroll'
import SidebarSearch from './sidebar/SidebarSearch'
import { DENSITY_SWAP_MS, useDensitySwap, useSidebarCompact } from './sidebar/CompactView'
import { ItemMenu, type MenuAt } from './ui/ItemMenu'
import { configMenu, groupMenu, newMenu, runningHeadMenu, sidebarMenu } from './sidebar/sidebarMenus'
import { matchesName, type SearchItem } from './sidebar/listSearch'
import { ListEdges } from './sidebar/ListEdges'
import { sidebarSessionOrder } from '../lib/sessionOrder'
import { findAskSession } from '../lib/askConductor'
import { useResolvedTheme } from '../hooks/useThemeController'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../shared/identity-colors'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { machineLabel, sessionMachine } from '../utils/hostAccounts'
import { EDIT_CONFIG_EVENT } from '../lib/routeStateToast'
import { unavailableAssistantOf } from '../../shared/providers/ids'

interface Props {
  currentView: ViewType
  onViewChange: (view: ViewType) => void
  collapsed?: boolean
  onShowFirstRun?: () => void
  /** Raise the tip modal. The trigger lives in the dock, under Ask Conductor. */
  onShowTip?: () => void
  // Suppresses the FirstRunCard while the training/walkthrough is
  // open — clicking "Create Config" otherwise opens the first-config dialog
  // behind the tour, which the user can't see and which doesn't
  // dismiss the tour. macOS and Windows both affected.
  tourActive?: boolean
}

/** #315: the Saved/Running tab row has to fit the 200px sidebar floor at any
 *  UI scale. The scale grows the root font, so the row's text, gaps and padding
 *  grow with it while the floor stays in CSS px. Each tab may shrink below its
 *  content (min-w-0), the label truncates, the count badge never shrinks, and
 *  the icon drops out when the row (a named query container) is narrower than
 *  the threshold below. The threshold is in rem, so it moves with the scale.
 *  Measured on the test VM: "Running" is 2.99rem, the count badge 0.75rem plus
 *  about 6px a digit, the icon 13px. Icon, label and a two-digit count fit a
 *  tab when the row is at least about 13.75rem wide (the default 256px sidebar
 *  at scale 1.0 gives 14.9rem). Below the same width the tab's padding and gap
 *  tighten too, which gives each label about 8px more. Measured at scale 1.3
 *  and 200px: "Saved" whole, and "Running" shows 51 of its 62px, so it reads
 *  "Run..." (the full name is the label's title). Every other scale and width
 *  the VM measured shows both labels whole. Literal class names, so Tailwind's
 *  scanner sees them. */
// The approved sidebar mockup v7: the switch's look is the
// stylesheet's (styles.css .t-seg, raised while selected), and so is #315's
// narrowing: the icon goes and the padding and gaps tighten below a rem width
// of the row (styles.css @container panel-tabs). The v7 tab is wider than the
// one 13.75rem was measured for (a border, 6px padding, a gap to its count),
// and the stylesheet's own .t-seg and .t-ico, outside any cascade layer, won
// over the utility classes that did it here: in the build, at a 229px sidebar,
// "Running" was cut to "Runni..." beside its icon (Snap e2e run 48174176942,
// sidebar-narrow.png). A tab may still shrink below its content (min-w-0).
const PANEL_TAB_ICON_CLASS = 't-ico shrink-0'
/** The search's names while it has no use for any (the one empty list). */
const NO_SEARCH_ITEMS: SearchItem[] = []
const PANEL_TAB_CLASS = 't-seg min-w-0 focus-ring'
/** 2.1.3-beta.37 lane DR37: how long a moved group carries its settle mark,
 *  a little longer than its animation (styles.css, grp-settle). */
const GROUP_SETTLE_MS = 400

/** A dragleave into one of the row's own children is not a
 *  leave of the row (the pointer is still over it). */
function dragStaysInside(e: React.DragEvent): boolean {
  const to = e.relatedTarget
  return to instanceof Node && e.currentTarget.contains(to)
}

export default function Sidebar({ currentView, onViewChange, collapsed, onShowFirstRun, onShowTip, tourActive }: Props) {
  const launchConfig = useLaunchConfig()
  const sideType = useRegionTypography('sidebar')
  // The list without the figures of the moment (lib/sessionsOn.ts): each card reads its own record, so a status tick draws
  // the one card and not this whole panel.
  const allSessions = useSessionsBesidesFigures()
  const activeSessionId = useSessionStore((s) => s.activeSessionId)
  const setActiveSession = useSessionStore((s) => s.setActiveSession)
  const updateSession = useSessionStore((s) => s.updateSession)
  // Ask Conductor is docked at the BOTTOM of the sidebar, apart from your
  // project sessions — that separation is the whole point of the design. It is
  // split out here, once, rather than at each of the four bucketing expressions
  // below (sectioned groups, section-loose, unsectioned groups, unsectioned
  // loose): missing any one of them would show it twice or lose it. Everything
  // downstream — the "Active Sessions" count, the arrow-key list, the
  // empty-state — reads `sessions` and so agrees with what is rendered.
  const askSession = findAskSession(allSessions)
  const sessions = allSessions.filter((s) => s.kind !== 'ask')
  const { configs, groups, sections, addConfig, updateConfig, removeConfig, addGroup, renameGroup, removeGroup, toggleGroupCollapsed, moveConfigToGroup, addSection, renameSection, removeSection, toggleSectionCollapsed, moveGroupToSection, moveConfigToSection, togglePinned, duplicateConfig, reorderConfigs } = useConfigStore()
  const appMeta = useAppMetaStore((s) => s.meta)
  const updateAppMeta = useAppMetaStore((s) => s.update)
  // SSH Persistent (resume liveness): the amber re-attachable counters read what main says of the cards (the one view, heard once for
  // the app). Nothing is probed from here, and no count of entries starts a read.
  const detachedEntries = useDetachedRemotesStore((s) => s.entries)
  useEffect(() => { listenForReach() }, [])
  const showFirstRunCard = configs.length === 0 && !appMeta.hasCreatedFirstConfig && !appMeta.firstRunCardDismissed && !tourActive
  const insightsStatus = useInsightsStore((s) => s.status)
  const insightsMessage = useInsightsStore((s) => s.statusMessage)
  const tokenomicsIndexComplete = useTokenomicsStore((s) => s.indexJustCompleted)
  const [showNewDialog, setShowNewDialog] = useState(false)
  const [editingConfig, setEditingConfig] = useState<TerminalConfig | null>(null)
  // #54 config-edit guard: a config the user asked to edit that has a live or
  // left-running session. Editing it is allowed (advise, don't block), but we warn
  // first — changes apply on the next launch and a destination change can break
  // resume. Null once the user proceeds (→ editingConfig) or cancels.
  const [editGuardConfig, setEditGuardConfig] = useState<TerminalConfig | null>(null)
  // A config row's menu (2): where it opened, from a Quick Start row or not,
  // and the name field open in it (a new group's, a new section's).
  const [contextMenuConfig, setContextMenuConfig] = useState<{ configId: string; at: MenuAt; quick?: boolean; naming?: 'group' | 'section' | 'rename' | null } | null>(null)
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [sessionGroupCollapsed, setSessionGroupCollapsed] = useState<Record<string, boolean>>({})
  // #363: collapse state of the "Ungrouped" pseudo-group, keyed by section id
  // ('' = the unsectioned tail). Lives alongside the group/section state above
  // and persists the same way (for the life of the window).
  const [ungroupedSessionsCollapsed, setUngroupedSessionsCollapsed] = useState<Record<string, boolean>>({})
  const toggleUngroupedSessionsCollapsed = (key: string) =>
    setUngroupedSessionsCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))
  // Phase 6: the SAVED tab's loose tail gets the same headed, collapsible
  // treatment (one bucket, so a plain boolean rather than the sessions map).
  const [ungroupedConfigsCollapsed, setUngroupedConfigsCollapsed] = useState(false)
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null)
  const [sessionRenameValue, setSessionRenameValue] = useState('')
  const [sessionContextMenu, setSessionContextMenu] = useState<{ sessionId: string; x: number; y: number; from?: Element } | null>(null)

  // #216: per-account auth status (Claude Code CLI + claude.ai web) via the SHARED
  // store, so the session-header pills and this menu read one source and a sign-in
  // refreshes both. Fetched when a session context menu opens — not polled, since
  // the Claude Code check is a heavy subprocess.
  const authByProfile = useAccountAuthStore((s) => s.byProfile)
  // WP2: while Claude Code is off (or main did not check), the menu offers no
  // Claude Code sign-in and says why (claudeCodeNotChecked).
  const claudeOffForMenu = useClaudeOff()
  const refreshWebSessions = React.useCallback(async (profileId?: string, force = false) => {
    if (!profileId) return
    await useAccountAuthStore.getState().refresh(profileId, { force })
  }, [])
  /**
   * Web-session status for the menu about to open.
   *
   * The full `refresh` cannot answer this without first awaiting the
   * `claude auth status` subprocess, so on an account whose status was not
   * already cached "Open artifacts" rendered disabled and a click did nothing at
   * all: no window, no error, no log line. This is a local read, so for an
   * active account the answer lands before the menu is even painted. A record
   * that reads expired first checks the live claude.ai session cookie (a
   * bounded partition cookie read, up to 1.5 s), so a session claude.ai renewed
   * turns the item live. The heavy refresh still runs alongside for the CLI
   * half.
   */
  const refreshWebOnly = React.useCallback((profileId?: string) => {
    if (!profileId) return
    void useAccountAuthStore.getState().refreshWeb(profileId)
  }, [])

  /** Acquire this account's claude.ai web session, then refresh the menu state. */
  const authenticateWebForSession = React.useCallback(async (profileId: string, sessionId: string) => {
    if (showClosedSignIn(await window.electronAPI.accountWeb.signIn(profileId), sessionId, { profileId })) onViewChange('sessions')
    await refreshWebSessions(profileId, true)
  }, [refreshWebSessions, onViewChange])

  /** The same for a Codex session's account and its chatgpt.com. */
  const authenticateCodexWebForSession = React.useCallback(async (accountId: string, sessionId: string) => {
    if (showClosedSignIn(await useCodexWebStore.getState().signIn(accountId), sessionId, { accountId })) onViewChange('sessions')
  }, [onViewChange])
  const [renamingSectionId, setRenamingSectionId] = useState<string | null>(null)
  const [sectionRenameValue, setSectionRenameValue] = useState('')
  const [sessionSectionCollapsed, setSessionSectionCollapsed] = useState<Record<string, boolean>>({})
  // A saved group's heading menu (3), and the new section's name field open in it.
  const [groupContextMenu, setGroupContextMenu] = useState<{ groupId: string; at: MenuAt; naming?: boolean } | null>(null)
  const [showNewSectionInput, setShowNewSectionInput] = useState(false)
  // One central + New button (#483); the menu offers Config / Section.
  // The New menu (9), open from its button.
  const [newMenuAt, setNewMenuAt] = useState<HTMLElement | null>(null)
  const showNewMenu = newMenuAt !== null
  const [newSectionName, setNewSectionName] = useState('')
  // New, Section asks for the cursor in the section name; the effect below
  // gives it, once, when Saved and the input are drawn (see there).
  const [newSectionFocusWanted, setNewSectionFocusWanted] = useState(false)
  const newSectionInputRef = useRef<HTMLInputElement>(null)
  // Two-mode left panel (design pass 2026-08-24): 'saved' is the launcher,
  // 'running' the live sessions. Replaces the #217 hover fly-out + pin
  // machinery — the panel is a MODE now, not an overlay over the sessions.
  // Starts on 'running' (the stored default's own default, plan Q1); once
  // settings hydrate the stored choice is adopted, but never over a tab the
  // user has already clicked this session.
  const [panelTab, setPanelTab] = useState<PanelTab>('running')
  const panelTabTouchedRef = useRef(false)
  const settingsLoaded = useSettingsStore((s) => s.isLoaded)
  const storedDefaultTab = useSettingsStore((s) => s.settings.sessionsPanelDefaultTab)
  useEffect(() => {
    if (settingsLoaded && !panelTabTouchedRef.current) setPanelTab(resolveDefaultPanelTab(storedDefaultTab))
  }, [settingsLoaded, storedDefaultTab])
  // Saved and Running change by a fade, as the compact view does (mockup v8:
  // "One fades out, then the other fades in"; 2.1.3-beta.33's VM review,
  // finding 8): the view on show fades out (data-swapping, styles.css) while
  // the switch already names the new one; then the other is mounted faded
  // and comes up on --m. At once under reduced motion, and where the
  // browser cannot say (no media query).
  const [viewSwapping, setViewSwapping] = useState(false)
  const [viewTarget, setViewTarget] = useState<PanelTab | null>(null)
  useEffect(() => {
    if (viewTarget === null) return
    const t = setTimeout(() => { setPanelTab(viewTarget); setViewTarget(null) }, DENSITY_SWAP_MS)
    return () => clearTimeout(t)
  }, [viewTarget])
  useEffect(() => {
    if (!viewSwapping || viewTarget !== null) return
    // Two frames: the faded view is painted once before it comes up.
    let id = requestAnimationFrame(() => { id = requestAnimationFrame(() => setViewSwapping(false)) })
    return () => cancelAnimationFrame(id)
  }, [viewSwapping, viewTarget])
  // What the switch shows: the view asked for, while the other still fades.
  const shownTab = viewTarget ?? panelTab
  const selectPanelTab = (tab: PanelTab) => {
    panelTabTouchedRef.current = true
    if (tab === shownTab) return
    // A view pressed for any other reason drops a request for the section
    // name's cursor that Saved has not come up for (New, Section sets it after
    // this, in the same press). An empty name opened by that request goes with
    // it: the input was never focused, so its blur would never close it.
    if (newSectionFocusWanted && !newSectionName.trim()) { setShowNewSectionInput(false); setNewSectionName('') }
    setNewSectionFocusWanted(false)
    if (typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setViewTarget(null); setViewSwapping(false); setPanelTab(tab)
    } else if (tab === panelTab) {
      // Back to the view that is still on show: it comes back up.
      setViewTarget(null); setViewSwapping(false)
    } else {
      setViewTarget(tab); setViewSwapping(true)
    }
  }
  // The cursor goes into the section name when New, Section asks for it, and
  // not whenever the input is drawn: it stays open, with its text, while
  // Running shows, and comes back with Saved, where the cursor belongs to the
  // tab the arrow key just moved to (so no autoFocus). Saved may not be drawn
  // yet when the item is pressed from Running (it fades in): the request waits
  // for the drawn view.
  useEffect(() => {
    if (!newSectionFocusWanted || panelTab !== 'saved') return
    newSectionInputRef.current?.focus()
    setNewSectionFocusWanted(false)
  }, [newSectionFocusWanted, panelTab])
  // #461: draggable width. Live width is component state (per-frame updates);
  // the settings write happens ONCE, on pointerup. The stored value is adopted
  // when settings hydrate — but never over a width the user is/was dragging
  // this session (same rule as the panel tab above).
  const storedSidebarWidth = useSettingsStore((s) => s.settings.sidebarWidth)
  const [sidebarWidth, setSidebarWidth] = useState(() => resolveSidebarWidth(storedSidebarWidth))
  const sidebarWidthTouchedRef = useRef(false)
  const [resizing, setResizing] = useState(false)
  useEffect(() => {
    if (settingsLoaded && !sidebarWidthTouchedRef.current) setSidebarWidth(resolveSidebarWidth(storedSidebarWidth))
  }, [settingsLoaded, storedSidebarWidth])
  // The width transition stays OFF until a frame after the stored width is
  // adopted — otherwise every launch with a non-default width visibly slides
  // 256px → stored. (Collapse keeps its animation from the next frame on.)
  const [widthAnimated, setWidthAnimated] = useState(false)
  useEffect(() => {
    if (!settingsLoaded) return
    const id = requestAnimationFrame(() => setWidthAnimated(true))
    return () => cancelAnimationFrame(id)
  }, [settingsLoaded])
  // Detach mid-drag listeners if the sidebar unmounts mid-drag
  // (the GitHubPanel resize pattern).
  const resizeCleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => () => resizeCleanupRef.current?.(), [])
  const startSidebarResize = (e: React.PointerEvent) => {
    e.preventDefault()
    resizeCleanupRef.current?.()
    setResizing(true)
    const startX = e.clientX
    const startW = sidebarWidth
    // The typography setting can put CSS `zoom` on this aside; clientX is
    // unzoomed viewport px while the width is zoomed units — divide, or the
    // edge outruns the cursor.
    const zoom = Number((sideType as Record<string, unknown>).zoom) || 1
    let latest = startW
    const onMove = (ev: PointerEvent) => {
      // Handle is on the sidebar's RIGHT edge: dragging right widens it.
      sidebarWidthTouchedRef.current = true
      latest = Math.max(SIDEBAR_WIDTH_MIN, Math.min(SIDEBAR_WIDTH_MAX, Math.round(startW + (ev.clientX - startX) / zoom)))
      setSidebarWidth(latest)
    }
    const prevCursor = document.body.style.cursor
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('blur', onUp)
      document.body.style.cursor = prevCursor
      resizeCleanupRef.current = null
      setResizing(false)
    }
    const onUp = () => {
      cleanup()
      // One settings write per drag, on release — and none for a bare click.
      if (latest !== startW) void useSettingsStore.getState().updateSettings({ sidebarWidth: latest })
    }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('blur', onUp)
    resizeCleanupRef.current = cleanup
  }
  // Roving tabIndex needs focus to FOLLOW arrow-key selection (APG tabs
  // pattern) — selection alone would leave focus on a tabIndex={-1} button.
  const savedTabRef = useRef<HTMLButtonElement | null>(null)
  const runningTabRef = useRef<HTMLButtonElement | null>(null)
  const selectPanelTabWithFocus = (tab: PanelTab) => {
    selectPanelTab(tab)
    ;(tab === 'saved' ? savedTabRef : runningTabRef).current?.focus()
  }
  // 2.1.3-beta.33 lane SB (mockup v8): one search for the view that shows,
  // in the control row. It dims what does not match (nothing moves) and is
  // there only while the list overflows or something is typed.
  const [searchQuery, setSearchQuery] = useState('')
  const savedListRef = useRef<HTMLDivElement | null>(null)
  // 2.1.3-beta.33 lane SB (mockup v8): the compact view, one persisted
  // setting; the panel fades, changes scale, fades back.
  const [sidebarCompact, flipCompact] = useSidebarCompact()
  const { density, swapping } = useDensitySwap(sidebarCompact)
  // The right-click menu of the sidebar's empty space and its icon rail
  // (6): Compact view alone (a row, a card and a group keep their own menu).
  const [sideMenu, setSideMenu] = useState<MenuAt | null>(null)
  const onSideContextMenu = (e: React.MouseEvent) => {
    if (e.defaultPrevented) return
    const t = e.target as HTMLElement
    if (t.closest?.('input, textarea, [contenteditable="true"]')) return
    e.preventDefault()
    setSideMenu({ x: e.clientX, y: e.clientY, from: e.currentTarget })
  }
  const sideMenuEl = sideMenu
    ? <ItemMenu label="Sidebar" items={sidebarMenu(sidebarCompact, flipCompact)} at={sideMenu} onClose={() => setSideMenu(null)} testId="sidebar-menu" />
    : null
  // A Running group's header menu (mockup v8, headMenu): Rename, Close, and
  // Compact view. "Ungrouped" has none, and the sidebar's own menu answers.
  const [runningGroupMenu, setRunningGroupMenu] = useState<{ at: MenuAt; groupId: string; name: string; sessionIds: string[] } | null>(null)
  const openRunningGroupMenu = (e: React.MouseEvent, group: ConfigGroup, groupSessions: Session[]) => {
    e.preventDefault()
    setRunningGroupMenu({ at: { x: e.clientX, y: e.clientY, from: e.currentTarget }, groupId: group.id, name: group.name, sessionIds: groupSessions.map((x) => x.id) })
  }
  const runningListRef = useRef<HTMLDivElement | null>(null)
  // The entry the search went to: lit for a moment, as v8's [data-found].
  const [foundConfigId, setFoundConfigId] = useState<string | null>(null)
  const foundTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (foundTimer.current) clearTimeout(foundTimer.current) }, [])
  // Live-session counts per config: the row/Quick Start pills and the
  // delete guard read these; launch-all skips anything counted (bring-up).
  // `sessions` already excludes the Ask session.
  const runningCounts = useMemo(() => runningConfigCounts(sessions), [sessions])
  // 2.1.3-beta.33 lane SB (mockup v8's row states, review finding 7): a row
  // says when its last start ended with nothing started, and is lit with a
  // line while a session of it is on its way.
  const tabLinks = useTabLinkStore((s) => s.links)
  const failedConfigIds = useMemo(() => failedStartConfigIds(sessions, runningCounts), [sessions, runningCounts])
  const startingIds = useMemo(() => startingConfigIds(sessions, tabLinks), [sessions, tabLinks])
  // Per-session instance ordinal (#454), same input array as the counts so the
  // two always agree. Only same-config 2+ instances get a number.
  const sessionOrdinals = useMemo(() => sessionInstanceOrdinals(sessions), [sessions])
  // SSH Persistent (Phase 3): the ids that are live RIGHT NOW. Left running
  // must never offer an entry whose session is already open — resuming reuses
  // the id, so it would collide with a running tile. Over ALL sessions (the Ask
  // session included): "is this id taken?" is not a per-view question.
  const liveSessionIds = useMemo(() => allSessions.map((s) => s.id), [allSessions])
  // The config row being dragged, and the list (scope key) it
  // was picked up from. A drop counts only inside that same list.
  const [configDrag, setConfigDrag] = useState<{ id: string; scope: string } | null>(null)
  // The drop line, on the row the pointer is over (see DropMark).
  const [configDropMark, setConfigDropMark] = useState<DropMark | null>(null)
  // The session card being dragged, and the list (scope key) it
  // was picked up from. A drop counts only inside that same list.
  const [sessionDrag, setSessionDrag] = useState<{ id: string; scope: string } | null>(null)
  const [sessionDropMark, setSessionDropMark] = useState<DropMark | null>(null)
  // 2.1.3-beta.37 lane DR37: the group being dragged by its header, and the
  // list of groups (scope key) it was picked up from; its drop line; and the
  // group a drop or Alt+Up/Down just moved, while it settles in.
  const [groupDrag, setGroupDrag] = useState<{ id: string; scope: string } | null>(null)
  const [groupDropMark, setGroupDropMark] = useState<DropMark | null>(null)
  const [settledGroupId, setSettledGroupId] = useState<string | null>(null)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (settleTimer.current) clearTimeout(settleTimer.current) }, [])
  const [selectedSessionIds, setSelectedSessionIds] = useState<Set<string>>(new Set())
  // The keyboard ring is a CARD, not a place in a list. The list
  // it walks (the cards on screen) changes under it: a launch into a group
  // drawn above, a collapse, a mouse drag. A number would then sit on another
  // card, and Delete closes the card it sits on.
  const [focusedSessionId, setFocusedSessionId] = useState<string | null>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)
  const sessionRenameRef = useRef<HTMLInputElement>(null)
  const sectionRenameRef = useRef<HTMLInputElement>(null)
  // The menu's DOM unmounts with the Saved body (tab switch, rail collapse) —
  // both reachable keyboard-only, where no outside mousedown fires. Without
  // this the state latches and the menu reappears unrequested (#483 review).
  // The New button is in both views (mockup v8): a change of view closes its
  // menu, and clears the search, which belongs to the view that showed. It
  // runs when the view is PRESSED (shownTab), not when the drawn one swaps
  // 170 ms later: a menu opened in between is the user's, and was closed
  // under the click (the first CI run of the fade out, paste-e2e on macOS).
  useEffect(() => {
    setNewMenuAt(null)
    setSearchQuery('')
  }, [shownTab, collapsed])
  // Read current collapse state inside the stable ([]) keydown effect below.
  const collapsedRef = useRef(collapsed)
  collapsedRef.current = collapsed

  // Mid-session account switch (respawn + resume) for the session context menu.
  // Gated on having 2+ profiles. The hook is bound to whichever
  // session currently has its context menu open; it reads the live session and
  // no-ops when the chosen account equals the current one.
  const accountProfiles = useAccountProfilesStore((s) => s.profiles)
  // A session with no EXPLICIT account profile runs on the default/global home,
  // which is the primary account — so its web session and artifacts belong to the
  // primary. Without this fallback the account context-menu items vanished on a
  // fresh install (the common case: default account, no profile assigned), which
  // is exactly when a user first needs them. #269.
  const primaryProfileId = accountProfiles.find((p) => p.isPrimary)?.id
  const accountAliases = useSettingsStore((s) => s.settings.accountAliases)
  const menuSession = sessionContextMenu ? sessions.find((s) => s.id === sessionContextMenu.sessionId) ?? null : null
  // P3.6 (row 22): the menu's Switch Account lists the session provider's
  // accounts, as the strip's pill does (utils/switchAccountItems).
  const accountsSnapshot = useProviderAccountsStore((s) => s.snapshot)
  // P4.6 (row 58): a Codex account's chatgpt.com status, for the menu's item.
  const codexWebByAccount = useCodexWebStore((s) => s.byAccount)
  // 2.1.3-beta.20 section 5 (frame 3): a tab through the session helper
  // switches too, its list marking each account's sign-in on its machine.
  const menuHelper = useHelperTabHost(menuSession)
  const cliMachines = useCliSignInMachines()
  const menuSwitchItems = switchAccountItems(menuSession, { profiles: accountProfiles, aliases: accountAliases, snapshot: accountsSnapshot }, menuHelper.host)
  const canSwitchAccount = canSwitchAccountForSession({ provider: menuSession?.provider, isSsh: !!menuSession?.sshConfig, viaHelper: menuHelper.viaHelper, shellOnly: !!menuSession?.shellOnly, profileCount: accountProfiles.length, providerAccountCount: menuSwitchItems.length })
  const switchMenuAccount = useSwitchAccount(menuSession)

  // Inject attention styles on mount
  useEffect(() => {
    injectAttentionStyles()
  }, [])

  // Update availability + install moved to the global runtime footer
  // (BottomBar) in UAT R2. The big green sidebar toast was removed; the
  // footer Update pill is now the single update affordance.

  // New config shortcut (configurable)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Suppressed while onboarding overlays the shell — Ctrl+T here would
      // open the New Config dialog invisibly underneath it.
      if (deriveOnboarding(useAppMetaStore.getState().meta, {}).due) return
      // And while the Codex introduction covers it (WP2 commit 6f).
      if (useHelloCodexStore.getState().open !== null) return
      const sc = useSettingsStore.getState().settings.keyboardShortcuts || DEFAULT_SHORTCUTS
      if (matchesShortcut(e, sc.newConfig)) {
        e.preventDefault()
        setShowNewDialog(true)
      }
      // Rename (F2) edits the ACTIVE session here in the Active Sessions list —
      // only while the sidebar is visible ("if it's in focus"). Preferred over
      // the tab editor. Falls back to the default binding for pre-existing
      // shortcut maps. Reads live state (stable [] effect).
      if (matchesShortcut(e, sc.renameSession || DEFAULT_SHORTCUTS.renameSession)) {
        if (collapsedRef.current) return
        const st = useSessionStore.getState()
        const id = st.activeSessionId
        if (!id) return
        e.preventDefault()
        const s = st.sessions.find((x) => x.id === id)
        setRenamingSessionId(id)
        setSessionRenameValue(s?.customName?.trim() || s?.label || '')
        setSessionContextMenu(null)
        setTimeout(() => sessionRenameRef.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const handleCreateConfig = async (data: Omit<TerminalConfig, 'id'>, password?: string, sudoPassword?: string, argSecret?: string, launchAck?: ConfigEditorLaunchAck) => {
    const config: TerminalConfig = { ...data, id: generateId() }
    addConfig(config)
    // Same stamps as the guided first-config path (App.tsx): without them the
    // FirstRunCard re-appears if the user later deletes all configs, and the
    // tips system never learns the feature was used.
    useAppMetaStore.getState().update({ hasCreatedFirstConfig: true })
    trackUsage('sessions.create-config')
    // Save credentials to the encrypted store (main process handles decryption at spawn time)
    // after the config, by the one helper: a value the keychain did not take puts its flag back and is told.
    const notSaved = await saveConfigSecrets(config.id, { password, sudoPassword, argSecret })
    setShowNewDialog(false)
    const sessionId = launchFromConfig(useConfigStore.getState().configs.find((c) => c.id === config.id) ?? config)
    if (notSaved.length) tellSecretsNotSaved(sessionId)
    // The editor's ticked "confirm sign-in"
    // covers exactly this launch, never a later one (launchAckStore).
    if (sessionId && launchAck) grantLaunchAcknowledgement(sessionId, launchAck.accountId)
  }

  const handleEditConfig = async (data: Omit<TerminalConfig, 'id'>, password?: string, sudoPassword?: string, argSecret?: string) => {
    if (!editingConfig) return
    const had = secretFlagsKept(editingConfig, data)
    updateConfig(editingConfig.id, data)
    sessions.forEach((s) => {
      if (s.configId === editingConfig.id) {
        updateSession(s.id, { color: data.color, label: data.label })
      }
    })
    // Save credentials to the encrypted store (main process handles decryption at spawn time)
    const notSaved = await saveConfigSecrets(editingConfig.id, { password, sudoPassword, argSecret }, had)
    if (notSaved.length) tellSecretsNotSaved(tabToTell(editingConfig.id, useSessionStore.getState().activeSessionId, useSessionStore.getState().sessions))
    setEditingConfig(null)
  }

  /** The one chokepoint for opening the config editor (#54 guard). An SSH config
   *  with a live or left-running session gets the warn-and-advise dialog first;
   *  everything else opens the editor straight away. Every "edit this config"
   *  entry point routes through here so the guard cannot be bypassed by one. */
  const requestEditConfig = (config: TerminalConfig) => {
    if (unavailableAssistantOf(config) !== undefined) return // its editor cannot show what it holds; its menu renames it
    const { needsGuard } = configEditGuardState(config, runningCounts.get(config.id) ?? 0, detachedEntries)
    if (needsGuard) setEditGuardConfig(config)
    else setEditingConfig(config)
  }
  // 2.1.3-beta.38 (the remote cutover): a tab's Edit config (its Runtime
  // or its saved password, lib/routeStateToast.ts) opens its editor through
  // this same door, the guard first. Held in a ref, so the listener reads
  // the latest door.
  const editDoor = useRef(requestEditConfig)
  editDoor.current = requestEditConfig
  useEffect(() => {
    const onEdit = (e: Event) => {
      const id = ((e as CustomEvent).detail as { configId?: unknown } | undefined)?.configId
      const config = typeof id === 'string' ? useConfigStore.getState().configs.find((c) => c.id === id) : undefined
      if (config) editDoor.current(config)
    }
    window.addEventListener(EDIT_CONFIG_EVENT, onEdit)
    return () => window.removeEventListener(EDIT_CONFIG_EVENT, onEdit)
  }, [])

  const handleDeleteConfig = async (configId: string) => {
    removeConfig(configId)
    await window.electronAPI.credentials.delete(configId)
    // The sudo password and the Terminal-only secret argument live under their
    // own keys; without these they stay orphaned in the OS keychain forever
    // (pre-2.1.0-beta.5 bug).
    await window.electronAPI.credentials.delete(configId + '_sudo')
    await window.electronAPI.credentials.delete(configId + '_argsecret')
    // The config's own command buttons go with it, and so do their secrets
    // (ADR-018: "config delete sweeps its buttons' secrets") -- otherwise they
    // linger as rows "a deleted config" with ciphertext nothing can ever use.
    // A Selected configs button only loses it from its list (2.1.3-beta.38):
    // it stays in its other configs, and so does its secret. The buttons are
    // already gone from the store when their secrets are deleted, so one
    // delete that fails must not skip the rest: nothing is left that could
    // delete a skipped secret later.
    // Each key a button holds goes, its named secrets' too (2.1.3-beta.38).
    for (const cmd of useCommandStore.getState().forgetConfig(configId)) {
      for (const key of commandSecretKeys(cmd)) {
        try {
          await window.electronAPI.credentials.delete(key)
        } catch (err) {
          console.warn('[Sidebar] a deleted config\'s button secret was not removed:', key, err)
        }
      }
    }
  }

  /** Returns the new session's id ('' when the launch was blocked). */
  const launchFromConfig = (config: TerminalConfig): string => {
    const sessionId = launchConfig(config)
    // The missed-copy guard: a launch from the SAVED tab used to switch the
    // main view to the new terminal while leaving the panel on Saved, so the
    // tile the user had just made was on a list they were not looking at —
    // and the usual next move was to press Start again. Follow the session.
    // A no-op for the surfaces that already live on Running (Quick Start).
    selectPanelTab('running')
    onViewChange('sessions')
    return sessionId
  }

  // ── Allow Multi Spawn (phase 4) ─────────────────────────────────────────
  // ONE select mode and ONE selection for the whole panel: the Saved toolbar's
  // toggle and Quick Start's Select button flip the same switch, so a launch
  // set can be assembled from either list without losing what is already
  // ticked when the user changes tab.
  const [selectMode, setSelectMode] = useState(false)
  const [selectedConfigIds, setSelectedConfigIds] = useState<Set<string>>(new Set())
  // What Start N would start (review finding 1): the ticked entries that can
  // start. An entry whose provider is off has no tick box, and one that
  // became off or one-at-a-time-blocked while the selection sat there is not
  // counted, so the button never promises more than the launch does.
  const launchGate = useLaunchGateSettings()
  const pickedIds = useMemo(() => new Set(
    configs
      .filter((c) => selectedConfigIds.has(c.id) && !isConfigLaunchBlocked(c, launchGate) && !isMultiSpawnLaunchBlocked(c, runningCounts.get(c.id) ?? 0))
      .map((c) => c.id),
  ), [configs, selectedConfigIds, launchGate, runningCounts])
  // The needs-Multi-Spawn popover: at most one open, owned here (like the
  // context menus) so it is positioned `fixed` OUTSIDE the two scrollers.
  const [multiSpawnPrompt, setMultiSpawnPrompt] = useState<
    { configId: string; kind: 'launch' | 'select'; anchor: PopoverAnchor } | null
  >(null)
  const promptCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelPromptClose = () => {
    if (promptCloseTimer.current) { clearTimeout(promptCloseTimer.current); promptCloseTimer.current = null }
  }
  const closeMultiSpawnPrompt = () => { cancelPromptClose(); setMultiSpawnPrompt(null) }
  const showMultiSpawnPrompt = (configId: string, kind: 'launch' | 'select', el: HTMLElement) => {
    cancelPromptClose()
    const r = el.getBoundingClientRect()
    setMultiSpawnPrompt({ configId, kind, anchor: { top: r.top, right: r.right, bottom: r.bottom } })
  }
  // Grace period so the pointer can travel from the blocked control into the
  // popover (which cancels this) without it vanishing en route.
  const hideMultiSpawnPromptSoon = () => {
    cancelPromptClose()
    promptCloseTimer.current = setTimeout(() => setMultiSpawnPrompt(null), 180)
  }
  useEffect(() => () => cancelPromptClose(), [])

  /** ×N: launch exactly `n` fresh copies, sequentially, through the ONE launch
   *  path — so each gets a fresh id and the tab follows to Running. */
  const launchCopies = async (config: TerminalConfig, n: number) => {
    for (let i = 0; i < resolveMultiSpawnCount(n); i++) await launchFromConfig(config)
  }

  /** Persist the ×N control's stepped copy count on the config. */
  const setSpawnCount = (config: TerminalConfig, n: number) => {
    updateConfig(config.id, { multiSpawnCount: resolveMultiSpawnCount(n) })
  }

  /** The popover's way out on a LAUNCH surface: set the flag, persist it, and
   *  launch — passing the patched config so the launch action's own backstop
   *  sees the new value rather than this render's stale copy. */
  const enableMultiSpawnAndLaunch = async (config: TerminalConfig) => {
    updateConfig(config.id, { allowMultiSpawn: true })
    closeMultiSpawnPrompt()
    await launchFromConfig({ ...config, allowMultiSpawn: true })
  }

  /** The popover's way out in SELECT mode: the lock becomes a tick box — and
   *  it arrives ticked, because including this config is why the button was
   *  pressed. */
  const enableMultiSpawnForSelect = (config: TerminalConfig) => {
    updateConfig(config.id, { allowMultiSpawn: true })
    closeMultiSpawnPrompt()
    setSelectedConfigIds((prev) => new Set(prev).add(config.id))
  }

  const toggleSelectMode = () => {
    closeMultiSpawnPrompt()
    setSelectMode((on) => {
      if (on) setSelectedConfigIds(new Set())
      return !on
    })
  }

  const toggleConfigSelected = (configId: string) => {
    setSelectedConfigIds((prev) => {
      const next = new Set(prev)
      if (next.has(configId)) next.delete(configId)
      else next.add(configId)
      return next
    })
  }

  const exitSelectMode = () => {
    closeMultiSpawnPrompt()
    setSelectMode(false)
    setSelectedConfigIds(new Set())
  }

  /** Run all: one fresh session per selected config, then out of select mode.
   *  Anything that became one-at-a-time-blocked, or whose provider went off,
   *  while the selection sat there is dropped (pickedIds) rather than silently
   *  refused by the backstop. */
  const launchSelection = async () => {
    const chosen = configs.filter((c) => pickedIds.has(c.id))
    exitSelectMode()
    for (const config of chosen) await launchFromConfig(config)
  }

  const launchGroup = async (groupId: string) => {
    // Running configs are skipped (launchableInGroup): launch-all is bring-up
    // — it fills in what is missing and never silently doubles what runs.
    for (const config of launchableInGroup(configs, groupId, runningCounts)) {
      await launchFromConfig(config)
    }
  }

  const handleConfigContextMenu = (e: React.MouseEvent, configId: string, quick?: boolean) => {
    e.preventDefault()
    setContextMenuConfig({ configId, at: { x: e.clientX, y: e.clientY, from: e.currentTarget }, quick })
  }
  const openConfigMenu = (button: HTMLElement, configId: string, quick?: boolean) => setContextMenuConfig({ configId, at: button, quick })
  const nameInConfigMenu = (naming: 'group' | 'section' | 'rename' | null) => setContextMenuConfig((m) => (m ? { ...m, naming } : m))

  const handleMoveToGroup = (configId: string, groupId: string | undefined) => {
    moveConfigToGroup(configId, groupId)
    setContextMenuConfig(null)
  }

  const handleCreateGroupAndMove = (configId: string, name: string) => {
    if (!name.trim()) return
    const id = generateId()
    addGroup({ id, name: name.trim() })
    moveConfigToGroup(configId, id)
    setContextMenuConfig(null)
  }

  const handleStartRename = (groupId: string, currentName: string) => {
    setRenamingGroupId(groupId)
    setRenameValue(currentName)
    setTimeout(() => renameInputRef.current?.focus(), 0)
  }

  const handleFinishRename = () => {
    if (renamingGroupId && renameValue.trim()) {
      renameGroup(renamingGroupId, renameValue.trim())
    }
    setRenamingGroupId(null)
    setRenameValue('')
  }

  const handleStartSessionRename = (sessionId: string, currentLabel: string) => {
    setRenamingSessionId(sessionId)
    setSessionRenameValue(currentLabel)
    setSessionContextMenu(null)
    setTimeout(() => sessionRenameRef.current?.focus(), 0)
  }

  const handleFinishSessionRename = () => {
    if (renamingSessionId) {
      // Decoupled per-session "work name": renameSession writes customName ONLY
      // (never the Saved Config's label — that coupling was the confusion) AND
      // persists the name into the logs/history DB. Blank clears the override
      // -> tab reverts to `label`.
      useSessionStore.getState().renameSession(renamingSessionId, sessionRenameValue)
    }
    setRenamingSessionId(null)
    setSessionRenameValue('')
  }

  const handleStartSectionRename = (sectionId: string, currentName: string) => {
    setRenamingSectionId(sectionId)
    setSectionRenameValue(currentName)
    setTimeout(() => sectionRenameRef.current?.focus(), 0)
  }

  const handleFinishSectionRename = () => {
    if (renamingSectionId && sectionRenameValue.trim()) {
      renameSection(renamingSectionId, sectionRenameValue.trim())
    }
    setRenamingSectionId(null)
    setSectionRenameValue('')
  }

  const handleGroupContextMenu = (e: React.MouseEvent, groupId: string) => {
    e.preventDefault()
    setGroupContextMenu({ groupId, at: { x: e.clientX, y: e.clientY, from: e.currentTarget } })
  }

  const handleMoveGroupToSection = (groupId: string, sectionId: string | undefined) => {
    moveGroupToSection(groupId, sectionId)
    setGroupContextMenu(null)
  }

  const handleCreateSectionAndMoveGroup = (groupId: string, name: string) => {
    if (!name.trim()) return
    const id = generateId()
    addSection({ id, name: name.trim() })
    moveGroupToSection(groupId, id)
    setGroupContextMenu(null)
  }

  const handleMoveConfigToSection = (configId: string, sectionId: string | undefined) => {
    moveConfigToSection(configId, sectionId)
    setContextMenuConfig(null)
  }

  const handleCreateSectionAndMoveConfig = (configId: string, name: string) => {
    if (!name.trim()) return
    const id = generateId()
    addSection({ id, name: name.trim() })
    moveConfigToSection(configId, id)
    setContextMenuConfig(null)
  }

  const launchSection = async (sectionId: string) => {
    // Running configs skipped for the same reason as launchGroup: bring-up
    // fills in what is missing, never silently doubles what runs.
    for (const config of launchableInSection(configs, groups, sectionId, runningCounts)) {
      await launchFromConfig(config)
    }
  }

  const handleCreateSection = () => {
    if (!newSectionName.trim()) return
    const id = generateId()
    addSection({ id, name: newSectionName.trim() })
    setNewSectionName('')
    setShowNewSectionInput(false)
  }

  // Multi-select session handlers
  const handleSessionClick = (sessionId: string, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      setSelectedSessionIds(prev => {
        const next = new Set(prev)
        if (next.has(sessionId)) next.delete(sessionId)
        else next.add(sessionId)
        return next
      })
    } else {
      setSelectedSessionIds(new Set())
      setActiveSession(sessionId)
      onViewChange('sessions')
    }
  }
  const handleBulkClose = () => {
    closeSessionBatch(selectedSessionIds)
    setSelectedSessionIds(new Set())
  }

  // 2.1.3-beta.33 lane SB (mockup v8): the search is the control row's, for
  // the view that shows. It is there only while that list holds more than the
  // panel can show (a live measure of the list, never a count of its rows),
  // or while something is typed; it dims what does not match, so nothing
  // moves (it used to filter Saved's rows out).
  const theme = useResolvedTheme()
  const hostMachines = useHostAccountsStore((s) => s.machines)
  // Told by the list that shows (ListEdges), which reads it for its chevrons.
  const [listOverflowing, setListOverflowing] = useState(false)
  const searchOn = !collapsed && (listOverflowing || searchQuery !== '')
  const dimmed = (name: string): boolean => !!searchQuery && !matchesName(name, searchQuery)
  /** Where an entry or a session runs, as its card says it: "Local", or the
   *  machine's own name (else its host). */
  const machineNameOf = (x: { remoteDid?: string; sshConfig?: TerminalConfig['sshConfig'] }): string => {
    if (!x.sshConfig) return 'Local'
    const m = sessionMachine(x, hostMachines)
    return m ? machineLabel(m) : x.sshConfig.host
  }
  const colourOf = (x: { identityColorKey?: TerminalConfig['identityColorKey']; color?: string }): string =>
    resolveIdentityColor(x.identityColorKey ?? bucketLegacyColorToKey(x.color ?? ''), theme)

  // Organize configs by section -> group hierarchy
  const getConfigEffectiveSection = (config: TerminalConfig): string | undefined => {
    if (config.groupId) {
      const group = groups.find((g) => g.id === config.groupId)
      return group?.sectionId
    }
    return config.sectionId
  }

  const sectionData = sections.map((section) => {
    const sectionGroups = groups
      .filter((g) => g.sectionId === section.id)
      .map((group) => ({
        group,
        configs: configs.filter((c) => c.groupId === group.id)
      }))
      .filter((g) => g.configs.length > 0)
    const looseConfigs = configs.filter(
      (c) => !c.groupId && c.sectionId === section.id
    )
    return { section, groups: sectionGroups, looseConfigs }
  }).filter((s) => s.groups.length > 0 || s.looseConfigs.length > 0)

  const unsectionedGroups = groups
    .filter((g) => !g.sectionId || !sections.some((s) => s.id === g.sectionId))
    .map((group) => ({
      group,
      configs: configs.filter((c) => c.groupId === group.id)
    }))
    .filter((g) => g.configs.length > 0)

  const unsectionedUngroupedConfigs = configs.filter(
    (c) => (!c.groupId || !groups.some((g) => g.id === c.groupId)) &&
           (!c.sectionId || !sections.some((s) => s.id === c.sectionId))
  )
  // Phase 6: the loose tail is DIVIDED AND HEADED, but only when something
  // organised sits above it — a sidebar of nothing but loose configs needs
  // neither a rule nor the word "Ungrouped" to explain itself.
  const showUngroupedConfigsHeader =
    unsectionedUngroupedConfigs.length > 0 && (sectionData.length > 0 || unsectionedGroups.length > 0)

  // Each list the Saved tab draws is one drag scope, built from
  // the same values the list below renders: a config's scope is the list it is
  // drawn in, so a config whose group id names a removed group moves with the
  // loose configs, where it is drawn. While the search box filters, a scope
  // holds the rows it shows, and a row the search hides keeps its index.
  const configScopes = scopeIndex([
    ...sectionData.flatMap(({ section, groups: sectionGroups, looseConfigs }) => [
      ...sectionGroups.map(({ group, configs: groupConfigs }) => [`group:${group.id}`, groupConfigs.map((c) => c.id)] as const),
      [`section:${section.id}`, looseConfigs.map((c) => c.id)] as const,
    ]),
    ...unsectionedGroups.map(({ group, configs: groupConfigs }) => [`group:${group.id}`, groupConfigs.map((c) => c.id)] as const),
    ['loose', unsectionedUngroupedConfigs.map((c) => c.id)] as const,
  ])

  // Session organization mirrors config hierarchy
  const getSessionGroup = (session: Session): string | undefined => {
    if (!session.configId) return undefined
    const config = configs.find((c) => c.id === session.configId)
    return config?.groupId
  }

  const getSessionEffectiveSection = (session: Session): string | undefined => {
    if (!session.configId) return undefined
    const config = configs.find((c) => c.id === session.configId)
    if (!config) return undefined
    return getConfigEffectiveSection(config)
  }

  const sessionSectionData = sections.map((section) => {
    const sectionGroups = groups
      .filter((g) => g.sectionId === section.id)
      .map((group) => ({
        group,
        sessions: sessions.filter((s) => getSessionGroup(s) === group.id)
      }))
      .filter((g) => g.sessions.length > 0)
    const looseSessions = sessions.filter((s) => {
      const gid = getSessionGroup(s)
      if (gid) return false
      return getSessionEffectiveSection(s) === section.id
    })
    return { section, groups: sectionGroups, looseSessions }
  }).filter((s) => s.groups.length > 0 || s.looseSessions.length > 0)

  const unsectionedSessionGroups = groups
    .filter((g) => !g.sectionId || !sections.some((s) => s.id === g.sectionId))
    .map((group) => ({
      group,
      sessions: sessions.filter((s) => getSessionGroup(s) === group.id)
    }))
    .filter((g) => g.sessions.length > 0)

  const unsectionedUngroupedSessions = sessions.filter((s) => {
    const gid = getSessionGroup(s)
    const sid = getSessionEffectiveSection(s)
    return (!gid || !groups.some((g) => g.id === gid)) &&
           (!sid || !sections.some((sec) => sec.id === sid))
  })

  // Each list the Running tab draws is one drag scope, built
  // from the same values the list below renders, so a session's scope is the
  // list it is drawn in (its config's group, its section's loose list, or the
  // loose list), never a group its stored ids name but it is not drawn in.
  const sessionScopes = scopeIndex([
    ...sessionSectionData.flatMap(({ section, groups: sectionGroups, looseSessions }) => [
      ...sectionGroups.map(({ group, sessions: groupSessions }) => [`group:${group.id}`, groupSessions.map((s) => s.id)] as const),
      [`section:${section.id}`, looseSessions.map((s) => s.id)] as const,
    ]),
    ...unsectionedSessionGroups.map(({ group, sessions: groupSessions }) => [`group:${group.id}`, groupSessions.map((s) => s.id)] as const),
    ['loose', unsectionedUngroupedSessions.map((s) => s.id)] as const,
  ])

  // 2.1.3-beta.37 lane DR37: the lists of GROUPS each tab draws, each one drag
  // scope: the groups of one section, and the groups in no section (a group
  // whose section is gone is drawn there, so it moves there). Built from the
  // same values the lists below render, so only a group drawn in a list is in
  // it. The two tabs draw overlapping sets (Running only the groups with a
  // session), so a move is made on the one group array as a move of the
  // dragged group alone (configStore.reorderGroups): a group one tab does not
  // draw keeps its place beside every other, and a move in either tab is the
  // same move in both, and in the tab bar (lib/sessionOrder.ts).
  const savedGroupScopes = scopeIndex([
    ...sectionData.map(({ section, groups: sectionGroups }) => [`groups:section:${section.id}`, sectionGroups.map(({ group }) => group.id)] as const),
    ['groups:none', unsectionedGroups.map(({ group }) => group.id)] as const,
  ])
  const runningGroupScopes = scopeIndex([
    ...sessionSectionData.map(({ section, groups: sectionGroups }) => [`groups:section:${section.id}`, sectionGroups.map(({ group }) => group.id)] as const),
    ['groups:none', unsectionedSessionGroups.map(({ group }) => group.id)] as const,
  ])
  const groupScopes = panelTab === 'saved' ? savedGroupScopes : runningGroupScopes

  // #363: a loose list gets its "Ungrouped" header (and so can be collapsed)
  // only when a group or section sits above it. The list below and the visible
  // order next both read these two, so they cannot disagree.
  const sectionLooseHeaded = (groupCount: number, looseCount: number) => groupCount > 0 && looseCount > 0
  const unsectionedLooseHeaded =
    unsectionedUngroupedSessions.length > 0 && (sessionSectionData.length > 0 || unsectionedSessionGroups.length > 0)
  // The cards in the order the Running tab draws them, with the
  // collapsed lists left out. The arrow keys walk THIS order (they walked the
  // store's flat array, which is not the order on screen once groups
  // interleave), and Enter, Delete and Alt+Up/Down act on the card it names.
  const visibleSessions: Session[] = [
    ...sessionSectionData.flatMap(({ section, groups: sectionGroups, looseSessions }) => sessionSectionCollapsed[section.id] ? [] : [
      ...sectionGroups.flatMap(({ group, sessions: groupSessions }) => (sessionGroupCollapsed[group.id] ? [] : groupSessions)),
      ...(sectionLooseHeaded(sectionGroups.length, looseSessions.length) && ungroupedSessionsCollapsed[section.id] ? [] : looseSessions),
    ]),
    ...unsectionedSessionGroups.flatMap(({ group, sessions: groupSessions }) => (sessionGroupCollapsed[group.id] ? [] : groupSessions)),
    ...(unsectionedLooseHeaded && ungroupedSessionsCollapsed[''] ? [] : unsectionedUngroupedSessions),
  ]
  const visibleSessionIndex = new Map(visibleSessions.map((s, i) => [s.id, i]))
  // The ringed card, when it is on screen: a ring on a card a collapse hides,
  // or one that was closed, has nothing to act on and nothing to draw (the
  // ring comes back with the card if its list is expanded again).
  const ringedSessionId = focusedSessionId !== null && visibleSessionIndex.has(focusedSessionId) ? focusedSessionId : null

  // The search's names for the view that shows, in the order the view draws
  // them: Saved's entries (sections, groups, then the loose ones), or the
  // running sessions (lib/sessionOrder, the order the tabs follow too).
  const savedDrawOrder: TerminalConfig[] = [
    ...sectionData.flatMap(({ groups: sg, looseConfigs }) => [...sg.flatMap((g) => g.configs), ...looseConfigs]),
    ...unsectionedGroups.flatMap((g) => g.configs),
    ...unsectionedUngroupedConfigs,
  ]
  // Built only while the search can use them (it is on and something is
  // typed), and again only when the lists or what they are drawn from
  // change: this component draws on every session tick, and the names, the
  // machines and the colours of every entry are no work to repeat there.
  const searchWanted = searchOn && searchQuery !== ''
  const searchItems: SearchItem[] = useMemo(() => {
    if (!searchWanted) return NO_SEARCH_ITEMS
    return panelTab === 'saved'
      ? savedDrawOrder.map((c) => ({ id: c.id, name: c.label, machine: machineNameOf(c), colour: colourOf(c) }))
      : sidebarSessionOrder(sessions, { configs, groups, sections }).map((s) => ({
          id: s.id, name: s.customName?.trim() || s.label, machine: machineNameOf(s), colour: colourOf(s),
        }))
    // savedDrawOrder, machineNameOf and colourOf are rebuilt each draw from
    // exactly these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchWanted, panelTab, configs, sessions, groups, sections, theme, hostMachines])
  /** Bring an element of a list into view once the list has drawn it: its nearest edge, at once. The lists draw no
   *  scrollbar, so a card a key has ringed or moved must not be left out of sight (the styles keep it clear of a chevron). */
  const bringIntoView = (list: HTMLElement | null, selector: string, focus: boolean) => {
    setTimeout(() => {
      const el = list?.querySelector<HTMLElement>(selector)
      if (!el) return
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      if (focus) el.focus?.({ preventScroll: true })
    }, 0)
  }
  /** The ring goes to a card (or to none), and the card comes into sight. */
  const ringTo = (id: string | null) => {
    setFocusedSessionId(id)
    if (id !== null) bringIntoView(runningListRef.current, `[data-session-id="${id}"]`, false)
  }
  /** The search goes to one: in Saved the entry comes into view, lit for a
   *  moment, with the focus on it; in Running its session opens. A folded
   *  list that holds it unfolds first. */
  const goToSearchItem = (item: SearchItem) => {
    if (panelTab === 'saved') {
      const c = configs.find((x) => x.id === item.id)
      if (!c) return
      const g = c.groupId ? groups.find((x) => x.id === c.groupId) : undefined
      if (g?.collapsed) toggleGroupCollapsed(g.id)
      const secId = getConfigEffectiveSection(c)
      const sec = secId ? sections.find((x) => x.id === secId) : undefined
      if (sec?.collapsed) toggleSectionCollapsed(sec.id)
      if (!g && !sec && ungroupedConfigsCollapsed) setUngroupedConfigsCollapsed(false)
      setFoundConfigId(c.id)
      if (foundTimer.current) clearTimeout(foundTimer.current)
      foundTimer.current = setTimeout(() => setFoundConfigId(null), 2600)
      bringIntoView(savedListRef.current, `[data-config-id="${c.id}"]`, true)
      return
    }
    const s = sessions.find((x) => x.id === item.id)
    if (!s) return
    const gid = getSessionGroup(s)
    if (gid && sessionGroupCollapsed[gid]) setSessionGroupCollapsed((p) => ({ ...p, [gid]: false }))
    const sid = getSessionEffectiveSection(s)
    if (sid && sessionSectionCollapsed[sid]) setSessionSectionCollapsed((p) => ({ ...p, [sid]: false }))
    const looseKey = !gid || !groups.some((g) => g.id === gid) ? (sid && sections.some((x) => x.id === sid) ? sid : '') : null
    if (looseKey !== null && ungroupedSessionsCollapsed[looseKey]) setUngroupedSessionsCollapsed((p) => ({ ...p, [looseKey]: false }))
    setActiveSession(s.id)
    ringTo(s.id)
    onViewChange('sessions')
  }

  // Collapsed mode: just show the icon rail
  if (collapsed) {
    return (
      <aside
        className="side w-12 flex flex-col border-r border-surface0 shrink-0 select-none titlebar-no-drag transition-[width] duration-200"
        style={{ background: 'var(--surface-panel)', boxShadow: 'var(--shadow-panel), var(--highlight-inset)', ...sideType }}
        data-density={density}
        data-swapping={swapping ? '' : undefined}
        data-testid="sidebar"
        onContextMenu={onSideContextMenu}
      >
        <SidebarNav
          currentView={currentView}
          onViewChange={onViewChange}
          insightsStatus={insightsStatus}
          insightsMessage={insightsMessage}
          tokenomicsIndexComplete={tokenomicsIndexComplete}
          collapsed
        />
        {/* #370: the config-load-failed notice below is in the EXPANDED list
            only, so the rail carries a danger glyph (tooltip + click opens the
            same notice in a popover) while writes are latched. Renders nothing
            otherwise. */}
        <ConfigLoadFailedRailIndicator />
        {/* `mt-auto` because the collapsed rail has no flex-1 child to push
            against — the nav is content-height. */}
        <AskConductorDock
          collapsed
          onOpened={() => onViewChange('sessions')}
          isActive={currentView === 'sessions' && !!askSession && activeSessionId === askSession.id}
          onShowTip={onShowTip}
        />
        {sideMenuEl}
      </aside>
    )
  }

  // DnD handlers for config reordering: a config row moves
  // inside the list it is drawn in only (a group, a section's loose list, the
  // loose list), as a session card does. The flat array is still the one
  // source of order; only the slots the dragged row's list holds are permuted,
  // so no other group's order can change (reorderWithinScope).
  /** Where a drop of the dragged config on `targetId` would land, or null when
   *  it would move nothing: another list, the row itself, or where it already
   *  is. */
  const configDropAt = (e: React.DragEvent, targetId: string): DropPlace | null => {
    if (!configDrag || configScopes.keyOf.get(targetId) !== configDrag.scope) return null
    const place = dropPlaceAt(e.clientY, e.currentTarget.getBoundingClientRect())
    const scopeIds = configScopes.idsOf.get(configDrag.scope)
    return reorderWithinScope(useConfigStore.getState().configs, scopeIds, configDrag.id, targetId, place) ? place : null
  }
  const handleConfigDragStart = (e: React.DragEvent, configId: string) => {
    const scope = configScopes.keyOf.get(configId)
    if (!scope) { e.preventDefault(); return }
    setConfigDrag({ id: configId, scope })
    setConfigDropMark(null)
    e.dataTransfer.effectAllowed = 'move'
  }
  const handleConfigDragOver = (e: React.DragEvent, configId: string) => {
    const place = configDropAt(e, configId)
    setConfigDropMark((prev) => nextDropMark(prev, configId, place))
    if (!place) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }
  const handleConfigDragLeave = (e: React.DragEvent, configId: string) => {
    if (dragStaysInside(e)) return
    setConfigDropMark((prev) => leaveDropMark(prev, configId))
  }
  const handleConfigDrop = (e: React.DragEvent, targetConfigId: string) => {
    e.preventDefault()
    const place = configDropAt(e, targetConfigId)
    // From the store's live array at the moment of the drop, never this
    // render's copy.
    const reordered = configDrag && place
      ? reorderWithinScope(useConfigStore.getState().configs, configScopes.idsOf.get(configDrag.scope), configDrag.id, targetConfigId, place)
      : null
    if (reordered) reorderConfigs(reordered)
    setConfigDrag(null)
    setConfigDropMark(null)
  }
  const handleConfigDragEnd = () => {
    setConfigDrag(null)
    setConfigDropMark(null)
  }
  /** Alt+Up / Alt+Down on a focused config row: one place up or down inside
   *  its own list, by the drag's rule. Nothing moves at either end. The row
   *  keeps the focus: React moves its element, and puts the focus back on an
   *  element it moved once the new order is drawn. */
  const moveConfig = (configId: string, step: -1 | 1) => {
    const scopeIds = configScopes.idsOf.get(configScopes.keyOf.get(configId) ?? '')
    const next = moveWithinScope(useConfigStore.getState().configs, scopeIds, configId, step)
    if (!next) return
    reorderConfigs(next)
    bringIntoView(savedListRef.current, `[data-config-id="${configId}"]`, false)
  }

  // Helper to render a config row with DnD props
  /** A running row's click (mockup v8) and its menu's Open: jump to the
   *  LATEST live session of this config, on the Running tab, in the sessions
   *  view. */
  const openLatestSession = (configId: string) => {
    const live = [...sessions].reverse().find((s) => s.configId === configId)
    if (live) {
      setActiveSession(live.id)
      selectPanelTab('running')
      onViewChange('sessions')
    }
  }
  /** Start what a row's click starts: its stored count for a Multi Spawn
   *  entry, else one. */
  const startConfig = (config: TerminalConfig) => {
    if (config.allowMultiSpawn === true) void launchCopies(config, resolveMultiSpawnCount(config.multiSpawnCount))
    else void launchFromConfig(config)
  }

  const renderConfigRow = (config: TerminalConfig) => {
    // Every row drawn in a list is a drag source; it is a drop target only for
    // a row of its own list (configDropAt), so a stray drag over another list
    // shows no drop affordance and does nothing.
    const scoped = configScopes.keyOf.has(config.id)
    const runningCount = runningCounts.get(config.id) ?? 0
    return (
      <ConfigRow
        key={config.id}
        config={config}
        onLaunch={() => launchFromConfig(config)}
        onContextMenu={(e) => handleConfigContextMenu(e, config.id)}
        onMore={(el) => openConfigMenu(el, config.id)}
        menuOpen={contextMenuConfig?.configId === config.id && !contextMenuConfig.quick}
        runningCount={runningCount}
        onOpenSession={runningCount > 0 ? () => openLatestSession(config.id) : undefined}
        draggable={scoped}
        onDragStart={scoped ? (e) => handleConfigDragStart(e, config.id) : undefined}
        onDragOver={scoped ? (e) => handleConfigDragOver(e, config.id) : undefined}
        onDragLeave={scoped ? (e) => handleConfigDragLeave(e, config.id) : undefined}
        onDrop={scoped ? (e) => handleConfigDrop(e, config.id) : undefined}
        onDragEnd={handleConfigDragEnd}
        dropLine={configDropMark?.id === config.id ? configDropMark.place : undefined}
        onMove={scoped ? (step) => moveConfig(config.id, step) : undefined}
        dim={dimmed(config.label)}
        found={foundConfigId === config.id}
        selectMode={selectMode}
        selected={pickedIds.has(config.id)}
        onToggleSelected={() => toggleConfigSelected(config.id)}
        onLaunchMany={(n) => { void launchCopies(config, n) }}
        onSpawnCountChange={(n) => setSpawnCount(config, n)}
        failed={failedConfigIds.has(config.id)}
        starting={startingIds.has(config.id)}
        onBlockedSelect={(el) => showMultiSpawnPrompt(config.id, 'select', el)}
        onPromptHoverOut={hideMultiSpawnPromptSoon}
      />
    )
  }

  // Drag a session card above or below another card of the
  // same list. The place comes from which half of the target the pointer is
  // over. A target in another list, the card itself, or a place where the card
  // already is gives no place, and so no drop: dragover is not accepted there.
  const sessionDropAt = (e: React.DragEvent, targetId: string): DropPlace | null => {
    if (!sessionDrag || sessionScopes.keyOf.get(targetId) !== sessionDrag.scope) return null
    const place = dropPlaceAt(e.clientY, e.currentTarget.getBoundingClientRect())
    const scopeIds = sessionScopes.idsOf.get(sessionDrag.scope)
    return reorderWithinScope(useSessionStore.getState().sessions, scopeIds, sessionDrag.id, targetId, place) ? place : null
  }
  const handleSessionDragStart = (e: React.DragEvent, sessionId: string) => {
    const scope = sessionScopes.keyOf.get(sessionId)
    if (!scope) { e.preventDefault(); return }
    setSessionDrag({ id: sessionId, scope })
    setSessionDropMark(null)
    e.dataTransfer.effectAllowed = 'move'
  }
  const handleSessionDragOver = (e: React.DragEvent, targetId: string) => {
    const place = sessionDropAt(e, targetId)
    setSessionDropMark((prev) => nextDropMark(prev, targetId, place))
    if (!place) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }
  const handleSessionDragLeave = (e: React.DragEvent, targetId: string) => {
    if (dragStaysInside(e)) return
    setSessionDropMark((prev) => leaveDropMark(prev, targetId))
  }
  const handleSessionDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault()
    const place = sessionDropAt(e, targetId)
    // The store permutes its LIVE array (reorderSessions), never this render's
    // copy, and only the slots this list's sessions hold.
    if (sessionDrag && place) useSessionStore.getState().reorderSessions(sessionScopes.idsOf.get(sessionDrag.scope), sessionDrag.id, targetId, place)
    setSessionDrag(null)
    setSessionDropMark(null)
  }
  const handleSessionDragEnd = () => {
    setSessionDrag(null)
    setSessionDropMark(null)
  }

  /** Alt+Up / Alt+Down: move a card one place up or down
   *  inside its own list, by the drag's rule. Nothing moves at either end of
   *  the list. Returns whether it moved. */
  const moveSession = (sessionId: string, step: -1 | 1): boolean => {
    const scopeIds = sessionScopes.idsOf.get(sessionScopes.keyOf.get(sessionId) ?? '')
    const store = useSessionStore.getState()
    const neighbour = neighbourInScope(store.sessions, scopeIds, sessionId, step)
    return !!neighbour && store.reorderSessions(scopeIds, sessionId, neighbour, step < 0 ? 'before' : 'after')
  }

  // 2.1.3-beta.37 lane DR37: a group is dragged by its header to just above or
  // below another group of the same list (the groups of one section, or the
  // groups in no section), carrying its cards: the cards are drawn under their
  // group wherever it is, in both tabs and in the tab bar. The place comes from
  // which half of the target group's whole block the pointer is over. Another
  // list, the group itself, or where it already is gives no place, and so no
  // drop. A card's drag is left to the card's own handlers.
  const groupDropAt = (e: React.DragEvent, targetId: string): DropPlace | null => {
    if (!groupDrag || groupScopes.keyOf.get(targetId) !== groupDrag.scope) return null
    const place = dropPlaceAt(e.clientY, e.currentTarget.getBoundingClientRect())
    return reorderWithinScope(useConfigStore.getState().groups, groupScopes.idsOf.get(groupDrag.scope), groupDrag.id, targetId, place) ? place : null
  }
  /** The group just moved settles into its place (styles.css, .grp-block). */
  const settleGroup = (groupId: string) => {
    if (settleTimer.current) clearTimeout(settleTimer.current)
    setSettledGroupId(groupId)
    settleTimer.current = setTimeout(() => setSettledGroupId(null), GROUP_SETTLE_MS)
  }
  const handleGroupDragStart = (e: React.DragEvent, groupId: string) => {
    const scope = groupScopes.keyOf.get(groupId)
    if (!scope) { e.preventDefault(); return }
    setGroupDrag({ id: groupId, scope })
    setGroupDropMark(null)
    e.dataTransfer.effectAllowed = 'move'
    // The drag's picture is the whole group, its header and its cards.
    const whole = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-group-id]')
    if (whole && typeof e.dataTransfer.setDragImage === 'function') {
      const box = whole.getBoundingClientRect()
      e.dataTransfer.setDragImage(whole, e.clientX - box.left, e.clientY - box.top)
    }
  }
  const handleGroupDragOver = (e: React.DragEvent, targetId: string) => {
    if (!groupDrag) return
    const place = groupDropAt(e, targetId)
    setGroupDropMark((prev) => nextDropMark(prev, targetId, place))
    if (!place) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }
  const handleGroupDragLeave = (e: React.DragEvent, targetId: string) => {
    if (!groupDrag || dragStaysInside(e)) return
    setGroupDropMark((prev) => leaveDropMark(prev, targetId))
  }
  const handleGroupDrop = (e: React.DragEvent, targetId: string) => {
    if (!groupDrag) return
    e.preventDefault()
    const place = groupDropAt(e, targetId)
    // The store moves the dragged group alone in its LIVE array
    // (reorderGroups), never this render's copy.
    if (place && useConfigStore.getState().reorderGroups(groupScopes.idsOf.get(groupDrag.scope), groupDrag.id, targetId, place)) settleGroup(groupDrag.id)
    setGroupDrag(null)
    setGroupDropMark(null)
  }
  const handleGroupDragEnd = () => {
    setGroupDrag(null)
    setGroupDropMark(null)
  }
  /** Alt+Up / Alt+Down on a focused group header: one place up or down among
   *  the groups of its list, by the drag's rule. Nothing moves at either end.
   *  The header keeps the focus (React puts it back on an element it moves). */
  const moveGroup = (groupId: string, step: -1 | 1) => {
    const scopeIds = groupScopes.idsOf.get(groupScopes.keyOf.get(groupId) ?? '')
    const store = useConfigStore.getState()
    const neighbour = neighbourInScope(store.groups, scopeIds, groupId, step)
    if (neighbour && store.reorderGroups(scopeIds, groupId, neighbour, step < 0 ? 'before' : 'after')) settleGroup(groupId)
  }
  /** A group header's drag and keys. */
  const groupDragOf = (groupId: string): GroupDrag => ({
    draggable: groupScopes.keyOf.has(groupId),
    onDragStart: (e) => handleGroupDragStart(e, groupId),
    onDragEnd: handleGroupDragEnd,
    onMove: (step) => moveGroup(groupId, step),
  })
  /** A group block's drop, its line and its settle. */
  const groupBlockOf = (groupId: string) => ({
    groupId,
    dropLine: groupDropMark?.id === groupId ? groupDropMark.place : undefined,
    settling: settledGroupId === groupId,
    onDragOver: (e: React.DragEvent) => handleGroupDragOver(e, groupId),
    onDragLeave: (e: React.DragEvent) => handleGroupDragLeave(e, groupId),
    onDrop: (e: React.DragEvent) => handleGroupDrop(e, groupId),
  })

  // Mockup v7 tallyFrame: a closed heading says how many of
  // the cards it holds need you and how many carry an alert, each as its card
  // would say it. Asked only while the heading is closed.
  const flagsOf = (list: readonly Session[]): GroupFlags => groupFlagsOf(list.map((s) => cardStateOf(s, {
    needsAttention: attentionShown(s, activeSessionId === s.id && currentView === 'sessions'),
    working: false,
    asleep: false,
  })))

  // Helper to render a session row with multi-select and keyboard nav
  const renderSessionRow = (session: Session) => {
    return (
      <SessionRow
        key={session.id}
        session={session}
        isActive={activeSessionId === session.id && currentView === 'sessions'}
        needsAttention={attentionShown(session, activeSessionId === session.id && currentView === 'sessions')}
        isRenaming={renamingSessionId === session.id}
        renameValue={sessionRenameValue}
        renameRef={sessionRenameRef}
        onRenameChange={setSessionRenameValue}
        onRenameFinish={handleFinishSessionRename}
        onRenameCancel={() => { setRenamingSessionId(null); setSessionRenameValue('') }}
        onClick={(e) => handleSessionClick(session.id, e)}
        // P4.6 (row 58): prefetch the account the menu acts on, from the same
        // helper as its actionProfileId. None for a Codex row, or for a row whose
        // menu has no account items, so neither runs the primary Claude
        // profile's `claude auth status` (both refreshes skip an undefined id).
        // A Codex row prefetches its own account's chatgpt.com status instead
        // (a local read in main), for the menu's web-session item.
        onContextMenu={(e) => { e.preventDefault(); const prefetchId = claudeWebActionProfileId(session, primaryProfileId, accountProfiles); refreshWebOnly(prefetchId); void refreshWebSessions(prefetchId); const codexWebId = codexWebActionAccountId(session, accountsSnapshot); if (codexWebId) void useCodexWebStore.getState().refresh(codexWebId); setSessionContextMenu({ sessionId: session.id, x: e.clientX, y: e.clientY, from: e.currentTarget }) }}
        isSelected={selectedSessionIds.has(session.id)}
        isFocused={ringedSessionId === session.id}
        ordinal={sessionOrdinals.get(session.id)}
        draggable={sessionScopes.keyOf.has(session.id)}
        onDragStart={(e) => handleSessionDragStart(e, session.id)}
        onDragOver={(e) => handleSessionDragOver(e, session.id)}
        onDragLeave={(e) => handleSessionDragLeave(e, session.id)}
        onDrop={(e) => handleSessionDrop(e, session.id)}
        onDragEnd={handleSessionDragEnd}
        dropLine={sessionDropMark?.id === session.id ? sessionDropMark.place : undefined}
        dim={dimmed(session.customName?.trim() || session.label)}
      />
    )
  }

  return (
    <aside
      className={`side flex flex-col border-r border-surface0 shrink-0 select-none titlebar-no-drag relative ${resizing || !widthAnimated ? '' : 'transition-[width] duration-200'}`}
      style={{ width: sidebarWidth, background: 'var(--surface-panel)', boxShadow: 'var(--shadow-panel), var(--highlight-inset)', ...sideType }}
      data-search={searchOn ? '' : undefined}
      data-density={density}
      data-swapping={swapping ? '' : undefined}
      data-testid="sidebar"
      onContextMenu={onSideContextMenu}
      onKeyDown={(e) => {
        // Escape leaves Select (mockup v8), once nothing nearer took it: a
        // menu, a rename, or the search clearing itself.
        if (e.key !== 'Escape' || e.defaultPrevented || !selectMode) return
        const t = e.target as HTMLElement
        if (t.closest?.('input, textarea, [role="menu"]')) return
        if (contextMenuConfig || sessionContextMenu || groupContextMenu || showNewMenu || sideMenu || runningGroupMenu) return
        // A menu whose open state lives in a child (the Quick Start heading's,
        // the foot cards') is a menu on the page all the same: it takes this
        // Escape, and its own listener closes it just after this handler.
        if (document.querySelector('[role="menu"]')) return
        exitSelectMode()
      }}
    >
      {/* #461: drag the right edge to resize; width persists on release.
          Sits astride the aside's edge (right: -4px) fully CLEAR of the
          session list's 6px scrollbar — grabbing the scrollbar must scroll. */}
      <div
        onPointerDown={startSidebarResize}
        onDoubleClick={() => {
          sidebarWidthTouchedRef.current = true
          setSidebarWidth(resolveSidebarWidth(undefined))
          void useSettingsStore.getState().updateSettings({ sidebarWidth: undefined })
        }}
        className="absolute top-0 bottom-0 w-1 z-20 cursor-col-resize hover:bg-surface1"
        style={{ right: -4 }}
        title="Drag to resize — double-click to reset"
        data-testid="sidebar-resize-handle"
        aria-hidden="true"
      />
      {/* Navigation */}
      <SidebarNav
        currentView={currentView}
        onViewChange={onViewChange}
        insightsStatus={insightsStatus}
        insightsMessage={insightsMessage}
        tokenomicsIndexComplete={tokenomicsIndexComplete}
      />

      {/* Saved ⇄ Running — the two-mode head (design pass 2026-08-24). The
          whole left panel switches modes; the old hover fly-out, its notch and
          the pin-open machinery are gone — a mode needs no overlay. */}
      <div className="side-top">
      <div
        className="@container/panel-tabs t-switch"
        role="tablist"
        aria-label="Sessions panel"
        onKeyDown={(e) => {
          // Roving tabs: Left/Right moves selection AND focus.
          if (e.key === 'ArrowLeft') { e.preventDefault(); selectPanelTabWithFocus('saved') }
          if (e.key === 'ArrowRight') { e.preventDefault(); selectPanelTabWithFocus('running') }
        }}
      >
        <button
          ref={savedTabRef}
          id="panel-tab-saved"
          role="tab"
          aria-selected={shownTab === 'saved'}
          aria-controls="saved-tabpanel"
          tabIndex={shownTab === 'saved' ? 0 : -1}
          onClick={() => selectPanelTab('saved')}
          className={PANEL_TAB_CLASS}
          data-testid="panel-tab-saved"
          /* The tour's "Saved configs live here" anchor: on the always-mounted
             tab, NOT the "+ New" button inside the Saved body — the
             panel defaults to Running, and an unresolvable selector makes
             GuidedTour.available() silently skip the step. */
          data-tour="new-config"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={PANEL_TAB_ICON_CLASS} aria-hidden>
            <line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="20" y2="17" />
            <circle cx="9" cy="7" r="1.6" fill="currentColor" stroke="none" /><circle cx="15" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="8" cy="17" r="1.6" fill="currentColor" stroke="none" />
          </svg>
          <span className="t-l">
            <span className="t-w min-w-0 truncate" title="Saved" data-testid="panel-tab-saved-label">Saved</span>
            <span data-testid="panel-tab-saved-count" className="t-n shrink-0">{configs.length}</span>
          </span>
        </button>
        <button
          ref={runningTabRef}
          id="panel-tab-running"
          role="tab"
          aria-selected={shownTab === 'running'}
          aria-controls="running-tabpanel"
          tabIndex={shownTab === 'running' ? 0 : -1}
          onClick={() => selectPanelTab('running')}
          className={PANEL_TAB_CLASS}
          data-testid="panel-tab-running"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={PANEL_TAB_ICON_CLASS} aria-hidden>
            <path d="M3 12h4l2 6 4-14 2 8h6" />
          </svg>
          <span className="t-l">
            <span className="t-w min-w-0 truncate" title="Running" data-testid="panel-tab-running-label">Running</span>
            <span data-testid="panel-tab-running-count" className="t-n shrink-0">{sessions.length}</span>
          </span>
        </button>
      </div>
      {/* 2.1.3-beta.33 lane SB (mockup v8): the control row, the same in both
          views: Search (only while the list overflows or holds a query), New
          and Select. Select is the one Start for what is ticked, in either
          view: with rows ticked it says Start and how many. */}
      <div className="t-bar">
        <SidebarSearch on={searchOn} query={searchQuery} onQuery={setSearchQuery} items={searchItems} onGo={goToSearchItem} />
        {/* One central + New button (#483): what to create is the second
            click's question, so the two answers live in a menu. The menu
            anchors to the button, not to the row. */}
        <div className="t-new-wrap">
          <button
            data-testid="new-button"
            onClick={(e) => { const el = e.currentTarget; setNewMenuAt((a) => (a ? null : el)) }}
            aria-expanded={showNewMenu}
            aria-haspopup="menu"
            className="t-btn t-btn--new focus-ring"
            title="New"
            aria-label="New"
          >
            <svg className="t-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
              <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span className="t-new-w">New</span>
          </button>
          {newMenuAt && (
            <ItemMenu
              label="New"
              items={newMenu({
                onConfig: () => setShowNewDialog(true),
                onSection: () => { selectPanelTab('saved'); setShowNewSectionInput(true); setNewSectionFocusWanted(true) },
              })}
              at={newMenuAt}
              onClose={() => setNewMenuAt(null)}
              testId="new-menu"
            />
          )}
        </div>
        <button
          onClick={() => { if (selectMode && pickedIds.size > 0) void launchSelection(); else toggleSelectMode() }}
          aria-pressed={selectMode}
          aria-label={selectMode && pickedIds.size > 0 ? `Start ${pickedIds.size}` : 'Select'}
          data-n={selectMode && pickedIds.size > 0 ? pickedIds.size : undefined}
          data-testid="config-select-toggle"
          title={selectMode && pickedIds.size > 0 ? `Start ${pickedIds.size}` : 'Select'}
          className="t-btn t-btn--select focus-ring"
        >
          <svg className="t-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
          </svg>
          <span className="t-sel-w">
            <span className="t-sel-a">Select</span>
            <span className="t-sel-b" aria-hidden>Start <span data-testid="select-start-count">{pickedIds.size}</span></span>
          </span>
        </button>
      </div>
      </div>
      <div className="pdiv" aria-hidden />

      {/* ── Saved tab: the launcher ── */}
      {panelTab === 'saved' && (
      <div id="saved-tabpanel" role="tabpanel" aria-labelledby="panel-tab-saved" className="views flex flex-col flex-1 min-h-0" data-swapping={viewSwapping ? '' : undefined} data-testid="saved-tab">
        {/* The scrolling launcher list — sections, groups, loose configs. */}
        <div className="ledges flex-1">
        <div ref={savedListRef} className="slist slist--saved flex-1 min-h-0 overflow-y-auto px-2 pb-2" data-testid="saved-list">
        {configs.length === 0 && !showNewSectionInput && (
          <div className="text-xs text-overlay0 text-center py-4">
            No saved configs.<br />Click + to create one.
          </div>
        )}

        {/* New section inline input */}
        {showNewSectionInput && (
          <div className="flex gap-1 px-1 py-1">
            <input
              ref={newSectionInputRef}
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              onBlur={() => { if (!newSectionName.trim()) { setShowNewSectionInput(false); setNewSectionName('') } }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreateSection()
                if (e.key === 'Escape') { setShowNewSectionInput(false); setNewSectionName('') }
              }}
              placeholder="Section name"
              className="flex-1 bg-base border border-blue rounded px-1.5 py-0.5 text-xs text-text placeholder:text-overlay0 outline-none min-w-0"
            />
            <button
              onClick={handleCreateSection}
              className="px-2 py-0.5 rounded text-xs bg-blue text-crust font-medium hover:bg-blue/90 shrink-0"
            >
              OK
            </button>
          </div>
        )}

        {/* Sectioned configs */}
        {sectionData.map(({ section, groups: sectionGroups, looseConfigs }) => (
          <div key={section.id} className="mb-1">
            <SectionHeader
              section={section}
              isRenaming={renamingSectionId === section.id}
              renameValue={sectionRenameValue}
              renameRef={sectionRenameRef}
              onRenameChange={setSectionRenameValue}
              onRenameFinish={handleFinishSectionRename}
              onRenameCancel={() => { setRenamingSectionId(null); setSectionRenameValue('') }}
              onToggleCollapse={() => toggleSectionCollapsed(section.id)}
              onStartRename={() => handleStartSectionRename(section.id, section.name)}
              onLaunchAll={() => launchSection(section.id)}
              onDelete={() => removeSection(section.id)}
            />
            {/* A section's group headings nest one step under it; its rows do
                not. Every row in Saved keeps the list's one left edge, whatever
                heading it is under, as every card in Running does (the owner's
                report on 2.1.3-beta.33: the left panels' alignment is off; a
                section's loose row sat at 16px, a group's at 20px, a loose row
                at 8px, a section's group's at 28px). */}
            {!section.collapsed && (
              <div className="space-y-0.5" data-testid="saved-section-body">
                {sectionGroups.map(({ group, configs: groupConfigs }) => (
                  <GroupBlock key={group.id} {...groupBlockOf(group.id)}>
                    <div className="ml-2">
                      <GroupHeader
                        group={group}
                        isRenaming={renamingGroupId === group.id}
                        renameValue={renameValue}
                        renameRef={renameInputRef}
                        onRenameChange={setRenameValue}
                        onRenameFinish={handleFinishRename}
                        onRenameCancel={() => { setRenamingGroupId(null); setRenameValue('') }}
                        onToggleCollapse={() => toggleGroupCollapsed(group.id)}
                        onStartRename={() => handleStartRename(group.id, group.name)}
                        onLaunchAll={() => launchGroup(group.id)}
                        onDelete={() => removeGroup(group.id)}
                        onContextMenu={(e) => handleGroupContextMenu(e, group.id)}
                        drag={groupDragOf(group.id)}
                      />
                    </div>
                    {!group.collapsed && (
                      <div className="space-y-0.5">
                        {groupConfigs.map(renderConfigRow)}
                      </div>
                    )}
                  </GroupBlock>
                ))}
                {looseConfigs.map(renderConfigRow)}
              </div>
            )}
          </div>
        ))}

        {/* Unsectioned groups */}
        {unsectionedGroups.map(({ group, configs: groupConfigs }) => (
          <GroupBlock key={group.id} {...groupBlockOf(group.id)}>
            <GroupHeader
              group={group}
              isRenaming={renamingGroupId === group.id}
              renameValue={renameValue}
              renameRef={renameInputRef}
              onRenameChange={setRenameValue}
              onRenameFinish={handleFinishRename}
              onRenameCancel={() => { setRenamingGroupId(null); setRenameValue('') }}
              onToggleCollapse={() => toggleGroupCollapsed(group.id)}
              onStartRename={() => handleStartRename(group.id, group.name)}
              onLaunchAll={() => launchGroup(group.id)}
              onDelete={() => removeGroup(group.id)}
              onContextMenu={(e) => handleGroupContextMenu(e, group.id)}
              drag={groupDragOf(group.id)}
            />
            {!group.collapsed && (
              <div className="space-y-0.5">
                {groupConfigs.map(renderConfigRow)}
              </div>
            )}
          </GroupBlock>
        ))}

        {/* Unsectioned ungrouped configs — the loose list. Divided from the
            organised part above so the eye stops reading it as the tail of
            the last group, and (phase 6, signed-off replica) HEADED: the rule
            alone said "something changed here" without saying what, leaving the
            only rows on the tab with no heading of their own. Both the rule and
            the header appear only when there IS something organised above, so a
            sidebar of nothing but loose configs stays clean. */}
        {showUngroupedConfigsHeader && (
          <>
            <div
              className="mx-2 mt-2 mb-1.5 border-t border-surface1"
              role="separator"
              aria-label="Configs not in a section or group"
              data-testid="loose-configs-divider"
            />
            <UngroupedConfigsHeader
              collapsed={ungroupedConfigsCollapsed}
              onToggleCollapse={() => setUngroupedConfigsCollapsed((c) => !c)}
            />
          </>
        )}
        {/* The collapse only applies while its header is on screen: deleting the
            last group hides the header, and a stale `true` would then strand the
            loose rows with nothing left to expand from. Drag/drop and the
            context menu ride renderConfigRow unchanged — a loose row is still a
            drop target. */}
        {(!showUngroupedConfigsHeader || !ungroupedConfigsCollapsed) && unsectionedUngroupedConfigs.map(renderConfigRow)}
      </div>
        <ListEdges listRef={savedListRef} onOverflow={setListOverflowing} />
        </div>
      </div>
      )}{/* end Saved tab */}

      {/* A config row's menu (2) */}
      {contextMenuConfig && (() => {
        const id = contextMenuConfig.configId
        const cfg = configs.find((c) => c.id === id)
        const startHover = cfg ? launchBlockedReason(cfg, launchGate) : undefined
        return (
          <ItemMenu
            label="Config"
            items={configMenu({
              running: (runningCounts.get(id) ?? 0) > 0,
              quick: contextMenuConfig.quick,
              pinned: cfg?.pinned,
              startWhy: cfg && startHover ? launchBlockedTag(cfg, launchGate) : undefined,
              startHover,
              groups,
              groupId: cfg?.groupId,
              sections,
              sectionId: cfg?.sectionId,
              naming: contextMenuConfig.naming,
              onStart: () => { if (cfg) startConfig(cfg) },
              onOpen: () => openLatestSession(id),
              onStartAnother: (anchor) => {
                if (!cfg) return
                // A one-at-a-time entry that runs cannot start another: the Multi
                // Spawn prompt says so and offers to allow it (finding 10: no
                // dead start control on a running row). Allowed, it starts ONE
                // more, whatever count its row's click starts (v8 another()).
                if (isMultiSpawnLaunchBlocked(cfg, runningCounts.get(cfg.id) ?? 0)) {
                  const row = document.querySelector<HTMLElement>(`[data-config-id="${cfg.id}"]`)
                  showMultiSpawnPrompt(cfg.id, 'launch', row ?? anchor)
                } else void launchFromConfig(cfg)
              },
              onSelect: () => {
                if (!cfg) return
                setSelectMode(true)
                if (!isMultiSpawnLaunchBlocked(cfg, runningCounts.get(id) ?? 0)) setSelectedConfigIds((prev) => new Set(prev).add(id))
              },
              onPin: () => { togglePinned(id); trackUsage('sessions.pin-config') },
              onEdit: () => { if (cfg) requestEditConfig(cfg) },
              onDuplicate: () => { duplicateConfig(id); trackUsage('sessions.duplicate-config') },
              onDelete: () => { void handleDeleteConfig(id) },
              onMoveToGroup: (gid) => handleMoveToGroup(id, gid),
              onNameGroup: () => nameInConfigMenu('group'),
              onCreateGroup: (name) => handleCreateGroupAndMove(id, name),
              onMoveToSection: (sid) => handleMoveConfigToSection(id, sid),
              onNameSection: () => nameInConfigMenu('section'),
              onCreateSection: (name) => handleCreateSectionAndMoveConfig(id, name),
              onStopNaming: () => nameInConfigMenu(null),
              renameOnly: !!cfg && unavailableAssistantOf(cfg) !== undefined,
              onNameRename: () => nameInConfigMenu('rename'),
              onRename: (name) => { updateConfig(id, { label: name }); setContextMenuConfig(null) },
            })}
            at={contextMenuConfig.at}
            onClose={() => setContextMenuConfig(null)}
          />
        )
      })()}

      {/* Allow Multi Spawn — the needs-Multi-Spawn popover (phase 4). Rendered
          HERE, a sibling of the context menus, so its `fixed` box escapes both
          tabs' `overflow-y-auto` scrollers; the row only reports where its
          blocked control is. */}
      {multiSpawnPrompt && (() => {
        const cfg = configs.find((c) => c.id === multiSpawnPrompt.configId)
        if (!cfg) return null
        const copy = multiSpawnPrompt.kind === 'launch'
          ? alreadyRunningLaunchCopy(cfg.label)
          : cannotSelectCopy(cfg.label)
        return (
          <MultiSpawnPopover
            anchor={multiSpawnPrompt.anchor}
            headline={copy.headline}
            body={copy.body}
            actionLabel={multiSpawnPrompt.kind === 'launch' ? 'Enable Multi Spawn & launch' : 'Enable Multi Spawn'}
            onAction={() => {
              if (multiSpawnPrompt.kind === 'launch') void enableMultiSpawnAndLaunch(cfg)
              else enableMultiSpawnForSelect(cfg)
            }}
            onClose={closeMultiSpawnPrompt}
            onPointerEnter={cancelPromptClose}
            onPointerLeave={hideMultiSpawnPromptSoon}
          />
        )
      })()}

      {/* Group context menu */}
      {groupContextMenu && (
        <ItemMenu
          label="Group"
          items={groupMenu({
            sections,
            sectionId: groups.find((g) => g.id === groupContextMenu.groupId)?.sectionId,
            naming: !!groupContextMenu.naming,
            onMoveToSection: (sid) => handleMoveGroupToSection(groupContextMenu.groupId, sid),
            onNameSection: () => setGroupContextMenu((m) => (m ? { ...m, naming: true } : m)),
            onCreateSection: (name) => handleCreateSectionAndMoveGroup(groupContextMenu.groupId, name),
            onStopNaming: () => setGroupContextMenu((m) => (m ? { ...m, naming: false } : m)),
          })}
          at={groupContextMenu.at}
          onClose={() => setGroupContextMenu(null)}
        />
      )}

      {/* ── Running tab: the live sessions (rows untouched by design). Quick
          Start — launch-only, collapsible — leads the tab; the old
          always-below PinnedConfigsPanel is what it replaces. ── */}
      {panelTab === 'running' && (
      <div id="running-tabpanel" role="tabpanel" aria-labelledby="panel-tab-running" className="views flex flex-col flex-1 min-h-0" data-swapping={viewSwapping ? '' : undefined} data-testid="running-tab">
      <QuickStartPanel
        configs={configs}
        running={runningCounts}
        onLaunch={launchFromConfig}
        onContextMenu={(e, id) => handleConfigContextMenu(e, id, true)}
        onMore={(el, id) => openConfigMenu(el, id, true)}
        menuFor={contextMenuConfig?.quick ? contextMenuConfig.configId : null}
        onOpenSession={(config) => openLatestSession(config.id)}
        onLaunchMany={(config, n) => { void launchCopies(config, n) }}
        onSpawnCountChange={setSpawnCount}
        onBlockedSelect={(config, el) => showMultiSpawnPrompt(config.id, 'select', el)}
        onPromptHoverOut={hideMultiSpawnPromptSoon}
        dim={dimmed}
        failed={failedConfigIds}
        starting={startingIds}
        selectMode={selectMode}
        selectedIds={pickedIds}
        onToggleSelected={toggleConfigSelected}
        onStartAll={(list) => { void (async () => { for (const c of list) await launchFromConfig(c) })() }}
        onClearPicks={() => setSelectedConfigIds(new Set())}
      />
      {/* Services v3 a3: no "Active Sessions" label above
          the list; it starts directly. Its count is the Running tab's. While
          several sessions are selected, the selection bar takes its place. */}
      {selectedSessionIds.size > 1 && (
      <div className="px-3 pt-2 pb-1 flex items-center justify-end" data-testid="session-selection-bar">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-overlay0">{selectedSessionIds.size} selected</span>
            <button
              onClick={handleBulkClose}
              className="px-1.5 py-0.5 rounded text-[10px] bg-red/20 text-red hover:bg-red/30 transition-colors focus-ring"
            >
              Close All
            </button>
            <button
              onClick={() => setSelectedSessionIds(new Set())}
              className="px-1.5 py-0.5 rounded text-[10px] bg-surface1 text-overlay1 hover:bg-surface1/80 transition-colors focus-ring"
            >
              Clear
            </button>
          </div>
      </div>
      )}

      <div className="ledges flex-1">
      <div
        ref={runningListRef}
        className="slist flex-1 min-h-0 overflow-y-auto px-2 space-y-0.5 pb-2"
        data-testid="running-list"
        tabIndex={0}
        onKeyDown={(e) => {
          if (sessions.length === 0) return
          if (e.key === 'Escape') {
            // Even with every list collapsed: the selection bar stays up until this.
            setSelectedSessionIds(new Set())
            setFocusedSessionId(null)
            return
          }
          if (visibleSessions.length === 0) return
          const ringAt = ringedSessionId === null ? -1 : visibleSessionIndex.get(ringedSessionId)!
          if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
            // Alt+Up / Alt+Down move the focused card inside
            // its own list: the card that has the focus itself, else the one
            // the arrow keys put the ring on.
            e.preventDefault()
            const own = e.target !== e.currentTarget
              ? (e.target as HTMLElement).closest?.('[data-session-id]')?.getAttribute('data-session-id')
              : undefined
            const id = own ?? ringedSessionId
            if (!id || !moveSession(id, e.key === 'ArrowUp' ? -1 : 1)) return
            // The ring follows the card it moved. A card that had the focus
            // keeps it (React puts the focus back on an element it moves).
            ringTo(id)
          } else if (e.key === 'ArrowDown') {
            e.preventDefault()
            ringTo(visibleSessions[Math.min(ringAt + 1, visibleSessions.length - 1)].id)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            ringTo(visibleSessions[Math.max(ringAt - 1, 0)].id)
          } else if (e.key === 'Enter' && ringedSessionId !== null) {
            e.preventDefault()
            setActiveSession(ringedSessionId)
            onViewChange('sessions')
          } else if (e.key === 'Delete' && ringedSessionId !== null) {
            e.preventDefault()
            // The ring goes to the card next to the closed one on screen: the
            // one after it, or the one before it at the end of the list.
            const next = (visibleSessions[ringAt + 1] ?? visibleSessions[ringAt - 1])?.id ?? null
            requestCloseSession(ringedSessionId)
            // A card that waits for its close dialog (a persistent SSH session)
            // is still there, and keeps the ring.
            if (!useSessionStore.getState().sessions.some((s) => s.id === ringedSessionId)) ringTo(next)
          }
        }}
      >
        {/* One-time colour-migration notice. Wires Review colours to the SAME
            edit dialog ConfigRow.onEdit uses (requestEditConfig → the #54 guard
            for a running SSH config, else the editor directly). */}
        <ColourMigrationNotice
          onOpenConfigEditor={(configId) => {
            const cfg = configs.find((c) => c.id === configId)
            if (cfg) requestEditConfig(cfg)
          }}
        />

        {/* P2.4: warns when a corrupt config section was reset on hydrate. */}
        <ConfigLoadFailedNotice />
        <ConfigHydrationNotice />

        {showFirstRunCard && onShowFirstRun && (
          <FirstRunCard
            onGetStarted={onShowFirstRun}
            onDismiss={() => updateAppMeta({ firstRunCardDismissed: true })}
          />
        )}

        {sessions.length === 0 && !showFirstRunCard && (
          <div className="text-xs text-overlay0 text-center py-4">
            No active sessions.
          </div>
        )}

        {/* Sectioned sessions */}
        {sessionSectionData.map(({ section, groups: sectionGroups, looseSessions }) => (
          <div key={section.id} className="mb-1">
            <SessionSectionHeader
              section={section}
              collapsed={sessionSectionCollapsed[section.id]}
              flags={sessionSectionCollapsed[section.id] ? flagsOf([...sectionGroups.flatMap((g) => g.sessions), ...looseSessions]) : undefined}
              onToggleCollapse={() => setSessionSectionCollapsed((prev) => ({ ...prev, [section.id]: !prev[section.id] }))}
              onCloseAll={() => {
                closeSessionBatch([
                  ...sectionGroups.flatMap((g) => g.sessions),
                  ...looseSessions
                ].map((s) => s.id))
              }}
            />
            {/* A section's group headings and its Ungrouped heading nest one
                step under it, as Saved draws them, so a mid-list Ungrouped
                is not read as a top-level bucket (2.1.3-beta.33's VM review,
                finding 6). Its cards do not: every card in Running keeps
                the list's one left edge, whatever heading it is under (the
                owner's report on 2.1.3-beta.33: a section's cards sat 8px
                right of a group's, so the cards' left edges stepped in and
                out down the list). */}
            {!sessionSectionCollapsed[section.id] && (
              <div className="space-y-0.5" data-testid="running-section-body">
                {sectionGroups.map(({ group, sessions: groupSessions }) => (
                  <GroupBlock key={group.id} {...groupBlockOf(group.id)}>
                    <div className="ml-2">
                      <SessionGroupHeader
                        name={group.name}
                        collapsed={sessionGroupCollapsed[group.id]}
                        flags={sessionGroupCollapsed[group.id] ? flagsOf(groupSessions) : undefined}
                        onToggleCollapse={() => setSessionGroupCollapsed((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
                        onCloseAll={() => { closeSessionBatch(groupSessions.map((s) => s.id)) }}
                        isRenaming={renamingGroupId === group.id}
                        renameValue={renameValue}
                        renameRef={renameInputRef}
                        onRenameChange={setRenameValue}
                        onRenameFinish={handleFinishRename}
                        onRenameCancel={() => { setRenamingGroupId(null); setRenameValue('') }}
                        onStartRename={() => handleStartRename(group.id, group.name)}
                        onContextMenu={(e) => openRunningGroupMenu(e, group, groupSessions)}
                        drag={groupDragOf(group.id)}
                      />
                    </div>
                    {!sessionGroupCollapsed[group.id] && (
                      <div className="space-y-0.5">
                        {groupSessions.map(renderSessionRow)}
                      </div>
                    )}
                  </GroupBlock>
                ))}
                {/* #363: loose sessions in this section get an "Ungrouped"
                    heading only when a group sits above them; a section of
                    nothing but loose sessions stays bare. */}
                {sectionLooseHeaded(sectionGroups.length, looseSessions.length) ? (
                  <div className="mb-1">
                    <div className="ml-2">
                      <UngroupedSessionsHeader
                        collapsed={ungroupedSessionsCollapsed[section.id]}
                        flags={ungroupedSessionsCollapsed[section.id] ? flagsOf(looseSessions) : undefined}
                        onToggleCollapse={() => toggleUngroupedSessionsCollapsed(section.id)}
                      />
                    </div>
                    {!ungroupedSessionsCollapsed[section.id] && (
                      <div className="space-y-0.5">
                        {looseSessions.map(renderSessionRow)}
                      </div>
                    )}
                  </div>
                ) : (
                  looseSessions.map(renderSessionRow)
                )}
              </div>
            )}
          </div>
        ))}

        {/* Unsectioned grouped sessions */}
        {unsectionedSessionGroups.map(({ group, sessions: groupSessions }) => (
          <GroupBlock key={group.id} {...groupBlockOf(group.id)}>
            <SessionGroupHeader
              name={group.name}
              collapsed={sessionGroupCollapsed[group.id]}
              flags={sessionGroupCollapsed[group.id] ? flagsOf(groupSessions) : undefined}
              onToggleCollapse={() => setSessionGroupCollapsed((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
              onCloseAll={() => { closeSessionBatch(groupSessions.map((s) => s.id)) }}
              isRenaming={renamingGroupId === group.id}
              renameValue={renameValue}
              renameRef={renameInputRef}
              onRenameChange={setRenameValue}
              onRenameFinish={handleFinishRename}
              onRenameCancel={() => { setRenamingGroupId(null); setRenameValue('') }}
              onStartRename={() => handleStartRename(group.id, group.name)}
              onContextMenu={(e) => openRunningGroupMenu(e, group, groupSessions)}
              drag={groupDragOf(group.id)}
            />
            {!sessionGroupCollapsed[group.id] && (
              <div className="space-y-0.5">
                {groupSessions.map(renderSessionRow)}
              </div>
            )}
          </GroupBlock>
        ))}

        {/* Unsectioned ungrouped sessions — the loose tail. #363: headed
            "Ungrouped" (collapsible, close-all, same look as a group heading)
            only when something organised sits above it — a section or a group
            — so it stops reading as the tail of the last group, while a
            sidebar of nothing but loose sessions stays clean. Mirrors the
            loose-configs divider rule above. */}
        {unsectionedLooseHeaded ? (
          <div className="mb-1">
            <UngroupedSessionsHeader
              collapsed={ungroupedSessionsCollapsed['']}
              flags={ungroupedSessionsCollapsed[''] ? flagsOf(unsectionedUngroupedSessions) : undefined}
              onToggleCollapse={() => toggleUngroupedSessionsCollapsed('')}
            />
            {!ungroupedSessionsCollapsed[''] && (
              <div className="space-y-0.5">
                {unsectionedUngroupedSessions.map(renderSessionRow)}
              </div>
            )}
          </div>
        ) : (
          unsectionedUngroupedSessions.map(renderSessionRow)
        )}
      </div>
        <ListEdges listRef={runningListRef} onOverflow={setListOverflowing} />
      </div>

      {/* SSH Persistent (Phase 3), named Left running (2.1.3-beta.42), docked at the BOTTOM of
          the Running tab under Active Sessions. A sibling of the session
          scroller (which owns the flex-1), so it pins to the bottom rather than
          scrolling with the list. Renders nothing when the registry is empty.
          Mounted only while this tab is, which is also what arms/disarms the
          tier-1 host pings. */}
      <LeftRunningSection
        liveSessionIds={liveSessionIds}
        onRevealSession={(id) => {
          setActiveSession(id)
          // Belt-and-braces (the missed-copy guard): the section only exists
          // inside this tab, so a click already implies Running — but a resume
          // must never leave the user looking at a list the new tile is not in.
          selectPanelTab('running')
          onViewChange('sessions')
        }}
      />
      </div>
      )}{/* end Running tab */}

      {/* Ask Conductor, docked below the session list. Sibling of the scrollers
          (each tab's scroller is that tab's only flex-1 child), so it stays
          pinned to the bottom whichever tab is active. */}
      <AskConductorDock
        onOpened={() => onViewChange('sessions')}
        isActive={currentView === 'sessions' && !!askSession && activeSessionId === askSession.id}
        onShowTip={onShowTip}
      />

      {/* Session context menu */}
      {sideMenuEl}
      {runningGroupMenu && (
        <ItemMenu
          label="Group"
          items={runningHeadMenu({
            onRename: () => handleStartRename(runningGroupMenu.groupId, runningGroupMenu.name),
            onCloseAll: () => closeSessionBatch(runningGroupMenu.sessionIds),
          })}
          at={runningGroupMenu.at}
          onClose={() => setRunningGroupMenu(null)}
          testId="head-menu"
        />
      )}
      {sessionContextMenu && (() => {
        const s = sessions.find((s) => s.id === sessionContextMenu.sessionId)
        if (!s) return null
        const cfg = s.configId ? configs.find((c) => c.id === s.configId) : undefined
        // SSH → local-profile mapping (harmonise-remote): a mapped SSH session
        // gets the local-machine account affordances (claude.ai / Claude Code /
        // artifacts / sign-in). Undefined for a local/shell/non-Claude session,
        // and for an SSH session with no matching local profile.
        const sshProfileId = sshMappedProfileId(s, accountProfiles)
        // The LOCAL profile the account actions operate on: the session's own
        // profile for a local session (primary as the #269 fallback), the email-
        // mapped profile for a mapped SSH session. Undefined for a shell-only
        // session, and for an SSH session with no matching local profile — which
        // keeps the profile-scoped items hidden/off there, exactly as before.
        // Undefined for a Codex session too (P4.6, row 58): the primary fallback
        // made Claude's items act on another account there (claude-web-targets).
        const actionProfileId = claudeWebActionProfileId(s, primaryProfileId, accountProfiles)
        const codexWebId = codexWebActionAccountId(s, accountsSnapshot)
        const claudeMenu = claudeCodeMenuState(s, actionProfileId ? authByProfile[actionProfileId] : null, claudeOffForMenu, cliMachines)
        return (
          <SessionContextMenu
            x={sessionContextMenu.x}
            y={sessionContextMenu.y}
            from={sessionContextMenu.from}
            session={s}
            hasGroup={!!cfg?.groupId}
            onRename={() => handleStartSessionRename(s.id, s.customName?.trim() || s.label)}
            configPinned={cfg?.pinned}
            onPinConfig={cfg ? () => {
              togglePinned(cfg.id)
              trackUsage('sessions.pin-config')
              setSessionContextMenu(null)
            } : undefined}
            // #605: live per-session watchdog checks. Only offered when main
            // actually has a watcher armed for this session -- s.watchdog is
            // absent otherwise, so the block hides rather than offering a
            // toggle that would be a no-op. The menu stays open: these are
            // three independent switches and users flip more than one.
            watchdogChecks={s.watchdog?.checks}
            watchdogUnavailable={s.watchdog?.unavailable}
            onToggleWatchdogCheck={(key) => {
              const current = s.watchdog?.checks
              if (!current) return
              void window.electronAPI.watchdog.setChecks(s.id, { [key]: !current[key] })
              trackUsage('sessions.watchdog-check-toggle')
            }}
            onRemoveFromGroup={() => {
              if (cfg) moveConfigToGroup(cfg.id, undefined)
              setSessionContextMenu(null)
            }}
            onClose={() => {
              // item 4: persistent SSH sessions get the End-vs-Leave choice.
              requestCloseSession(sessionContextMenu.sessionId)
              setSessionContextMenu(null)
            }}
            onDismiss={() => setSessionContextMenu(null)}
            canSwitchAccount={canSwitchAccount}
            switchItems={menuSwitchItems}
            onSwitchAccount={(accountId) => {
              // Gates the multi-account tip's "you already do this" variant.
              trackUsage('accounts.switch-session-account')
              switchMenuAccount(s.id, accountId)
            }}
            // #216: account actions on the session itself. Gated to a local
            // session with a resolved account — an SSH session's browser and
            // credentials live on another machine, and a shell-only session has
            // no /login to run.
            hasWebSession={
              // Drives the "Open artifacts" enabled state (+ the authenticate
              // wording): does the acting profile hold a claude.ai web session.
              // The acting profile is the SSH-mapped local profile for a mapped
              // remote session, else the session's own (#269 primary fallback).
              !!actionProfileId && authByProfile[actionProfileId]?.web === 'active'
            }
            // 2.1.3-beta.42 (PARI42 PR 5, D7): whether it reads "Signed in" is where the session runs: this computer's state for a
            // session here, the machine's last read for one on a machine (cliSignInOf), the one rule the header's part reads.
            codeSignedIn={claudeMenu.codeSignedIn}
            codeNotChecked={claudeMenu.codeNotChecked}
            onOpenArtifacts={
              actionProfileId
                ? () => {
                    // Owner call 2026-08-26: this menu item has no chooser of
                    // its own — it silently follows the global open-target
                    // setting (window by default; the pane when chosen). The
                    // helper keeps the window path's error surfacing (#216's
                    // fix: a refusal must never be silent).
                    openArtifactsPerSetting(actionProfileId, s.id)
                  }
                : undefined
            }
            onAuthenticateWeb={
              actionProfileId
                ? () => { void authenticateWebForSession(actionProfileId, s.id) }
                : undefined
            }
            onSignInCode={
              // Local Claude keeps its exact gate (available even with no profile
              // yet — that is when you first need to sign in); a mapped SSH
              // session runs /login in its own (remote) terminal.
              (!s.shellOnly && s.sessionType === 'local' && (s.provider ?? 'claude') === 'claude') || sshProfileId
                ? () => {
                    // Restores what the old add-account flow actually DID: put the
                    // login in front of the user instead of telling them a command.
                    // /login is the in-session form, so it reuses this terminal and
                    // this account's config dir rather than starting anything new.
                    writeSessionInput(s.id, '/login\r')
                    onViewChange('sessions')
                  }
                : undefined
            }
            // P4.6 (row 58): a Codex session's own account's chatgpt.com
            // sign-in (codexWebActionAccountId: the account it runs under).
            onCodexWebSignIn={codexWebId ? () => { void authenticateCodexWebForSession(codexWebId, s.id) } : undefined}
            codexWebSignedIn={!!codexWebId && codexWebByAccount[codexWebId]?.status === 'active'}
            codexWebUnavailable={codexWebId ? codexWebByAccount[codexWebId]?.unavailable ?? null : null}
          />
        )
      })()}

      {showNewDialog && (
        <ConfigEditor
          onConfirm={handleCreateConfig}
          onCancel={() => setShowNewDialog(false)}
        />
      )}

      {editingConfig && (
        <ConfigEditor
          key={editingConfig.id}
          onConfirm={handleEditConfig}
          onCancel={() => setEditingConfig(null)}
          initial={editingConfig}
          liveSessionCount={runningCounts.get(editingConfig.id) ?? 0}
          // The same two doors as the row menu's: the editor closes first, so nothing it holds is left to save. Duplicate opens the copy.
          onDuplicate={() => { const copy = duplicateConfig(editingConfig.id); setEditingConfig(null); if (copy) requestEditConfig(copy); trackUsage('sessions.duplicate-config') }}
          onDelete={() => { const id = editingConfig.id; setEditingConfig(null); void handleDeleteConfig(id) }}
        />
      )}

      {editGuardConfig && (() => {
        const { liveCount, leftRunningCount } = configEditGuardState(editGuardConfig, runningCounts.get(editGuardConfig.id) ?? 0, detachedEntries)
        return (
          <ConfigEditGuardDialog
            label={editGuardConfig.label}
            liveCount={liveCount}
            leftRunningCount={leftRunningCount}
            onProceed={() => { setEditingConfig(editGuardConfig); setEditGuardConfig(null) }}
            onCancel={() => setEditGuardConfig(null)}
          />
        )
      })()}

    </aside>
  )
}
