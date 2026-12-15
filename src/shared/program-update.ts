/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5,
 * D4 and D5): the install step of a restart, as main and the renderer both
 * read it. The status line's Restart is the one restart; with an update
 * waiting it runs the harness's own updater first, WHERE THE SESSION RUNS
 * (this computer, or the machine a remote tab runs on, through its session
 * helper's one-shot run mode), and ends the session only once that passed,
 * so a failed install ends nothing.
 *
 * A version that reaches an updater's argv is a plain release number and
 * nothing else (UPDATE_VERSION_RE): it is one whole argv element, never
 * read by a shell, and anything else is refused before an argv is built.
 *
 * The failure words are the machine's own reason, cut to a state of at most
 * three words (the owner's rule): the whole line it printed
 * goes to the toast's Copy line.
 */

/** A release an update may install: three numbers, as the CLIs' stable
 *  releases are numbered. A prerelease, a tag, a range or anything with a
 *  space, a quote, a slash or an option in it is not one. */
export const UPDATE_VERSION_RE = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/

/** Whether `v` is a release an updater's argv may carry. */
export function safeUpdateVersion(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 20 && UPDATE_VERSION_RE.test(v)
}

/** What the renderer asks main to run: the tab, its harness, and (an SSH tab
 *  on the usual path) the machine it runs on, by its device id. */
export interface ProgramUpdateRequest {
  sessionId: string
  providerId: string
  did?: string
}

/** How an install step ended. `skipped`: the harness has none here (Claude
 *  Code on this computer installs its own update). `version`: the version
 *  there once it passed, when it read. `machine`: the machine's name, for a
 *  step that ran on another machine. A failure's `reason` is a state of at
 *  most three words; `line` is what the machine said, for Copy line. */
export type ProgramUpdateResult =
  | { ok: true; version?: string; skipped?: true; machine?: string }
  | { ok: false; reason: string; line: string; machine?: string }

/** What main knows of the harnesses' updates, for the status line's Restart:
 *  the newest release it has read for each harness that has a reading
 *  (by provider id), the harnesses whose install step runs on this computer
 *  for the install its discovery resolved (an install it has no updater
 *  for is not listed, so no update is advertised for it), those whose
 *  session must end before that step (a program file that is locked while
 *  it runs), each harness's newest tested release (a newer one is still
 *  installed, and warned, as the app's supported range does at launch), and
 *  the kinds of machine whose install step always refuses (`posix`,
 *  `windows`). */
export interface ProgramUpdateReading {
  latest: Record<string, string>
  localInstall: string[]
  localEndsFirst: string[]
  maxTested: Record<string, string>
  remoteNoInstall: Record<string, string[]>
}

/** The reading before main has answered. */
export const NO_UPDATE_READING: ProgramUpdateReading = Object.freeze({ latest: {}, localInstall: [], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} }) as ProgramUpdateReading

/** The short states a failure is said in. */
export const UPDATE_FAILURE_WORDS = {
  permission: 'Permission denied',
  network: 'No network',
  disk: 'Disk full',
  busy: 'File in use',
  notFound: 'Not found',
  timeout: 'Timed out',
  unreachable: 'Not reachable',
  noAnswer: 'No answer',
  noHelper: 'No session helper',
  unknownInstall: 'Unknown install',
  installerOnly: 'Installer only',
  notVersion: 'No release read',
  refused: 'Not allowed',
  /** A tab in a container: the program there is the container's own to install (2.1.3-beta.39). */
  container: 'In a container',
} as const

/** The failures a Retry never changes: the install is one the app has no
 *  updater for. Once one is said, the update is no longer advertised for
 *  that harness there, for this run of the app. */
export const NEVER_INSTALLS: readonly string[] = Object.freeze([UPDATE_FAILURE_WORDS.unknownInstall, UPDATE_FAILURE_WORDS.installerOnly])

const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g

/** The last line `text` holds with words on it, controls taken out, cut to
 *  200 characters: what Copy line copies. */
export function lastSaidLine(text: string): string {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim()).filter((l) => l !== '')
  const last = lines.length > 0 ? lines[lines.length - 1] : ''
  return last.length > 200 ? `${last.slice(0, 199)}…` : last
}

/** The machine's own reason, as a state: the cause its output names, by the
 *  words every package manager and system prints for it, else its last
 *  line cut short, else No answer. */
export function updateFailureReason(text: string): string {
  const t = String(text ?? '')
  if (/\bEACCES\b|\bEPERM\b|permission denied|access is denied|operation not permitted/i.test(t)) return UPDATE_FAILURE_WORDS.permission
  if (/\bENOSPC\b|no space left/i.test(t)) return UPDATE_FAILURE_WORDS.disk
  if (/\bEBUSY\b|resource busy|being used by another process/i.test(t)) return UPDATE_FAILURE_WORDS.busy
  if (/\bENOTFOUND\b|\bEAI_AGAIN\b|getaddrinfo|could not resolve host|network is unreachable|\bECONNREFUSED\b|\bECONNRESET\b|\bETIMEDOUT\b|unable to connect/i.test(t)) return UPDATE_FAILURE_WORDS.network
  if (/\bENOENT\b|command not found|no such file or directory|is not recognized as an internal or external command/i.test(t)) return UPDATE_FAILURE_WORDS.notFound
  const line = lastSaidLine(t)
  if (!line) return UPDATE_FAILURE_WORDS.noAnswer
  return line.length > 40 ? `${line.slice(0, 39)}…` : line
}
