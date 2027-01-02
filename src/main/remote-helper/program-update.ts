/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 to D6): the
 * install step of a restart on ANOTHER machine, run there through the
 * session helper's existing one-shot run mode (review.ts runOnHost; helper
 * run.rs; docs/remote/helper-protocol.md section 4), never through a shell
 * line of its own. Before 2.1.3-beta.34 nothing installed or updated a CLI on
 * another machine: a restart of a tab the machine keeps only attached to it
 * again, and an update there was never applied.
 *
 * - The argv is the provider's (ProviderRemoteLaunch.updateArgv), from the
 *   machine's own record: argv[0] the absolute path its last Check found,
 *   the rest fixed words and, where the updater takes one, a release number
 *   main read itself (shared/program-update.ts safeUpdateVersion). The run
 *   mode starts it by that path with no shell and no PATH search.
 * - A provider that tells an install by where its program really is
 *   (updateRealPathOf) has that path read there first, by the system's own
 *   readlink at its fixed path, through the same run mode. A read that fails
 *   leaves the recorded path.
 * - Its environment is the host account's own (hostRunEnv) with the
 *   updater's own folder first on PATH, so a package manager that starts its
 *   runtime by name (`#!/usr/bin/env node`) finds the one beside it.
 * - Its folder is the host account's home; its input is empty; it is bounded
 *   by REMOTE_UPDATE_TIMEOUT_MS there and the run mode ends its whole session
 *   at its end or at that bound.
 *
 * Nothing here ends a session: the renderer's restart follows an ok, so a
 * failed install ends nothing.
 *
 * This file imports nothing of Electron.
 */
import * as path from 'path'
import { tryGetProvider } from '../providers/core'
import type { ProviderId } from '../../shared/types'
import { lastSaidLine, safeUpdateVersion, updateFailureReason, UPDATE_FAILURE_WORDS, type ProgramUpdateResult } from '../../shared/program-update'
import { runOnHost, type HostReviewCtx, type HostRunResult, type HostRunSpec } from './review'
import { hostRunEnv } from './session'
import { hostFlavour } from './host-flavour'
import { machineName, type RemoteMachineRecord } from './machines'

/** The run mode's own bound for an install step there (30 to 900 s): a
 *  download is minutes. */
export const REMOTE_UPDATE_TIMEOUT_MS = 300_000
/** The bound for the read of a program's real path there. */
export const REAL_PATH_TIMEOUT_MS = 30_000
/** The system's readlink, at its fixed path on macOS and Linux. */
export const READLINK = '/usr/bin/readlink'

export type HostRun = (ctx: HostReviewCtx, m: RemoteMachineRecord, spec: HostRunSpec, input: string, timeoutMs: number) => Promise<HostRunResult>

/** The words of a run that gave no result line: the machine was not
 *  reached, the exec ran out of time, or the helper there started nothing. */
function noResult(r: HostRunResult): string {
  if (r.timedOut) return UPDATE_FAILURE_WORDS.timeout
  const why = r.failure ?? ''
  if (/could not be reached|nothing was started on/i.test(why)) return UPDATE_FAILURE_WORDS.unreachable
  // The run mode there started nothing: its own words say why (no such file).
  if (/session helper started nothing there:/i.test(why)) return updateFailureReason(why.replace(/^.*?started nothing there:\s*/i, ''))
  if (/did not answer|press Check/i.test(why)) return UPDATE_FAILURE_WORDS.noHelper
  return UPDATE_FAILURE_WORDS.noAnswer
}

/** The program's real path there, or undefined when it did not read. */
async function realPathOn(ctx: HostReviewCtx, m: RemoteMachineRecord, program: string, run: HostRun): Promise<string | undefined> {
  if (hostFlavour(m) === 'windows' || !program.startsWith('/')) return undefined
  let r: HostRunResult
  try { r = await run(ctx, m, { argv: [READLINK, '-f', program], cwd: m.home, env: hostRunEnv(m) }, '', REAL_PATH_TIMEOUT_MS) } catch { return undefined }
  if (!r.outcome || r.outcome.code !== 0) return undefined
  const line = r.stdout.split('\n')[0]?.trim() ?? ''
  return line.startsWith('/') && !/[\u0000-\u001f\u007f]/.test(line) ? line : undefined
}

/**
 * The install step of provider `providerId`'s CLI on machine `m`, to
 * `version` where its updater takes one. Never throws; a refusal starts
 * nothing.
 */
export async function updateOnMachine(ctx: HostReviewCtx, m: RemoteMachineRecord, providerId: string, version: string | null, run: HostRun = runOnHost): Promise<ProgramUpdateResult> {
  const machine = machineName(m)
  const remote = tryGetProvider(providerId as ProviderId)?.remoteLaunch
  if (!remote?.updateArgv) return { ok: false, reason: UPDATE_FAILURE_WORDS.refused, line: UPDATE_FAILURE_WORDS.refused, machine }
  const wanted = version !== null && safeUpdateVersion(version) ? version : null
  const realOf = remote.updateRealPathOf?.(m) ?? null
  const real = realOf ? await realPathOn(ctx, m, realOf, run) : undefined
  const argv = remote.updateArgv(m, wanted, real)
  if (!Array.isArray(argv)) {
    const refused = (argv as { refused: string }).refused
    return { ok: false, reason: refused, line: refused, machine }
  }
  const windows = hostFlavour(m) === 'windows'
  const base = hostRunEnv(m)
  const env = windows || typeof base.PATH !== 'string' ? base : { ...base, PATH: `${path.posix.dirname(argv[0])}${base.PATH ? `:${base.PATH}` : ''}` }
  ctx.log(`[remote-helper] ${machine}: install step of ${providerId}${wanted ? ` to ${wanted}` : ''} (its own updater, through the run mode)`)
  let r: HostRunResult
  try { r = await run(ctx, m, { argv, cwd: m.home, env }, '', REMOTE_UPDATE_TIMEOUT_MS) } catch (err) {
    return { ok: false, reason: UPDATE_FAILURE_WORDS.noAnswer, line: lastSaidLine((err as Error).message) || UPDATE_FAILURE_WORDS.noAnswer, machine }
  }
  if (!r.outcome) return { ok: false, reason: noResult(r), line: lastSaidLine(r.failure ?? '') || noResult(r), machine }
  if (r.outcome.timeout) return { ok: false, reason: UPDATE_FAILURE_WORDS.timeout, line: lastSaidLine(r.stderr) || UPDATE_FAILURE_WORDS.timeout, machine }
  if (r.outcome.code === 0) return { ok: true, machine }
  const said = `${r.stderr}\n${r.stdout}`
  return { ok: false, reason: updateFailureReason(said), line: lastSaidLine(r.stderr) || lastSaidLine(r.stdout) || `exit ${r.outcome.code ?? 'none'}`, machine }
}
