/**
 * aicc_planning#570 (beta.33 lane V5): a Switch Account that carries the
 * conversation of a tab on another machine keeps its background workflows
 * resumable, as sessions/carried-journals.ts does for a tab on this computer.
 *
 * The tab's start on the new account resumes the conversation by id
 * (`--resume <old id>`); Claude Code goes on under a new id there, and names
 * it in the tab's hook events, with the transcript path. The first other id
 * a hook event names, with its transcript in a plain project folder, has the
 * old id's `subagents/` copied under it there by the fixed `journals` script
 * (remote-helper/scripts.ts, scripts-windows.ts), which holds every rule of
 * the copy on the machine: a copy, never a link; nothing replaced; no link
 * followed or written through; only that conversation's folder, only inside
 * the projects folder of the CLI's own folder there. A helper tab and an SSH
 * Persistent tab both start here (remote-helper/index.ts), so both carry.
 *
 * Armed only by such a start: a tab's start on another account than the one
 * its conversation last ran on (the machine's own sign-in counts as one),
 * resuming a conversation by id. A new id that never comes runs nothing; a
 * Switch back after Claude Code's own question was answered with Exit is a
 * start on the account the conversation last ran on, so it arms nothing. A
 * prompt on the carried id itself (UserPromptSubmit naming it) shows the CLI
 * stayed on it: disarmed, so no later id (a /clear) takes its journals. One
 * exec at a time per tab; an answer that a later event may change
 * (`waiting`: the new transcript is not there yet; the machine not reached)
 * keeps it armed, for at most REMOTE_CARRY_TRIES execs. Never throws.
 */
import { CONVERSATION_ID_RE, PROJECT_FOLDER_RE, transcriptNamed, type CarryLaunch } from '../sessions/carried-journals'
import { PLAIN_NAME_RE } from './scripts'
import { windowsScriptInput } from './scripts-windows'
import { newNonce, readScriptResult, runScript, sshFailure, type SshRunner, type SshTarget } from './ssh-exec'
import { scriptHostOf, type RemoteMachineRecord } from './machines'
import { hostFlavour } from './host-flavour'

/** The most `journals` execs one switch runs. */
export const REMOTE_CARRY_TRIES = 6
/** One `journals` exec's time on the machine: a copy of at most CARRY_MAX_BYTES. */
export const JOURNALS_EXEC_MS = 120_000

/** What one exec did. `unreached`: ssh did not get an answer. */
export type RemoteCarryOutcome =
  | { done: 'copied'; files: number; kept: number; skipped: number; failed: number; stopped?: string }
  | { done: 'waiting' }
  | { done: 'nothing'; why: string }
  | { done: 'refused'; why: string }
  | { done: 'unreached'; why: string }

/** What a `journals` exec needs of the app. */
export interface JournalsContext {
  runner: SshRunner
  installId: string
}

const targetOf = (m: Pick<RemoteMachineRecord, 'host' | 'port' | 'user'>): SshTarget => ({ host: m.host, port: m.port, user: m.user })
/** A count the script printed: a plain number, else 0. */
const count = (v: string | undefined): number => (v !== undefined && /^[0-9]{1,12}$/.test(v) ? Number(v) : 0)
/** A word the script printed (its `why`, `stopped`): a plain word, else none. */
const word = (v: string | undefined): string => (v !== undefined && /^[a-z-]{1,40}$/.test(v) ? v : '')

/**
 * Runs `journals` on machine `m`: `<home>/projects/<folder>/<from>/subagents/`
 * copied under `<to>/subagents/` there. Values that are not the script's own
 * shape are refused here, before ssh starts. Never throws.
 */
export async function carryOnMachine(ctx: JournalsContext, m: RemoteMachineRecord, home: string, folder: string, from: string, to: string): Promise<RemoteCarryOutcome> {
  try {
    if (!PLAIN_NAME_RE.test(home)) return { done: 'refused', why: 'bad-home-folder' }
    if (!PROJECT_FOLDER_RE.test(folder)) return { done: 'refused', why: 'bad-folder' }
    if (!CONVERSATION_ID_RE.test(from) || !CONVERSATION_ID_RE.test(to)) return { done: 'refused', why: 'bad-id' }
    if (from.toLowerCase() === to.toLowerCase()) return { done: 'refused', why: 'same-id' }
    const nonce = newNonce()
    const values = [nonce, m.did, ctx.installId, home, folder, from, to]
    const windows = hostFlavour(m) === 'windows'
    const r = await runScript(ctx.runner, targetOf(m), 'journals', values, { ...(windows ? { stdin: windowsScriptInput('journals', values) } : {}), timeoutMs: JOURNALS_EXEC_MS, host: scriptHostOf(m) })
    const failed = sshFailure(r)
    if (failed) return { done: 'unreached', why: failed }
    const result = readScriptResult(r.stdout, nonce)
    if (!result) return { done: 'unreached', why: 'no answer' }
    if (!result.ok) return { done: 'refused', why: word(result.refused ?? undefined) || 'refused' }
    const v = result.values
    const done = v.get('carried')
    if (done === 'waiting') return { done: 'waiting' }
    if (done === 'nothing') return { done: 'nothing', why: word(v.get('why')) || 'unknown' }
    if (done !== 'copied') return { done: 'unreached', why: 'no answer' }
    const stopped = word(v.get('stopped'))
    return { done: 'copied', files: count(v.get('files')), kept: count(v.get('kept')), skipped: count(v.get('skipped')), failed: count(v.get('failed')), ...(stopped ? { stopped } : {}) }
  } catch (err) {
    return { done: 'refused', why: `not run: ${(err as Error).message.slice(0, 200)}` }
  }
}

