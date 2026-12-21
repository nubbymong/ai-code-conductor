// A claude_review on the machine a remote Codex session runs on (2.1.3-beta.25
// plan phase 4): the mirror of
// codex-review-remote.ts, the other way round.
//
// A Codex session through the session helper on a Linux machine asks for a
// Claude Code review there: the change is read on that machine, by
// review-diff.ts's rules (remote-helper/review.ts readHostReviewMaterial; for
// mode `paths` Claude Code reads the named files itself, there), and Claude
// Code runs there through the helper's one-shot run mode (runOnHost), on the
// machine's own Claude Code sign-in. Its argv is ADR-031's, the same constant
// plus the same two allow-listed values as on this computer (the Claude
// package's remote review, core's ProviderRemoteReview), with the Claude Code
// the machine's last Check found as argv[0]: read-only (`--restricted`, the
// file-reading tools only, inside the session's folder there, no MCP server,
// no transcript), and only from a Claude Code there whose version the last
// Check read as one this app runs (CLAUDE_MIN_MANAGED_CLI_VERSION or later,
// the oldest its review argv was checked against; fix round 1), as a Codex
// review there needs its Codex's. Claude Code lists no models to read on a machine, so the
// allow-lists are this app's own Claude list. Nothing of it ever runs on this
// computer: a review the machine cannot run is refused, and says why. A
// machine of a host row whose run mode no build has proven a review on
// (REMOTE_REVIEW_PROVEN, the probes PV1 and PV2) is refused before anything is
// read or run, as a Codex review there is.
//
// Pure of the app's settings and accounts: what it needs of them comes in its
// deps (RemoteReviewDeps), so the remote-helper-e2e job runs it under plain
// Node (tests/live/remote-review.live.ts). codex-review-mcp-tool.ts registers
// it as the tool and hands it the running app's.
import { randomBytes } from 'crypto'
import type { ReviewUsage } from './providers/core'
import { logInfo } from './debug-logger'
import { clip, finishReview, redactFailure, redactHead, MAX_MESSAGE } from './providers/review-support'
import { machineName, type RemoteMachineRecord } from './remote-helper/machines'
import { hostHelperRow } from './remote-helper/manifest'
import { RUN_OUTPUT_MAX, hostReviewPaths } from './remote-helper/review'
import type { RemoteReviewTarget } from './remote-helper/review-sessions'
import { REMOTE_REVIEW_PROVEN, provenFor, type RemoteReviewDeps, type RemoteReviewHost, type RemoteReviewProof } from './codex-review-remote'
import {
  MAX_REVIEWS_PER_SESSION, REVIEW_TIMEOUT_MS, TIMEOUT_SECONDS_MAX, buildClaudePrompt, chooseClaudeReview, claudeRanOn, formatTimeoutForMessage, reviewArgsSchema, reviewsInFlight,
  type ReviewPick, type ReviewToolResult,
} from './review-request'

/** Whether a registered remote session's connection is offered claude_review:
 *  its machine's record names Claude Code (its last Check found it there) AND
 *  a review is proven on that kind of machine, by the record the refusal
 *  itself reads (provenFor; 2.1.3-beta.42, PARI42 PR 7, D21), so a tool that
 *  could only be refused is not shown: it is not on the session's list, so a
 *  call by name is the host's answer for a tool it does not have and never the
 *  reason. The refusal in runRemoteClaudeReview stays behind as defence in
 *  depth, reached only if the record changes after the offer. */
export function remoteClaudeReviewOffered(target: RemoteReviewTarget | null, host: Pick<RemoteReviewHost, 'machine'> | null, proven: RemoteReviewProof = REMOTE_REVIEW_PROVEN): boolean {
  if (!target || !host) return false
  try {
    const m = host.machine(target.did)
    return !!m?.claudePath && provenFor(proven, m) !== null
  } catch { return false }
}

export const REMOTE_CLAUDE_REVIEW_NOT_ENABLED = 'Claude review is not enabled for this session. On another machine it is available to a Codex session through the session helper, with a real project folder there, while Claude review is on (the Agent tools page), once that machine\'s last Check found Claude Code there.'

const UNBOUND = 'Claude review unavailable: no Conductor session id bound to this MCP connection. Restart the session from inside AI Code Conductor.'

/** Said at the end of every refusal on a machine: nothing ran anywhere. */
const NOTHING_RAN = 'Nothing ran there or on this computer.'

/** The footer of a review on a machine: the machine and its own sign-in, then
 *  what it ran on, as a review here says it. */
function formatRemoteFooter(usage: ReviewUsage | undefined, machine: string, ranOn: string | null): string {
  const head = `\n\n---\nClaude review on ${machine}, with ${machine}'s own Claude Code sign-in${ranOn === null ? '' : `, on ${ranOn}`}`
  if (!usage) return `${head} -- Usage data unavailable.`
  return `${head} -- ${usage.inputTokens} input tokens (${usage.cachedInputTokens} cached), ${usage.outputTokens} output tokens.`
}

