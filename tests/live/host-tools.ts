/**
 * The leg a live check runs on, and the host's own tools for it (plan
 * 2.1.3-beta.29 section 5.8; aicc_planning#519).
 *
 * The remote-helper-e2e jobs of ci.yml run one leg per host system (a matrix
 * entry each). A live file reads its leg from the environment, never from
 * the host, so a check compares the host's answers with what the leg says
 * they must be:
 *   REMOTE_HELPER_ROW      the leg's row of the helper table, by its id
 *                          (src/main/remote-helper/manifest.ts HOST_HELPER_ROWS);
 *                          the expected system is that row's
 *   REMOTE_HELPER_ARCH     the host's own `uname -m` answer, one of the row's
 *   REMOTE_HELPER_TARGET   the Rust target the leg's helper is built for (the
 *                          device check's other build, on the CI runner only)
 *   REMOTE_HELPER_RC_FILE  the rc file whose line the job's rc step prints
 * In CI (GITHUB_ACTIONS) every one of them must be given: a leg is never
 * guessed there. A host line from a test PC that gives none is read as the
 * one leg every host line had before 2.1.3-beta.29: Linux x86-64, with the
 * line from ~/.bashrc.
 *
 * Nothing here skips a check by system: a leg either runs a file or does
 * not. What differs by system is only the text of a few host commands, the
 * Linux form being the one each check ran before (GNU coreutils, procps,
 * /proc) and the macOS form its BSD counterpart.
 */
import { hostHelperRowById, linuxHelperRow, type HostHelperRow, type LinuxHelperRow } from '../../src/main/remote-helper/manifest'

/** A leg: its row, the host's two answers, and the rc file's line it reads. */
export interface Leg {
  readonly row: HostHelperRow
  /** The host's `uname -s` answer the leg expects: its row's system. */
  readonly os: string
  /** The host's `uname -m` answer the leg expects: one of its row's. */
  readonly arch: string
  /** The rc file the job's rc step writes, as its printed line names it. */
  readonly rcFile: string
}

/** The leg of this run, from `env` (the process's own when not given). */
export function legOf(env: NodeJS.ProcessEnv = process.env): Leg {
  const inCi = env.GITHUB_ACTIONS === 'true'
  const given = (name: string, otherwise: string | null): string => {
    const v = env[name]
    if (v) return v
    if (inCi || otherwise === null) throw new Error(`${name} is not set: the leg's ${name.slice('REMOTE_HELPER_'.length).toLowerCase().replace('_', ' ')} must be given (tests/live/host-tools.ts)`)
    return otherwise
  }
  const id = given('REMOTE_HELPER_ROW', 'linux-x64')
  const row = hostHelperRowById(id)
  if (!row) throw new Error(`REMOTE_HELPER_ROW is ${JSON.stringify(id)}, which is no row of the helper table`)
  const arch = given('REMOTE_HELPER_ARCH', row.arches.length === 1 ? row.arches[0] : null)
  if (!row.arches.includes(arch)) throw new Error(`REMOTE_HELPER_ARCH is ${JSON.stringify(arch)}, which the ${row.id} row does not take (${row.arches.join(', ')})`)
  return Object.freeze({ row, os: row.os, arch, rcFile: given('REMOTE_HELPER_RC_FILE', '~/.bashrc') })
}

/** The Rust target the leg's helper is built for: given by the leg, never derived. */
export function legTarget(env: NodeJS.ProcessEnv = process.env): string {
  const v = env.REMOTE_HELPER_TARGET
  if (!v) throw new Error('REMOTE_HELPER_TARGET is not set: the leg\'s Rust target must be given (tests/live/host-tools.ts)')
  return v
}

/**
 * The leg's row in the Linux-only table the old reader takes
 * (readBundledLinuxHelper), found by the leg's architecture as
 * linuxHelperRow finds it. RemoteMachines matches a bundled helper by its
 * `arch` until the row identity change is in (plan section 5.8), so every
 * live file reads its helper this way until then. A leg the old table has no
 * row for fails here, saying so.
 */
export function legLinuxRow(leg: Leg): LinuxHelperRow {
  const row = leg.os === 'Linux' ? linuxHelperRow(leg.arch) : null
  if (!row || row.path !== leg.row.path) throw new Error(`the ${leg.row.id} leg has no row in the Linux-only table the old reader takes; it needs the host helper reader`)
  return row
}

/** The text of the host commands a check runs, for the leg's system. */
export interface HostTools {
  /** Prints `<SHA-256 hex>  <file>` for each file named after it. */
  readonly sha256: string
  /** Prints `<mode in octal> <owner's uid>` for each file named after it. */
  readonly modeAndUid: string
  /** Prints `<mode in octal>` for each file named after it. */
  readonly mode: string
  /** Prints `<owner's name> <mode in octal>` for each file named after it. */
  readonly ownerAndMode: string
  /** Prints `<mode in octal> <size in bytes>` for each file named after it. */
  readonly modeAndSize: string
  /** Lists each process whose command line matches the pattern after it, one a line, its pid first and its command line after. */
  readonly processList: string
  /** Prints the command line of the process whose pid is in `pid` (a shell word, such as `$p`), as one line, its arguments joined by spaces. */
  commandLine(pid: string): string
}

const LINUX_TOOLS: HostTools = Object.freeze({
  sha256: 'sha256sum',
  modeAndUid: "stat -c '%a %u'",
  mode: 'stat -c %a',
  ownerAndMode: "stat -c '%U %a'",
  modeAndSize: "stat -c '%a %s'",
  processList: 'pgrep -a -f',
  commandLine: (pid: string) => `tr "\\0" " " < /proc/${pid}/cmdline`,
})

const DARWIN_TOOLS: HostTools = Object.freeze({
  sha256: 'shasum -a 256',
  modeAndUid: "stat -f '%Lp %u'",
  mode: 'stat -f %Lp',
  ownerAndMode: "stat -f '%Su %Lp'",
  modeAndSize: "stat -f '%Lp %z'",
  processList: 'pgrep -l -f',
  commandLine: (pid: string) => `ps -o command= -ww -p ${pid}`,
})

/** The host commands for the leg's system. */
export function hostTools(leg: Leg): HostTools {
  if (leg.os === 'Linux') return LINUX_TOOLS
  if (leg.os === 'Darwin') return DARWIN_TOOLS
  throw new Error(`no host commands for the system ${JSON.stringify(leg.os)}`)
}