/** One log line's words for an outcome. */
export function describeRemoteOutcome(o: RemoteCarryOutcome): string {
  if (o.done === 'copied') return `copied ${o.files} file(s), kept ${o.kept} already there, skipped ${o.skipped}, failed ${o.failed}${o.stopped ? `, stopped at its ${o.stopped} bound` : ''}`
  return o.done === 'waiting' ? 'waiting (no transcript yet)' : `${o.done} (${o.why})`
}

/** A start of a tab through the helper, as the carry reads it: its account
 *  (`''`: the machine's own sign-in), the conversation it resumes by id, and
 *  the exec that copies on its machine. */
export interface RemoteCarryLaunch extends CarryLaunch {
  carry: (from: string, folder: string, to: string) => Promise<RemoteCarryOutcome>
}

interface RemoteArmed { from: string; busy: boolean; tries: number; carry: RemoteCarryLaunch['carry'] }

const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/**
 * The tabs through the helper: each tab's latest start's account, the account
 * its conversation last ran on, and the carry a switch armed. `launched` at
 * every start of a tab (null for one that carries nothing: a provider with no
 * companion folder, a sign-in tab), `reported` with each conversation id a
 * hook event named and that event's transcript path, `prompted` with the id a
 * UserPromptSubmit named, `forget` when the tab closes.
 */
export class RemoteJournalCarries {
  private readonly accounts = new Map<string, string>()
  /** The account of the start that last named a conversation it runs: every
   *  event but a switched start's naming of the id it carries, which the CLI
   *  may name before it goes on under a new one. */
  private readonly ranOn = new Map<string, string>()
  private readonly armed = new Map<string, RemoteArmed>()
  constructor(private readonly log?: (msg: string) => void) {}

  /** Whether a carry is armed for the tab (tests, diagnostics). */
  isArmed(tabId: string): boolean { return this.armed.has(tabId) }

  launched(tabId: string, launch: RemoteCarryLaunch | null): void {
    // The account the conversation last ran on; a tab no event named one for yet: its start before.
    const before = this.ranOn.get(tabId) ?? this.accounts.get(tabId)
    this.armed.delete(tabId)
    if (!launch) { this.accounts.delete(tabId); this.ranOn.delete(tabId); return }
    this.accounts.set(tabId, launch.account)
    if (before === undefined || before === launch.account) return
    if (typeof launch.resumes !== 'string' || !CONVERSATION_ID_RE.test(launch.resumes)) return
    this.armed.set(tabId, { from: launch.resumes, busy: false, tries: 0, carry: launch.carry })
    this.log?.(`[journals] ${tabId}: switched account on conversation ${launch.resumes} on its machine; its workflow journals go under the new id it reports`)
  }

  /** A hook event of the tab named conversation `id`, with `transcriptPath`.
   *  A promise of what the exec did when this report ran one; null when it
   *  ran none. Never rejects. */
  reported(tabId: string, id: string, transcriptPath: unknown): Promise<RemoteCarryOutcome> | null {
    const account = this.accounts.get(tabId)
    if (account === undefined || typeof id !== 'string') return null
    const a = this.armed.get(tabId)
    const onCarried = a !== undefined && sameId(id, a.from)
    if (!onCarried) this.ranOn.set(tabId, account)
    if (!a || a.busy || onCarried) return null
    const named = transcriptNamed(transcriptPath)
    if (!named || !sameId(named.id, id)) return null
    a.busy = true
    a.tries++
    return (async (): Promise<RemoteCarryOutcome> => {
      let outcome: RemoteCarryOutcome
      try {
        outcome = await a.carry(a.from, named.folder, named.id)
      } catch (err) {
        outcome = { done: 'unreached', why: (err as Error).message.slice(0, 200) }
      }
      // An answer a later event may change keeps the carry armed, a bounded number of times.
      const again = (outcome.done === 'waiting' || outcome.done === 'unreached') && a.tries < REMOTE_CARRY_TRIES
      if (this.armed.get(tabId) === a) {
        if (again) a.busy = false
        else this.armed.delete(tabId)
      }
      this.log?.(`[journals] ${tabId}: ${a.from} -> ${named.id} on its machine: ${describeRemoteOutcome(outcome)}`)
      return outcome
    })()
  }

  /** A UserPromptSubmit of the tab named conversation `id`. When it is the
   *  carried id, the CLI stayed on that conversation: no later id takes its
   *  journals, and that is the account it runs on. */
  prompted(tabId: string, id: string): void {
    const a = this.armed.get(tabId)
    const account = this.accounts.get(tabId)
    if (!a || account === undefined || typeof id !== 'string' || !sameId(id, a.from)) return
    this.armed.delete(tabId)
    this.ranOn.set(tabId, account)
    this.log?.(`[journals] ${tabId}: stayed on conversation ${a.from} on its machine after the switch; nothing to carry`)
  }

  forget(tabId: string): void {
    this.accounts.delete(tabId)
    this.ranOn.delete(tabId)
    this.armed.delete(tabId)
  }
}
