/**
 * 2.1.3-beta.32 (plan v3.2 D31 to D35, D55; planning #535): what a machine
 * hosts, as stamps on its card and rows in its bar. The contract lane (L0)
 * sets the shapes here; lane L4 prints the helper's tools line in Rust, and
 * lane L5 reads it (remote Check, and This computer's own call) and fills
 * this file.
 *
 * Counts only (D32): whether a tool is installed and runs, how many VMs,
 * distributions or containers it has and how many of them run, and whether
 * those counts could be read. Never a name from the machine.
 */

/** The first tool set (D31). */
export type MachineToolId = 'hyper-v' | 'wsl' | 'docker-desktop' | 'docker' | 'podman' | 'utm'

export const MACHINE_TOOL_IDS: readonly MachineToolId[] = Object.freeze(['hyper-v', 'wsl', 'docker-desktop', 'docker', 'podman', 'utm'] as const)

/** The tools each system's probes look for (D31). */
export const MACHINE_TOOLS_BY_SYSTEM: Readonly<Record<'windows' | 'linux' | 'macos', readonly MachineToolId[]>> = Object.freeze({
  windows: Object.freeze(['hyper-v', 'wsl', 'docker-desktop'] as const),
  linux: Object.freeze(['docker', 'podman'] as const),
  macos: Object.freeze(['utm', 'docker'] as const),
})

/** Each tool's name on its stamp. */
export const MACHINE_TOOL_NAMES: Readonly<Record<MachineToolId, string>> = Object.freeze({
  'hyper-v': 'Hyper-V',
  wsl: 'WSL',
  'docker-desktop': 'Docker Desktop',
  docker: 'Docker',
  podman: 'Podman',
  utm: 'UTM',
})

/** The largest count the app takes from a reading (A6: bounded numbers). */
export const MACHINE_TOOL_COUNT_MAX = 100_000

/** The most bytes the app reads of the helper's tools line (A6: bounded length). */
export const MACHINE_TOOLS_LINE_MAX = 4096

/**
 * The helper's tools mode prints one line of JSON (lane L4; protocol in
 * docs/remote/helper-protocol.md), version 1:
 *
 *   {"v":1,"tools":[{"tool":"docker","installed":true,"running":true,"counted":true,"count":3,"running_count":1}]}
 *
 * One entry for each tool of the machine's system that was found. `counted`
 * is false where the counts could not be read (a probe out of time, a list
 * the sign-in may not read, UTM, which is name only); `count` and
 * `running_count` are then absent.
 */
export interface HelperToolsLine {
  v: 1
  tools: HelperToolEntry[]
}

export interface HelperToolEntry {
  tool: MachineToolId
  installed: boolean
  running: boolean
  counted: boolean
  count?: number
  running_count?: number
}

/** The tools line's field names, and each entry's, as lane L4 prints them
 *  (its serde names) and lane L5 reads them: the reader takes these and no
 *  others (A6). tests/unit/shared/machine-tools.test.ts pins them. */
export const HELPER_TOOLS_LINE_FIELDS = Object.freeze(['v', 'tools'] as const)
export const HELPER_TOOL_ENTRY_FIELDS = Object.freeze(['tool', 'installed', 'running', 'counted', 'count', 'running_count'] as const)

/** True where two sets of names are the same, else false. */
type SameNames<A, B> = [Exclude<A, B>, Exclude<B, A>] extends [never, never] ? true : false
// Compile time: each list names every field of its interface and no other,
// so a field renamed on one side fails the typecheck.
const fieldListsMatch: SameNames<keyof HelperToolsLine, (typeof HELPER_TOOLS_LINE_FIELDS)[number]> extends true
  ? SameNames<keyof HelperToolEntry, (typeof HELPER_TOOL_ENTRY_FIELDS)[number]> : false = true
void fieldListsMatch

/** One tool's stamp, as the page gets it. */
export interface MachineToolStamp {
  tool: MachineToolId
  installed: boolean
  /** Its service or engine runs. */
  running: boolean
  /** The counts could be read; false reads "Not visible". */
  counted: boolean
  /** How many VMs, distributions or containers it has; only when counted. */
  count?: number
  /** How many of them run; only when counted. */
  runningCount?: number
}

/** One machine's tools reading: when it was read (ms since the epoch), and
 *  the stamps. A remote machine's is as old as its last Check (D34). */
export interface MachineToolsReading {
  at: number
  tools: MachineToolStamp[]
}
