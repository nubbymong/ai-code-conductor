/**
 * What one start of a tab through the session helper reads on its host
 * (2.1.3-beta.19 section 3), launch or attach: the host
 * files its provider names (its hostReads, as 2.1.3-beta.18 section 3.2 read
 * them, by the `reads` script) and the one field that names the account its
 * CLI is signed in as (its accountField, by the helper's field mode: the
 * `field` script). One function runs both, readHostForStart; section 1.2's
 * attach path calls it too. The contract (plan 2.1.3-beta.19, section 1.1
 * What (4)): "The provider's host reads and the field read run at every start
 * of a helper tab, launch or attach. Section 3 exposes one function for them;
 * 1.2's attach path calls it; the label and the bars' source are set again at
 * each attach."
 *
 * The execs run side by side. A host read that fails fails the start, as
 * before. The account read never does: the account is display text only, and
 * a read that did not answer says so on the tab instead. Its answer is the
 * host's and untrusted: one line of at most 1 KiB with no control character,
 * or nothing; the app's display gate (session-signals/status-post.ts
 * sanitiseRemoteAccountEmail) decides what of it is shown.
 *
 * 2.1.3-beta.42 (PARI42 PR 8, scope 5.5): a holder from before the limits read is never asked over its connection, so for such a
 * holder alone the installed helper's field mode (0.5.0 or newer) is asked for the same copy (`usageLimits`,
 * readLimitsCopyOnHost). Only an attach reaches such a holder, and which holder answered is known only once it has, so the
 * session asks after the attach (session.ts askLimits) and the start waits for nothing: one more ssh call at such an attach, and
 * none anywhere else. A copy that did not answer, or does not read, is none.
 *
 * This file imports nothing of Electron.
 */
import type { RemoteHostField, RemoteHostFile, RemoteHostRead } from '../providers/types'
import type { RemoteAccountNotShown } from '../../shared/types'
import { HELPER_LIMITS_FIELD_KEY, HELPER_LIMITS_VERSION, HELPER_SIGN_IN_ACCOUNT, HELPER_SIGN_IN_API_KEY, readLimitsObject, type HelperLimitsReport } from '../../shared/helper-limits'
import { compareVersions } from '../../shared/version-order'
import { FIELD_FILE_RE, FIELD_KEY_RE, FIELD_VALUE_MAX } from './scripts'
import { EXEC_STDOUT_MAX, afterHashLine, exitText, newNonce, notStartedLogLine, readScriptResult, reachOf, runScript, sshFailure, type SshRunner, type SshTarget } from './ssh-exec'
import { hostReadBound, hostReadsInput, hostReadsOf, isFollowedRead, isShareFolder } from './session-files'
import { hostFlavour } from './host-flavour'
import { windowsLoadedExec } from './scripts-windows'
import { launchFailure, launchHash, refusalText, type RemoteMachineRecord } from './machines'
import { scriptHostOf } from './kept'
import type { RemoteLaunchPlan } from './session'

/** The account field as one start read it: the host's one string, or why
 *  there is none (its CLI names none on the host, `no-account`; the read did
 *  not answer, `not-read`). `token` (2.1.3-beta.44): the session runs on a setup
 *  token, so the string is the address this computer chose for it. */
export type HostAccountRead = { account: string; token?: true } | { notShown: RemoteAccountNotShown }

/** What one start read on the host. `account`: absent when the tab's
 *  provider names no account field. */
export interface HostStartReads {
  files: RemoteHostFile[]
  account?: HostAccountRead
  /** PARI42 PR 8 (D15): the word for how the CLI is signed in, or null, from a read that may still be out: the start hands it to
   *  the tab once it stands (session.ts tellSignInMethod), and nothing waits for it. Absent: no read was made. */
  signInMethod?: Promise<'apiKey' | 'account' | null>
}

