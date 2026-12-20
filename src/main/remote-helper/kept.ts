/**
 * The sessions the session helper keeps on a machine (2.1.3-beta.19 section
 * 1.2; ADR-030 S25's second session kind, D13; protocol change 14).
 *
 * A holder is one of two kinds. A plain SSH tab's has today's away clock (two
 * minutes, scripts.ts REMOTE_AWAY_SECS) and today's record. An SSH Persistent
 * tab's runs until it is ended (`hold --until-ended`): it ends with its CLI,
 * at term.end, or with the host, and its record says so with
 * `"lifetime":"until-ended"` and `"away":null` (section 1.1's contract with
 * this section). List mode prints both kinds; the app reads exactly those two
 * shapes with section 1.1's protocol.ts readRecord and readListing, which
 * refuse every other mix.
 *
 * List mode is asked once per added machine at start-up and when the Machines
 * page opens (no daemon, no polling), and for a left-running entry's liveness;
 * End goes to one holder over a link of its own. The exec is scripts.ts
 * `list`, list mode and nothing else: from 2.1.3-beta.25
 * it removes no session folder and no helper copy, since it runs on
 * connections the user did not start for a clean-up (from 2.1.3-beta.19 to
 * 2.1.3-beta.24 it was a script of its own, `sessions`, that also removed the
 * session folders whose holder was gone). List mode itself still drops the
 * store's records of holders that have ended, with their socket files, and
 * the store's old temporary files. A folder a quit left goes, named, at the
 * next Check.
 *
 * This file imports nothing of Electron.
 */
import { readListing, type HolderRecord } from '../session-helper/protocol'
import type { RemoteKeptSession, RemoteMachineSessions } from '../../shared/remote-machines'
import { reasonDataText } from '../../shared/machine-reason-words'
import { launchFailure, launchHash, scriptHostOf, type RemoteMachineRecord } from './machines'
import { hostHelperOs } from './host-flavour'
import { LABEL_RE } from './scripts'
import { afterHashLine, newNonce, notStartedLogLine, reachOf, runScript, sshFailure, type SshRunner } from './ssh-exec'
import type { ReachState } from '../../shared/machine-reach'
import { keptSessionAccount, noteMachineListing } from '../session-accounts'

/** 2.1.3-beta.30 (plan lane L6; L5's hand-off 1): the script host machine
 *  `m`'s execs name (host-scripts.ts ScriptHost), as its Check's execs name
 *  it, so a Windows machine runs the Windows table's script, never the sh
 *  one. Lane L6's second fix round (review NIT F12): machines.ts's own
 *  function, the one definition, re-exported for this file's importers. */
export { scriptHostOf }

/** Whether a holder runs until it is ended (its record's `lifetime`), not by an away clock. */
export const untilEnded = (r: HolderRecord): boolean => r.lifetime === 'until-ended'

/** What list mode on one machine needs. */
export interface KeptDeps {
  runner: SshRunner
  installId: string
  log: (message: string) => void
}

/**
 * One machine's sessions by list mode, or why they were not read.
 * 2.1.3-beta.42 (lane REACH41, PR 1): a listing that failed in ssh itself also
 * says how far it got (`how`, src/shared/machine-reach.ts); one the launcher or
 * the helper failed on does not, the machine having been reached.
 */
export type KeptListing = { ok: true; sessions: HolderRecord[] } | { ok: false; why: string; how?: ReachState }

/** List mode on machine `m` (scripts.ts `list`, the same exec Remove and a
 *  tab's start run), through the launcher's checks (machines.ts
 *  launchFailure, which names its refusal too). It
 *  removes no session folder and no helper copy there (list mode drops only
 *  the store's records of holders that have ended, with their socket files,
 *  and the store's old temporary files). */
export async function listKept(d: KeptDeps, m: RemoteMachineRecord, signal?: AbortSignal): Promise<KeptListing> {
  const target = { host: m.host, port: m.port, user: m.user }
  const nonce = newNonce()
  let r
  try {
    // 2.1.3-beta.30 (L5's hand-off 1): the machine's own table and the hash
    // its launchers check (machines.ts launchHash).
    r = await runScript(d.runner, target, 'list', [nonce, m.did, d.installId, m.helper.folder, launchHash(m)], { host: scriptHostOf(m), ...(signal ? { signal } : {}) })
  } catch (err) {
    return { ok: false, why: (err as Error).message }
  }
  if (r.notStarted) d.log(notStartedLogLine(m.host, r.stderr))
  const failed = sshFailure(r)
  if (failed) {
    const how = reachOf(r)
    return { ok: false, why: `${m.host} could not be reached: ${failed}`, ...(how ? { how } : {}) }
  }
  const launch = launchFailure(r.stdout, nonce, {
    hash: (state) => `the session helper file on ${m.host} did not pass its hash check (${state}); press Check`,
    refused: (why) => `${m.host} did not start the session helper: ${why}`,
    noAnswer: `${m.host} did not answer the session helper`,
  })
  if (launch) return { ok: false, why: launch }
  const line = afterHashLine(r.stdout, nonce).split(/\r?\n/).find((l) => l.startsWith('{'))
  const listing = line ? readListing(line, hostHelperOs(m)) : null
  if (!listing) return { ok: false, why: `the session helper on ${m.host} did not list its sessions` }
  return { ok: true, sessions: listing.sessions }
}

/** A listed session, as the machine's card shows it. The holder's label is
 *  the app session id it was started for (scripts.ts holderLabel), when it
 *  is one. 2.1.3-beta.31 (#534): with the machine's `did`, the account it
 *  runs on and its tab's title, from the app's own record of the sessions it
 *  started there (session-accounts.ts), when the record holds it. */
export function keptView(r: HolderRecord, did?: string): RemoteKeptSession {
  const label = r.label
  const appSessionId = LABEL_RE.test(label) && label !== 'tab' ? label : null
  const known = did ? keptSessionAccount(did, appSessionId) : undefined
  return {
    sid: r.session,
    appSessionId,
    untilEnded: untilEnded(r),
    attached: r.attached,
    running: r.child === 'running',
    ...(known ? { accountId: known.accountId, ...(known.title ? { title: known.title } : {}) } : {}),
    // 2.1.3-beta.32 (plan section 3.4): when the helper started it, from its own record.
    ...(Number.isSafeInteger(r.started) && r.started > 0 ? { startedAt: r.started } : {}),
  }
}

/** One machine's card answer from its listing. A listing that came back
 *  also tells the record which sessions the machine still holds
 *  (session-accounts.ts noteMachineListing); one that did not removes
 *  nothing. */
export function machineSessions(did: string, l: KeptListing): RemoteMachineSessions {
  // 2.1.3-beta.32 (plan D57): the Sessions row's code, with the cause as data on one line.
  if (!l.ok) return { did, ok: false, why: l.why, whyCode: 'sessions-not-listed', whyData: reasonDataText(l.why) }
  const sessions = l.sessions.map((r) => keptView(r, did))
  noteMachineListing(did, sessions.map((k) => k.appSessionId))
  return { did, ok: true, sessions }
}
