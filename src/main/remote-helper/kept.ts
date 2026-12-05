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
 * `list`, list mode and nothing else: from 2.1.3-beta.25 (aicc_planning#475)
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
import { launchFailure, launchHash, type RemoteMachineRecord } from './machines'
import { hostHelperOs } from './host-flavour'
import type { ScriptHost } from './host-scripts'
import { LABEL_RE } from './scripts'
import { afterHashLine, newNonce, notStartedLogLine, runScript, sshFailure, type SshRunner } from './ssh-exec'

/** 2.1.3-beta.30 (plan lane L6; L5's hand-off 1): the script host machine
 *  `m`'s execs name (host-scripts.ts ScriptHost), as its Check's execs name
 *  it (machines.ts): its flavour and, on a Windows machine, its outer shell,
 *  so a Windows machine runs the Windows table's script, never the sh one. */
export function scriptHostOf(m: Pick<RemoteMachineRecord, 'flavour' | 'outerShell'>): ScriptHost {
  return m.flavour === 'windows' ? { flavour: 'windows', ...(m.outerShell ? { outerShell: m.outerShell } : {}) } : { flavour: 'posix' }
}

/** Whether a holder runs until it is ended (its record's `lifetime`), not by an away clock. */
export const untilEnded = (r: HolderRecord): boolean => r.lifetime === 'until-ended'

/** What list mode on one machine needs. */
export interface KeptDeps {
  runner: SshRunner
  installId: string
  log: (message: string) => void
}

/** One machine's sessions by list mode, or why they were not read. */
export type KeptListing = { ok: true; sessions: HolderRecord[] } | { ok: false; why: string }

/** List mode on machine `m` (scripts.ts `list`, the same exec Remove and a
 *  tab's start run), through the launcher's checks (machines.ts
 *  launchFailure, which from planning #527 names its refusal too). It
 *  removes no session folder and no helper copy there (list mode drops only
 *  the store's records of holders that have ended, with their socket files,
 *  and the store's old temporary files). */
export async function listKept(d: KeptDeps, m: RemoteMachineRecord): Promise<KeptListing> {
  const target = { host: m.host, port: m.port, user: m.user }
  const nonce = newNonce()
  let r
  try {
    // 2.1.3-beta.30 (L5's hand-off 1): the machine's own table and the hash
    // its launchers check (machines.ts launchHash).
    r = await runScript(d.runner, target, 'list', [nonce, m.did, d.installId, m.helper.folder, launchHash(m)], { host: scriptHostOf(m) })
  } catch (err) {
    return { ok: false, why: (err as Error).message }
  }
  if (r.notStarted) d.log(notStartedLogLine(m.host, r.stderr))
  const failed = sshFailure(r)
  if (failed) return { ok: false, why: `${m.host} could not be reached: ${failed}` }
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
 *  is one. */
export function keptView(r: HolderRecord): RemoteKeptSession {
  const label = r.label
  return {
    sid: r.session,
    appSessionId: LABEL_RE.test(label) && label !== 'tab' ? label : null,
    untilEnded: untilEnded(r),
    attached: r.attached,
    running: r.child === 'running',
  }
}

/** One machine's card answer from its listing. */
export function machineSessions(did: string, l: KeptListing): RemoteMachineSessions {
  return l.ok ? { did, ok: true, sessions: l.sessions.map(keptView) } : { did, ok: false, why: l.why }
}