/** Where a start's reads are made, and where the account read goes. */
export interface HostReadsContext {
  runner: SshRunner
  machine: RemoteMachineRecord
  installId: string
  log: (message: string) => void
  /** The tab's status line and header (signals.ts RemoteSignals.account):
   *  told the account read at every start that read one. */
  signals?: {
    account(read: HostAccountRead, options?: RemoteLaunchPlan['options']): void
    /** PARI42 PR 8 (D15): how the machine's CLI is signed in, told after the account. */
    signInMethod?(method: 'apiKey' | 'account'): void
  }
}

/** The most standard output a host read's exec keeps: every file at its
 *  bound as hex, and room for its lines. */
const hostReadsStdoutMax = (reads: readonly RemoteHostRead[]): number => Math.max(EXEC_STDOUT_MAX, reads.reduce((most, r) => most + hostReadBound(r) * 2, 64 * 1024))

/** A control character anywhere, a line end included. */
const CONTROL_RE = /[\u0000-\u001f\u007f]/

/** Why a field cannot be asked for, or null when it can. */
export function hostFieldProblem(f: RemoteHostField | null | undefined): string | null {
  if (!f || typeof f.file !== 'string' || !FIELD_FILE_RE.test(f.file)) return 'its file is not plain names under the home folder joined by /'
  if (typeof f.key !== 'string' || !FIELD_KEY_RE.test(f.key)) return 'its key is not plain names joined by .'
  return null
}

/**
 * What the field exec's helper printed after the launcher's hash line: the
 * one string (`value`), nothing (`none`), or an answer that does not read
 * (`bad`: more than one line, a control character, or over FIELD_VALUE_MAX
 * bytes). One line end after the string is the helper's own.
 */
export function fieldAnswerOf(stdout: string, nonce: string): { value: string } | { none: true } | { bad: true } {
  const text = afterHashLine(stdout, nonce).replace(/\r?\n$/, '')
  if (text === '') return { none: true }
  if (CONTROL_RE.test(text) || Buffer.byteLength(text, 'utf8') > FIELD_VALUE_MAX) return { bad: true }
  return { value: text }
}

/** The host files the launch names, read as data by the `reads` exec (2.1.3-beta.18 section 3.2). Throws, saying why, as a start that fails. */
async function readHostFiles(ctx: HostReadsContext, target: SshTarget, plan: RemoteLaunchPlan, sid: string): Promise<RemoteHostFile[]> {
  const host = ctx.machine.host
  if (plan.reads.length === 0) return []
  const nonce = newNonce()
  const head = [nonce, ctx.machine.did, ctx.installId] as const
  let sent: { values: string[]; stdin: Buffer }
  const windows = hostFlavour(ctx.machine) === 'windows'
  try {
    // 2.1.3-beta.30 (lane L8 part 1's fix round, review MAJOR 1): on a
    // Windows machine the Windows table's `reads`, a loaded script (C3)
    // whose one value is this same input (scripts-windows.ts
    // windowsLoadedExec), so a Claude Code tab there reads its settings
    // files as on a POSIX one.
    const input = hostReadsInput(plan.options.cwd, plan.reads, windows ? 'windows' : 'posix')
    sent = windows ? windowsLoadedExec('reads', head, input) : { values: [...head], stdin: input }
  } catch (err) {
    throw new Error(`the session's settings files on ${host} cannot be read: ${(err as Error).message}`)
  }
  // 2.1.3-beta.30 (L5's hand-off 1): the machine's own table (scriptHostOf).
  const r = await runScript(ctx.runner, target, 'reads', sent.values, { stdin: sent.stdin, stdoutMax: hostReadsStdoutMax(plan.reads), host: scriptHostOf(ctx.machine) })
  if (r.notStarted) ctx.log(notStartedLogLine(host, r.stderr))
  const failed = sshFailure(r)
  // How far ssh got rides with the error (2.1.3-beta.42): a start that did not reach the machine waits for it and attaches (session.ts).
  if (failed) throw Object.assign(new Error(`${host} could not be reached: ${failed}`), { reach: reachOf(r) ?? undefined, missed: r.signInMissed })
  const result = readScriptResult(r.stdout, nonce)
  if (!result) throw new Error(`${host} did not answer the session helper's read of the session's settings files`)
  // The machine's own script refused: it ANSWERED, so a tab started again over a lost link is not still lost (session.ts launchWithReads reads `answered`).
  if (!result.ok) throw Object.assign(new Error(`the session's settings files on ${host} were not read: ${refusalText(result.refused)}; press Check on the Machines page`), { answered: true as const })
  const answer = hostReadsOf(result, plan.reads)
  // A Windows share: the script reads no file of the session folder there, so each followed read is said as not read.
  if (windows && isShareFolder(plan.options.cwd)) for (const read of plan.reads.filter(isFollowedRead)) answer.skipped.push({ read, why: 'share' })
  for (const s of answer.skipped) ctx.log(`[remote-helper] ${sid}: ${s.read.from} ${s.read.path} on ${host} was not read (${s.why})`)
  return answer.files
}

