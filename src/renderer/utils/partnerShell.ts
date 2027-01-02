// #86: where a session's partner terminal runs, and what it is started with.
//
// A local session's partner is a plain shell on this computer, in the
// session's working directory. An SSH session's partner is a plain shell on the
// session's own host: the session's ssh block as partnerSshOf makes it (no
// post-connect command, no container runtime, persistence off), so it is its
// own plain connection and never a window in the session's tmux. Main starts it
// through the session helper (remote-helper/index.ts plainTerminalOf), in the
// config's remote folder; no folder is sent from here. Main recognises
// exactly this block as the session's partner (launch-one-at-a-time.ts), so it
// is never counted as a second copy of the config.
//
// Command buttons v1 (approved 2026-12-11; ADR-040): a session that runs on
// another machine (a "far" session: its partner has an ssh block) has a second
// partner on THIS computer, place 'here'. It is started exactly as a This
// computer tab's partner is, with NO ssh block and NO folder: main starts it
// in the home folder, and main refuses its id with an ssh block.
import type { Session, SSHConfig } from '../stores/sessionStore'
import { partnerSshOf, type PartnerSsh, type PartnerPlace } from '../../shared/multi-spawn-rule'

export interface PartnerShell {
  /** The folder a local partner opens in; undefined over SSH (a remote path
   *  this computer cannot resolve), for this computer's partner of a far
   *  session (main starts it at home) and for a session with no folder. */
  cwd: string | undefined
  /** The ssh block an SSH session's partner connects with; undefined for a
   *  partner on this computer. */
  ssh: PartnerSsh<SSHConfig> | undefined
}

type PartnerSource = Pick<Session, 'sessionType' | 'workingDirectory' | 'sshConfig'>

/** Whether the session's own partner runs on another machine: an SSH tab
 *  with an ssh block to connect with (the same as
 *  sessionCapabilities(...).partnerRunsOn === 'remote'). Only such a session
 *  has two partners. */
export function partnerIsFar(session: Pick<Session, 'sessionType' | 'sshConfig'> | null | undefined): boolean {
  return session?.sessionType === 'ssh' && !!session.sshConfig
}

/** The place a partner is asked for, on this session: a session whose
 *  partner runs here has the one partner, 'session', whatever is asked. */
export function partnerPlaceFor(session: Pick<Session, 'sessionType' | 'sshConfig'> | null | undefined, place: PartnerPlace): PartnerPlace {
  return place === 'here' && partnerIsFar(session) ? 'here' : 'session'
}

export function partnerShellOf(session: PartnerSource, place: PartnerPlace = 'session'): PartnerShell {
  const ssh = session.sessionType === 'ssh' ? session.sshConfig : undefined
  // This computer's partner of a far session: a plain shell here, at home.
  if (ssh && place === 'here') return { cwd: undefined, ssh: undefined }
  if (ssh) return { cwd: undefined, ssh: partnerSshOf(ssh) }
  // An SSH tab whose ssh block is missing gets what it always got: a shell on
  // this computer, at home.
  return { cwd: session.sessionType === 'local' ? session.workingDirectory : undefined, ssh: undefined }
}