/** What Claude Code says when the machine's own sign-in is missing, expired or refused. */
const SIGNED_OUT = /\b401\b|unauthori[sz]ed|not (logged|signed) in|\/login|invalid api key|authentication/i

/** The last lines of what the run wrote on standard error, redacted and bounded. */
function hostErrorTail(stderr: string): string {
  const lines = redactFailure(stderr).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  return lines.slice(-3).join(' ').slice(-MAX_MESSAGE)
}

/** claude_review for a registered remote session: run on its machine, never here. */
export async function runRemoteClaudeReview(
  rawArgs: unknown,
  target: RemoteReviewTarget | null,
  deps: RemoteReviewDeps | null,
  signal?: AbortSignal,
): Promise<ReviewToolResult> {
  const parsed = reviewArgsSchema.safeParse(rawArgs)
  if (!parsed.success) return { isError: true, text: `Invalid arguments: ${parsed.error.message}` }
  const args = parsed.data
  if (!args.cccSessionId) return { isError: true, text: UNBOUND }
  const sid: string = args.cccSessionId
  if (!target) return { isError: true, text: REMOTE_CLAUDE_REVIEW_NOT_ENABLED }
  if (!deps) return { isError: true, text: 'Claude review unavailable: the remote machines are not ready yet. Try again in a moment.' }
  // Mode paths: every name inside the folder, as a path on the machine.
  if (args.mode === 'paths') {
    const p = hostReviewPaths(target.cwd, args.paths ?? [])
    if (!p.ok) return { isError: true, text: p.message }
  }
  // Main's one launch rule, as for a review here: a call that arrives after
  // Claude Code was switched off starts nothing anywhere.
  const launchRefused = deps.launchRefusal('claude')
  if (launchRefused) return { isError: true, text: `Claude review is unavailable. ${launchRefused.message}` }
  let m: RemoteMachineRecord | null
  try { m = deps.machine(target.did) } catch { m = null }
  if (!m) return { isError: true, text: `Claude review refused: the machine this session runs on is no longer on this computer's list. ${NOTHING_RAN}` }
  const name = machineName(m)
  const refused = (why: string): ReviewToolResult => ({ isError: true, text: `Claude review refused: ${why} ${NOTHING_RAN}` })
  if (!m.claudePath) return refused(`Claude Code was not found on ${name} at its last Check (not on the PATH of its login shell). Install Claude Code there and sign it in there, then press Check on the Machines page.`)
  let reviewer = undefined as ReturnType<RemoteReviewDeps['reviewer']>
  try { reviewer = deps.reviewer() } catch { reviewer = undefined }
  if (!reviewer) return refused('the Claude Code package of this app cannot review on another machine.')
  // Fix round 1: the read-only argv needs a Claude Code that knows its flags,
  // so its version there, as the last Check read it, is checked as Codex's is.
  const version = m.claudeVersion ?? null
  if (version === null) return refused(`the version of Claude Code on ${name} did not read at its last Check. Press Check on the Machines page.`)
  if (reviewer.tooOld(version)) return refused(`${name} has Claude Code ${version}, older than ${reviewer.minVersion}, the oldest version this app runs. Update Claude Code there, then press Check on the Machines page.`)
  // The probes PV1 and PV2 (helper/probes/README.md) proved the run mode on
  // hosts of a row (system and architecture together); never a review on
  // this computer in its place.
  if (!provenFor(deps.proven ?? REMOTE_REVIEW_PROVEN, m)) {
    return refused(`reviews on ${hostHelperRow(m.os, m.arch)?.name ?? `Linux ${m.arch}`} machines have not been proven yet (probes PV1 and PV2, helper/probes/README.md).`)
  }
  // A git change is read by the git there; named files Claude Code reads itself.
  if (args.mode !== 'paths' && !m.git) {
    return refused(`git was not found on ${name} at its last Check (git --version did not read there), so the change cannot be read there. Install git there and press Check on the Machines page, or name files with mode "paths".`)
  }
  const chosen = chooseClaudeReview(args, deps.registry())
  if ('refused' in chosen) return { isError: true, text: chosen.refused }
  const pick: ReviewPick = chosen
  // ADR-031's argv, as a review here has it: the constant and the two values.
  const argv = reviewer.args(pick.argv)
  if (!Array.isArray(argv)) return refused(`Claude Code could not be started with that choice (${(argv as { refused: string }).refused}).`)
  if (signal?.aborted) return { isError: true, text: 'Claude review was cancelled.' }
  const running = reviewsInFlight.get(sid) ?? new Set<AbortController>()
  if (running.size >= MAX_REVIEWS_PER_SESSION) {
    return { isError: true, text: 'Claude review: a review is already running for this session. Wait for it to finish, then try again.' }
  }
  const stop = new AbortController()
  const onCancel = () => stop.abort()
  signal?.addEventListener('abort', onCancel, { once: true })
  running.add(stop)
  reviewsInFlight.set(sid, running)
  try {
    let diff: string | null = null
    if (args.mode !== 'paths') {
      const read = await deps.read(m, {
        cwd: target.cwd, mode: args.mode,
        ...(args.mode === 'range' && args.range !== undefined ? { range: args.range } : {}),
        signal: stop.signal,
      })
      if (stop.signal.aborted) return { isError: true, text: 'Claude review was cancelled.' }
      if (!read.ok) return { isError: true, text: `Claude review could not read the change on ${name}: ${read.message}. ${NOTHING_RAN}` }
      if (read.kind !== 'diff') return { isError: true, text: `Claude review could not read the change on ${name}: it did not read as a diff. ${NOTHING_RAN}` }
      if (!read.diff.trim()) {
        return { isError: false, text: args.mode === 'working' ? 'Claude review: nothing to review -- there are no uncommitted changes to tracked files.' : `Claude review: nothing to review -- the range ${args.range} has no changes.` }
      }
      diff = read.diff
    }
    const timeoutMs = args.timeoutSeconds != null ? args.timeoutSeconds * 1000 : REVIEW_TIMEOUT_MS
    logInfo(`[claude-review] session ${sid}: mode ${args.mode}, on ${m.host}'s own Claude Code sign-in (${m.did.slice(0, 8)}), on ${claudeRanOn(pick, null)}`)
    const prompt = buildClaudePrompt(args, diff, randomBytes(8).toString('hex'))
    const r = await deps.run(m, { argv: [m.claudePath, ...argv], cwd: target.cwd, env: deps.env(m) }, prompt, timeoutMs, stop.signal)
    const out = reviewer.readOutput(r.stdout)
    // The run mode's result line says how Claude Code's run ended there; with
    // none, it is not known to have run, so the footer names no model.
    const ended = r.outcome
    const ranOn = ended ? claudeRanOn(pick, out.models ?? undefined) : null
    logInfo(`[claude-review] session ${sid}: on ${m.host}, ${ended && ended.code === 0 && !ended.timeout && !ended.cut ? 'reviewed' : `ended (${r.cancelled ? 'cancelled' : r.timedOut || ended?.timeout ? 'timed out' : ended?.cut ? 'cut' : ended ? `code ${ended.code ?? 'none'}, signal ${ended.signal ?? 'none'}` : 'not run'})`}`)
    if (out.usage) { try { deps.onUsage?.(sid, out.usage) } catch { /* the usage record never replaces the result */ } }
    if (r.cancelled || stop.signal.aborted) return { isError: true, text: 'Claude review was cancelled.' }
    if (r.timedOut || ended?.timeout) {
      return { isError: true, text: `Claude review timed out on ${name} after ${formatTimeoutForMessage(timeoutMs)}${ranOn !== null ? ` (on ${ranOn})` : ''}. Try a smaller scope (e.g. mode: "paths") or raise timeoutSeconds (max ${TIMEOUT_SECONDS_MAX}).` }
    }
    if (!ended) return { isError: true, text: `Claude review did not run on ${name}: ${r.failure ?? 'the session helper gave no result'}.${formatRemoteFooter(undefined, name, null)}` }
    if (ended.cut) return { isError: true, text: `Claude review failed on ${name}: Claude Code printed more than ${RUN_OUTPUT_MAX / (1024 * 1024)} MiB, more than this app reads, so it was ended.${formatRemoteFooter(out.usage, name, ranOn)}` }
    if (ended.code !== 0 || out.text === null || !out.text.trim()) {
      const how = ended.code !== 0 ? (ended.code !== null ? `exited with code ${ended.code}` : `was ended by signal ${ended.signal ?? 'unknown'}`) : 'returned no review'
      const detail = out.error !== undefined ? clip(redactHead(out.error, redactFailure)) : clip(hostErrorTail(r.stderr))
      // The machine's own sign-in: one that is missing or signed out is said so.
      const signIn = SIGNED_OUT.test(detail) ? ` Claude Code there may be signed out: sign it in on ${name} (run claude in a terminal there, then /login), then try again.` : ''
      return { isError: true, text: `Claude review failed on ${name}: Claude Code ${how}${detail ? `: ${detail}` : ''}.${signIn}${formatRemoteFooter(out.usage, name, ranOn)}` }
    }
    return { isError: false, text: finishReview(out.text) + formatRemoteFooter(out.usage, name, ranOn) }
  } finally {
    signal?.removeEventListener('abort', onCancel)
    running.delete(stop)
    if (running.size === 0 && reviewsInFlight.get(sid) === running) reviewsInFlight.delete(sid)
  }
}
