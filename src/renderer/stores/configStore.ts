import { create } from 'zustand'
import { saveConfigNow, saveConfigDebounced, waitOnFlush } from '../utils/config-saver'
import { useAppMetaStore } from './appMetaStore'
import type { ProviderId, ClaudeOptions, CodexOptions, TerminalOptions, SshRuntime } from '../../shared/types'
import type { IdentityColorKey } from '../../shared/identity-colors'
import { generateId } from '../utils/id'
import { reorderWithinScope, type DropPlace } from '../utils/reorderWithinScope'

// Re-export provider types so callers can import from a single place
export type { ProviderId, ClaudeOptions, CodexOptions, TerminalOptions }

export interface TerminalConfig {
  id: string
  label: string
  workingDirectory: string
  color: string
  /** V2 identity colour: stable palette key. Authoritative over `color` at render time. */
  identityColorKey?: IdentityColorKey
  /** Pre-migration raw `color`, retained only when this record was migrated. */
  legacyColor?: string
  sessionType: 'local' | 'ssh'
  shellOnly?: boolean  // Don't run Claude, just open a shell
  /** Terminal-only launcher options (command / args / secret / elevated). */
  terminalOptions?: TerminalOptions
  groupId?: string     // Group this config belongs to
  sectionId?: string   // Section this config belongs to (only used when ungrouped)
  partnerTerminalPath?: string  // Optional partner shell terminal path
  partnerElevated?: boolean     // Run partner terminal as admin (requires gsudo)
  sshConfig?: {
    host: string
    port: number
    username: string
    remotePath: string
    hasPassword?: boolean
    postCommand?: string      // Command to run after SSH connects (e.g., docker exec)
    hasSudoPassword?: boolean // Whether sudo password is needed for postCommand
    dockerContainer?: string  // Docker container name (enables docker cp for screenshots)
    containerRef?: string     // 2.1.3-beta.39: a container under the config's machine (SshConfig.containerRef)
    runtime?: SshRuntime      // item e: structured container runtime (supersedes free-text docker postCommand)
    detachable?: boolean      // item 1: "Detachable" persistent tmux session (default ON; only false disables)
    remoteOs?: 'auto' | 'unix' | 'windows'  // item 3: remote OS (windows = prototype Windows setup path)
  }
  pinned?: boolean
  /**
   * Allow Multi Spawn (phase 4): this config may run SEVERAL copies at once.
   * Absent/false = off — a launch is refused while any session of this config
   * is live, and the config cannot be picked in select mode while running.
   *
   * TRI-STATE on disk (phase 4.1), and only the startup migration cares which
   * of the two off-states this is:
   *   undefined — never chosen; the migration may grandfather it on.
   *   true      — on.
   *   false     — explicitly declined; the migration must never touch it.
   * Every other reader treats false and undefined identically (`!== true`).
   * See utils/multiSpawn.ts for the save rule and the migration predicate.
   */
  allowMultiSpawn?: boolean
  /**
   * How many copies the row's ×N control launches. Only meaningful with
   * `allowMultiSpawn`; absent => MULTI_SPAWN_DEFAULT_COUNT (2). Clamped 1-9 at
   * read time (`resolveMultiSpawnCount`) so a hand-edited file cannot spawn a
   * hundred sessions.
   */
  multiSpawnCount?: number
  machineName?: string // Identifies which machine this session runs on
  /** v1.5.19: account profile a session spawned from this config runs under
   *  (drives CLAUDE_CONFIG_DIR at PTY spawn). Absent = the bare default account. */
  profileId?: string
  /**
   * P9.3 (#280): persisted GitHub integration on the CONFIG template so any
   * session spawned from it inherits the activation + repo + auth profile.
   * Previously the integration only lived on the live SavedSession (in
   * session-state.json) and was lost the moment that session ended; spawning
   * a fresh session from the same config required re-enabling every time.
   * SessionGitHubConfig.save() now writes the patch back here too whenever
   * the session has a configId, so the template stays in sync.
   */
  githubIntegration?: import('../../shared/github-types').SessionGitHubIntegration
  // Provider discriminator + sub-options
  provider: ProviderId
  claudeOptions?: ClaudeOptions
  codexOptions?: CodexOptions
  /** WP2: the provider account a session of this config runs under (Codex
   *  only) -- an opaque registry id, never a path or a credential. Absent =
   *  the provider default at launch. */
  providerAccountId?: string
  // Legacy top-level fields -- kept for backward compat during migration; read from claudeOptions after P1.2
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  model?: string
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  legacyVersion?: {
    enabled: boolean
    version: string
  }
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  agentIds?: string[]  // Selected agent template IDs
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  effortLevel?: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultracode' // Claude Code --effort flag
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  disableAutoMemory?: boolean // Disable CLAUDE.md auto-memory writes
}

