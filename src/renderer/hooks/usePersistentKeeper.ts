import { useCallback } from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { useDetachedRemotesStore } from '../stores/detachedRemotesStore'
import { matchDetachedRemotes, type LaunchableConfig } from '../utils/detachedRemotes'
import { persistentKeeperOf, type PersistentKeeper } from '../components/sidebar/transportBadge'

/**
 * What keeps a saved config's persistent sessions, for its SSH-Persistent
 * chip's title (2.1.3-beta.19 section 1.2, the Rocky host line's finding 2):
 * one rule (transportBadge.ts persistentKeeperOf) for every surface that shows
 * a config's chip, the Saved rows, Quick Start and the Multi Spawn start-up
 * page, from the open tabs' marks and the left-running registry (the remote
 * sessions switch, read too until 2.1.3-beta.38, is gone). Answers a lookup,
 * so a list can ask it once per config.
 */
export function usePersistentKeeper(): (config: LaunchableConfig) => PersistentKeeper {
  const sessions = useSessionStore((s) => s.sessions)
  const entries = useDetachedRemotesStore((s) => s.entries)
  return useCallback((config: LaunchableConfig): PersistentKeeper => persistentKeeperOf({
    // planning #489's review: a tab through the helper not kept marks its config so.
    openTabs: (sessions ?? []).filter((x) => x.configId !== undefined && x.configId === config.id && x.sessionType === 'ssh').map((x) => x.remoteVia ?? (x.remoteNotKept === true ? 'notKept' : undefined)),
    leftRunning: matchDetachedRemotes(entries ?? [], config).map((e) => e.mux),
  }), [sessions, entries])
}
