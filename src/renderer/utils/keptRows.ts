import type { DetachedRemote } from '../../shared/types'
import type { RemoteKeptSession } from '../../shared/remote-machines'
import type { TerminalConfig } from '../stores/configStore'
import { pairDetachedEntry } from './detachedRemotes'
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
    return { session: s, label, open, config: pairing?.kind === 'paired' ? pairing.config : undefined }
  })
}

/** What a kept session's row says (2.1.3-beta.23, aicc_planning#464, the
 *  approved mockup's one-line rows): a dot, a few words, and the sentence the
 *  row said before as its hover text. */
export interface KeptState {
  tone: RowTone
  text: string
  more: string
}

/** Planning #518 (the approved mockup "machines-uniform" v4, section 4):
 *  the words say first whether a tab of this app shows the session ("In a
 *  tab", "No tab"), then whatever else is true, after a comma. Which state it
 *  is in is decided as before; the sentence is the hover text, and what a
 *  screen reader hears after the words. */
export function keptState(r: Pick<KeptRow, 'open' | 'session'>): KeptState {
  const s = r.session
  const said = r.open
    ? (s.attached ? 'Open in a tab of this app' : 'Open in a tab that is not attached to it')
    : s.untilEnded ? 'Kept until you end it' : 'Ends two minutes after its tab went'
  if (!s.running) return { tone: 'none', text: `${r.open ? 'In a tab' : 'No tab'}, ended`, more: `${said}. Its program has ended.` }
  if (r.open) return s.attached ? { tone: 'ok', text: 'In a tab', more: `${said}.` } : { tone: 'warn', text: 'In a tab, detached', more: `${said}. End it here.` }
  return s.untilEnded ? { tone: 'info', text: 'No tab', more: `${said}.` } : { tone: 'warn', text: 'No tab, ends soon', more: `${said}.` }
}