export interface ConfigGroup {
  id: string
  name: string
  collapsed?: boolean
  sectionId?: string   // Section this group belongs to
}

export interface ConfigSection {
  id: string
  name: string
  collapsed?: boolean
}

interface ConfigState {
  configs: TerminalConfig[]
  groups: ConfigGroup[]
  sections: ConfigSection[]
  isLoaded: boolean
  /** `sectionsToWrite`: the lists given are sections of an earlier version mapped into groups, not yet on the disk. */
  hydrate: (configs: TerminalConfig[], groups: ConfigGroup[], sections: ConfigSection[], sectionsToWrite?: boolean) => void
  addConfig: (config: TerminalConfig) => void
  updateConfig: (id: string, updates: Partial<TerminalConfig>) => void
  removeConfig: (id: string) => void
  addGroup: (group: ConfigGroup) => void
  renameGroup: (groupId: string, name: string) => void
  removeGroup: (groupId: string) => void
  toggleGroupCollapsed: (groupId: string) => void
  moveConfigToGroup: (configId: string, groupId: string | undefined) => void
  addSection: (section: ConfigSection) => void
  renameSection: (sectionId: string, name: string) => void
  removeSection: (sectionId: string) => void
  toggleSectionCollapsed: (sectionId: string) => void
  moveGroupToSection: (groupId: string, sectionId: string | undefined) => void
  moveConfigToSection: (configId: string, sectionId: string | undefined) => void
  togglePinned: (configId: string) => void
  duplicateConfig: (configId: string) => TerminalConfig | undefined
  /** Put the configs in a new order (the sidebar's drag and Alt+Up/Down).
   *  Only a reorder: `reordered` must hold exactly the configs
   *  the store holds, each once, or nothing changes, so an order built from an
   *  older list can neither drop nor repeat a config. Each config keeps the
   *  store's own (newest) record; only the order is taken from `reordered`. */
  reorderConfigs: (reordered: TerminalConfig[]) => void
  /** 2.1.3-beta.37 lane DR37: move group `dragId` just before or after
   *  `targetId` among the groups one sidebar list draws (`scopeIds`: the
   *  groups of one section, or the groups in no section), by the sidebar's
   *  drag of a group header or Alt+Up/Down on it. The move is offered only
   *  when it changes the order of that list (utils/reorderWithinScope), and
   *  is made as a move of `dragId` alone on the live array at the moment of
   *  the call: the two tabs draw overlapping sets of groups, so every other
   *  pair of groups keeps its order in each of them, and each record keeps
   *  its newest fields. The cards follow, as both lists and the tab bar
   *  draw a group's cards where the group is (lib/sessionOrder.ts). Saves
   *  config-groups.json in the new order: the same file and shape every
   *  earlier version wrote and reads, so a stored order is read as it is.
   *  Returns whether anything moved; a no-op saves nothing. */
  reorderGroups: (scopeIds: ReadonlySet<string> | undefined, dragId: string, targetId: string, place: DropPlace) => boolean
}

