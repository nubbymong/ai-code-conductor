import type { DetachedRemote } from '../../shared/types'
import type { RemoteKeptSession } from '../../shared/remote-machines'
import type { TerminalConfig } from '../stores/configStore'
import { pairDetachedEntry } from './detachedRemotes'
import { unavailableAssistantOf } from '../../shared/providers/ids'
import type { RowTone } from './machineList'

/** One kept session's row on its machine's card (2.1.3-beta.19 section 1.2):
 *  its name, whether a tab is open on it, and the saved config Re-attach opens
 *  it through (none: End only). */
export interface KeptRow {
  session: RemoteKeptSession
  label: string
  /** A tab of this app is open on it now: never Re-attach here; End here only
   *  while that tab is not attached to it (one attached is ended from its tab). */
  open: boolean
  config: TerminalConfig | undefined
}

/** The rows for a machine's listed sessions: a left-running entry names the
 *  session and pairs it with its config; a tab of this app open on it marks it open. */
export function keptRows(sessions: readonly RemoteKeptSession[], entries: readonly DetachedRemote[], configs: TerminalConfig[], openIds: ReadonlySet<string>, openLabels: ReadonlyMap<string, string>): KeptRow[] {
  return sessions.map((s) => {
    const id = s.appSessionId
    const entry = id ? entries.find((e) => e.sessionId === id) : undefined
    const pairing = entry ? pairDetachedEntry(entry, configs) : undefined
    const open = !!id && openIds.has(id)
    const label = (id && openLabels.get(id)) || entry?.label || (id ? `Session ${id.slice(0, 8)}` : 'A session')
    // A config of an assistant this version does not have opens nothing, so its session is not offered Re-attach.
    const config = pairing?.kind === 'paired' && unavailableAssistantOf(pairing.config) === undefined ? pairing.config : undefined
    return { session: s, label, open, config }
  })
}

/** What a kept session's row says (2.1.3-beta.32
 *  lane L6, #565: words only, no sentence): first whether a tab of this app
 *  shows the session ("In a tab", "No tab"), then whatever else is true,
 *  after a comma. Which state it is in is decided as before. */
export interface KeptState {
  tone: RowTone
  text: string
}

export function keptState(r: Pick<KeptRow, 'open' | 'session'>): KeptState {
  const s = r.session
  if (!s.running) return { tone: 'none', text: r.open ? 'In a tab, ended' : 'No tab, ended' }
  if (r.open) return s.attached ? { tone: 'ok', text: 'In a tab' } : { tone: 'warn', text: 'In a tab, detached' }
  return s.untilEnded ? { tone: 'info', text: 'No tab' } : { tone: 'warn', text: 'No tab, ends soon' }
}