/** One `field` exec: what the helper's field mode printed after the launcher's hash line, or why there is nothing. */
async function fieldExec(ctx: HostReadsContext, target: SshTarget, file: string, key: string): Promise<{ stdout: string; nonce: string } | { why: string }> {
  const m = ctx.machine
  const nonce = newNonce()
  // 2.1.3-beta.30 (L5's hand-off 1): the machine's own table and the hash its launchers check.
  const r = await runScript(ctx.runner, target, 'field', [nonce, m.did, ctx.installId, m.helper.folder, launchHash(m), file, key], { host: scriptHostOf(m) })
  if (r.notStarted) ctx.log(notStartedLogLine(m.host, r.stderr))
  const failed = sshFailure(r)
  if (failed) return { why: `${m.host} could not be reached: ${failed}` }
  // The launcher's refusal (scripts.ts EXISTING, before its
  // hash line) is named, as a Check names it.
  const launch = launchFailure(r.stdout, nonce, {
    hash: (state) => `the session helper file did not pass its hash check (${state})`,
    refused: (why) => `the session helper did not start: ${why}`,
    noAnswer: 'the session helper did not answer',
  })
  if (launch) return { why: launch }
  // The field mode exits 0 with its answer; any other exit (2: a helper with no field mode) is no answer.
  if (r.code !== 0) return { why: `the session helper's field read exited ${exitText(r)}` }
  return { stdout: r.stdout, nonce }
}

/** PARI42 PR 8: the copy of the limits through the installed helper's field mode, for a holder that cannot be asked over its
 *  connection. Never throws: null when the installed helper is older than the read or there is none to read, the latter with one
 *  log line. */
export async function readLimitsCopyOnHost(ctx: HostReadsContext, file: string, sid: string): Promise<{ report: HelperLimitsReport; at: number } | null> {
  if (compareVersions(ctx.machine.helper.version, HELPER_LIMITS_VERSION) < 0) return null
  const target: SshTarget = { host: ctx.machine.host, port: ctx.machine.port, user: ctx.machine.user }
  const none = (why: string): null => {
    ctx.log(`[remote-helper] ${sid}: the copy of the limits on ${ctx.machine.host} was not read (${why})`)
    return null
  }
  const problem = hostFieldProblem({ file, key: HELPER_LIMITS_FIELD_KEY })
  if (problem) return none(`its provider's file cannot be asked for: ${problem}`)
  try {
    const r = await fieldExec(ctx, target, file, HELPER_LIMITS_FIELD_KEY)
    if ('why' in r) return none(r.why)
    const report = readLimitsObject(afterHashLine(r.stdout, r.nonce).replace(/\r?\n$/, ''))
    return report ? { report, at: Date.now() } : none('its answer does not read')
  } catch (err) {
    return none((err as Error).message)
  }
}

/** PARI42 PR 8 (D15): the word the helper gives for how the CLI is signed in. Never throws: null when there is none, with one
 *  log line when the read did not answer. */