// The sections of an earlier version are mapped into groups at hydration (utils/foldSections), on the screen only. The first
// change to the configs or the groups writes what the screen shows first: the groups, then the configs, each only when the
// one before is on the disk, then the mark that ends the mapping. The change, and any made meanwhile, are written after it.
let foldToWrite = false
let writesUnderWay: Promise<void> | null = null

async function writeFold(groups: ConfigGroup[], configs: TerminalConfig[]): Promise<void> {
  if ((await saveConfigNow('configGroups', groups)) === true && (await saveConfigNow('configs', configs)) === true) {
    useAppMetaStore.getState().update({ sectionsFolded: true })
  } else {
    // Refused or failed: nothing is marked, and the next change writes it all again.
    foldToWrite = true
  }
}

/** Every write of the configs and the groups. `soon` is the debounced way, for what is pressed over and over. */
function write(key: 'configs' | 'configGroups', data: TerminalConfig[] | ConfigGroup[], soon = false): void {
  const save = (): void => {
    if (soon) saveConfigDebounced(key, data)
    else void saveConfigNow(key, data)
  }
  if (foldToWrite) {
    foldToWrite = false
    // Every change calls here before it is applied: what the store holds is what the screen shows.
    const { groups, configs } = useConfigStore.getState()
    writesUnderWay = writeFold(groups, configs)
  }
  if (!writesUnderWay) return save()
  const next = writesUnderWay.then(save)
  writesUnderWay = next
  waitOnFlush(next)
  void next.then(() => { if (writesUnderWay === next) writesUnderWay = null })
}

