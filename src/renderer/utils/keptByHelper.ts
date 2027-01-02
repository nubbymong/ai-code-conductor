import { useSessionStore } from '../stores/sessionStore'
import { persistSessionState } from '../session-persistence'

/**
 * 2.1.3-beta.19 section 1.2: main said this SSH tab's session is kept by the
 * session helper on machine `did` until it is ended (its flow state's `kept`,
 * at the start that went through the helper). The tab is marked at once, and
 * the saved set written now, so a crash keeps the mark: a marked tab never
 * starts on the usual SSH path. A tab that is not SSH, or is marked so
 * already, is left as it is.
 */
/**
 * How the session helper holds this SSH tab's
 * session, from main's flow state at its start (`anchored`, `noReattach`):
 * kept on the session (remoteAnchored, remoteNotKept) for its header pill
 * and its config's persistence chip. Not saved: each start says it again,
 * and one that says neither (or a start on the usual SSH path) clears it.
 * A tab that is not SSH is left as it is; nothing changes when nothing would.
 */
export function noteHelperHold(sessionId: string, hold: { anchored?: boolean; notKept?: boolean; conversations?: boolean; copyFull?: boolean }): void {
  const store = useSessionStore.getState()
  const s = store.sessions.find((x) => x.id === sessionId)
  if (!s || s.sessionType !== 'ssh') return
  const anchored = hold.anchored === true
  const notKept = hold.notKept === true
  // The conversation's copy (2.1.3-beta.44): a word that says neither yes nor no (the machine is away) keeps what was known.
  const copied = hold.conversations ?? (s.remoteConversations === true)
  const full = hold.conversations === undefined ? s.remoteCopyFull === true : hold.copyFull === true
  if ((s.remoteAnchored === true) === anchored && (s.remoteNotKept === true) === notKept && (s.remoteConversations === true) === copied && (s.remoteCopyFull === true) === full) return
  store.updateSession(sessionId, { remoteAnchored: anchored ? true : undefined, remoteNotKept: notKept ? true : undefined, remoteConversations: copied ? true : undefined, remoteCopyFull: full ? true : undefined })
}

export function markKeptByHelper(sessionId: string, did: string): void {
  if (!/^[0-9a-f]{32}$/.test(did)) return
  const store = useSessionStore.getState()
  const s = store.sessions.find((x) => x.id === sessionId)
  if (!s || s.sessionType !== 'ssh') return
  if (s.remoteVia === 'helper' && s.remoteDid === did) return
  store.updateSession(sessionId, { remoteVia: 'helper', remoteDid: did })
  void persistSessionState()
}