async function readSignInMethod(ctx: HostReadsContext, target: SshTarget, field: RemoteHostField, sid: string): Promise<'apiKey' | 'account' | null> {
  const none = (why: string): null => {
    ctx.log(`[remote-helper] ${sid}: how the CLI on ${ctx.machine.host} is signed in was not read (${why})`)
    return null
  }
  const problem = hostFieldProblem(field)
  if (problem) return none(`its provider's file cannot be asked for: ${problem}`)
  try {
    const r = await fieldExec(ctx, target, field.file, field.key)
    if ('why' in r) return none(r.why)
    const word = afterHashLine(r.stdout, r.nonce).replace(/\r?\n$/, '')
    return word === HELPER_SIGN_IN_API_KEY || word === HELPER_SIGN_IN_ACCOUNT ? word : null
  } catch (err) {
    return none((err as Error).message)
  }
}

/** The account field, through the helper's field mode (the `field` exec). Never throws: a read that did not answer is `not-read`, with one log line. */
async function readAccountField(ctx: HostReadsContext, target: SshTarget, field: RemoteHostField, sid: string): Promise<HostAccountRead> {
  const m = ctx.machine
  const notRead = (why: string): HostAccountRead => {
    ctx.log(`[remote-helper] ${sid}: the account on ${m.host} was not read (${why}), so the tab names none`)
    return { notShown: 'not-read' }
  }
  const problem = hostFieldProblem(field)
  if (problem) return notRead(`its provider's account field cannot be asked for: ${problem}`)
  try {
    const r = await fieldExec(ctx, target, field.file, field.key)
    if ('why' in r) return notRead(r.why)
    const answer = fieldAnswerOf(r.stdout, r.nonce)
    if ('bad' in answer) return notRead('its answer does not read')
    if ('none' in answer) return { notShown: 'no-account' }
    return { account: answer.value }
  } catch (err) {
    return notRead((err as Error).message)
  }
}

/**
 * One start's reads on the host, launch or attach: the provider's host files
 * (plan.reads) and its account field, side by side. Throws, saying why, when
 * the host files could not be read (the start fails, as before). The account
 * read goes to `ctx.signals` once both are in, so the tab's label and the
 * source of its weekly bars are set again at every start. How the CLI is
 * signed in is read beside them and waited for by nothing: its promise is
 * handed back for the start to use once it stands.
 */
export async function readHostForStart(ctx: HostReadsContext, plan: RemoteLaunchPlan, sid: string): Promise<HostStartReads> {
  const target: SshTarget = { host: ctx.machine.host, port: ctx.machine.port, user: ctx.machine.user }
  let field: RemoteHostField | null = null
  try {
    field = plan.via.accountField?.(plan.options, ctx.machine) ?? null
  } catch (err) {
    ctx.log(`[remote-helper] ${sid}: its provider's account field could not be asked for (${(err as Error).message})`)
    field = null
  }
  const files = readHostFiles(ctx, target, plan, sid)
  const account = field ? readAccountField(ctx, target, field, sid) : Promise.resolve(undefined)
  // PARI42 PR 8 (D15): how the CLI is signed in, from an installed helper new enough to say. It never holds the start: one more
  // ssh call that runs on beside it, bounded by its own time limit, and whose answer the start hands on once it stands.
  let methodField: RemoteHostField | null = null
  if (ctx.signals?.signInMethod && compareVersions(ctx.machine.helper.version, HELPER_LIMITS_VERSION) >= 0) {
    try { methodField = plan.via.signInMethodField?.(plan.options, ctx.machine) ?? null } catch { methodField = null }
  }
  const method = methodField ? readSignInMethod(ctx, target, methodField, sid) : undefined
  // Both settle before either is used, so a failed host read leaves neither running behind the start.
  const [filesDone, accountRead] = await Promise.all([files.then((f) => ({ ok: true as const, f }), (err: unknown) => ({ ok: false as const, err })), account])
  if (!filesDone.ok) throw filesDone.err
  if (accountRead) {
    try { ctx.signals?.account(accountRead, plan.options) } catch { /* the app's own */ }
  }
  return { files: filesDone.f, ...(accountRead ? { account: accountRead } : {}), ...(method ? { signInMethod: method } : {}) }
}