export const useConfigStore = create<ConfigState>((set, get) => ({
  configs: [],
  groups: [],
  sections: [],
  isLoaded: false,

  hydrate: (configs, groups, sections, sectionsToWrite = false) => {
    foldToWrite = sectionsToWrite
    writesUnderWay = null
    set({ configs, groups, sections, isLoaded: true })
  },

  addConfig: (config) =>
    set((state) => {
      const configs = [...state.configs, config]
      write('configs', configs)
      return { configs }
    }),

  updateConfig: (id, updates) =>
    set((state) => {
      const configs = state.configs.map((c) => (c.id === id ? { ...c, ...updates } : c))
      write('configs', configs)
      return { configs }
    }),

  removeConfig: (id) =>
    set((state) => {
      const configs = state.configs.filter((c) => c.id !== id)
      write('configs', configs)
      return { configs }
    }),

  addGroup: (group) =>
    set((state) => {
      const groups = [...state.groups, group]
      write('configGroups', groups)
      return { groups }
    }),

  renameGroup: (groupId, name) =>
    set((state) => {
      const groups = state.groups.map((g) => (g.id === groupId ? { ...g, name } : g))
      write('configGroups', groups)
      return { groups }
    }),

  removeGroup: (groupId) =>
    set((state) => {
      // Ungroup all configs in this group
      const configs = state.configs.map((c) =>
        c.groupId === groupId ? { ...c, groupId: undefined } : c
      )
      const groups = state.groups.filter((g) => g.id !== groupId)
      write('configs', configs)
      write('configGroups', groups)
      return { configs, groups }
    }),

  toggleGroupCollapsed: (groupId) =>
    set((state) => {
      const groups = state.groups.map((g) =>
        g.id === groupId ? { ...g, collapsed: !g.collapsed } : g
      )
      write('configGroups', groups, true)
      return { groups }
    }),

  moveConfigToGroup: (configId, groupId) =>
    set((state) => {
      const configs = state.configs.map((c) =>
        c.id === configId ? { ...c, groupId } : c
      )
      write('configs', configs)
      return { configs }
    }),

  addSection: (section) =>
    set((state) => {
      const sections = [...state.sections, section]
      saveConfigNow('configSections', sections)
      return { sections }
    }),

  renameSection: (sectionId, name) =>
    set((state) => {
      const sections = state.sections.map((s) => (s.id === sectionId ? { ...s, name } : s))
      saveConfigNow('configSections', sections)
      return { sections }
    }),

  removeSection: (sectionId) =>
    set((state) => {
      // Unset sectionId on all groups and configs in this section
      const groups = state.groups.map((g) =>
        g.sectionId === sectionId ? { ...g, sectionId: undefined } : g
      )
      const configs = state.configs.map((c) =>
        c.sectionId === sectionId ? { ...c, sectionId: undefined } : c
      )
      const sections = state.sections.filter((s) => s.id !== sectionId)
      write('configGroups', groups)
      write('configs', configs)
      saveConfigNow('configSections', sections)
      return { groups, configs, sections }
    }),

  toggleSectionCollapsed: (sectionId) =>
    set((state) => {
      const sections = state.sections.map((s) =>
        s.id === sectionId ? { ...s, collapsed: !s.collapsed } : s
      )
      saveConfigDebounced('configSections', sections)
      return { sections }
    }),

  moveGroupToSection: (groupId, sectionId) =>
    set((state) => {
      const groups = state.groups.map((g) =>
        g.id === groupId ? { ...g, sectionId } : g
      )
      write('configGroups', groups)
      return { groups }
    }),

  moveConfigToSection: (configId, sectionId) =>
    set((state) => {
      const configs = state.configs.map((c) =>
        c.id === configId ? { ...c, sectionId } : c
      )
      write('configs', configs)
      return { configs }
    }),

  togglePinned: (configId) =>
    set((state) => {
      const configs = state.configs.map((c) =>
        c.id === configId ? { ...c, pinned: !c.pinned } : c
      )
      write('configs', configs)
      return { configs }
    }),

  reorderConfigs: (reordered) =>
    set((state) => {
      if (reordered.length !== state.configs.length) return state
      const current = new Map(state.configs.map((c) => [c.id, c]))
      const configs: TerminalConfig[] = []
      for (const r of reordered) {
        const c = current.get(r.id)
        if (!c) return state
        current.delete(r.id)
        configs.push(c)
      }
      if (configs.every((c, i) => c === state.configs[i])) return state
      write('configs', configs)
      return { configs }
    }),

  reorderGroups: (scopeIds, dragId, targetId, place) => {
    const live = get().groups
    // The check only: a move is made when it changes the order of the list
    // drawn, both ends in it. Its slot permutation is not applied, because
    // the tabs draw overlapping sets of groups (Running only those with a
    // session), and permuting Running's slots would move a group drawn only
    // in Saved past another.
    if (!reorderWithinScope(live, scopeIds, dragId, targetId, place)) return false
    // One group moves, so every other pair keeps its order in every view.
    const groups = live.slice()
    const [moved] = groups.splice(groups.findIndex((g) => g.id === dragId), 1)
    const at = groups.findIndex((g) => g.id === targetId)
    groups.splice(place === 'before' ? at : at + 1, 0, moved)
    write('configGroups', groups)
    set({ groups })
    return true
  },

  duplicateConfig: (configId) => {
    const state = useConfigStore.getState()
    const original = state.configs.find((c) => c.id === configId)
    if (!original) return undefined
    const id = generateId()
    const copy: TerminalConfig = {
      ...original,
      id,
      label: original.label + ' (copy)',
      pinned: undefined,
      // Nothing is stored under the copy's id: the three flags that say a password,
      // a sudo password or a secret argument is, start cleared.
      sshConfig: original.sshConfig ? { ...original.sshConfig, hasPassword: undefined, hasSudoPassword: undefined } : undefined,
      terminalOptions: original.terminalOptions ? { ...original.terminalOptions, hasSecretArg: undefined } : undefined,
    }
    const configs = [...state.configs, copy]
    write('configs', configs)
    useConfigStore.setState({ configs })
    return copy
  }
}))
