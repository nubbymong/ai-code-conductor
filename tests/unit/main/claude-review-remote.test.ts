/**
 * nubbymong/aicc_planning#482 (2.1.3-beta.25 plan phase 4): a claude_review
 * from a Codex session through the session helper runs on that session's
 * machine, never on this computer: the mirror of codex-review-remote.test.ts.
 * Against fakes of the machine's record, the host read of the change and the
 * run there:
 *
 * - the argv the machine runs is ADR-031's, byte for byte the one a review
 *   here gets for the same choice, with the machine's Claude Code as argv[0],
 *   in the session's folder there, on the machine's own environment;
 * - mode paths reads nothing there first: Claude Code reads the named files
 *   itself, inside the folder there;
 * - Claude Code missing there, Claude Code switched off here, a machine of an
 *   architecture no build has proven a review on, no git there for a git
 *   change, and a model off this app's Claude list are refused before
 *   anything is read or run there;
 * - the footer names the machine and its own Claude Code sign-in, and the
 *   model Claude Code reports; a signed-out Claude Code there is said so;
 * - a Codex session through the helper registers for it (reviewsOnMachine).
 */
import { describe, it, expect, vi } from 'vitest'
import { runRemoteClaudeReview, remoteClaudeReviewOffered, REMOTE_CLAUDE_REVIEW_NOT_ENABLED } from '../../../src/main/claude-review-remote'
import type { RemoteReviewDeps } from '../../../src/main/codex-review-remote'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { HostMaterial, HostReadInput, HostRunResult, HostRunSpec } from '../../../src/main/remote-helper/review'
import { claudeRemoteReview } from '../../../src/main/providers/claude/remote-review'
import { CLAUDE_REVIEW_ARGS, claudeReviewArgs } from '../../../src/main/providers/claude/review'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { mergeRegistry, type ModelRegistry } from '../../../src/shared/model-registry'
import registryJson from '../../../resources/model-registry.json'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: 'C.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  codex: { path: '/home/dev/.npm-global/bin/codex', version: '0.157.1' },
  git: '2.47.1',
  claudeVersion: '2.1.332',
}
const NAME = 'Rocky (dev@rocky.lan:22)'
const TARGET = { did: MACHINE.did, cwd: '/home/dev/proj' }
const DIFF = 'diff --git a/x.ts b/x.ts\n+const x = 1\n'
const RESULT = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '1. A finding on the machine.', usage: { input_tokens: 1000, cache_read_input_tokens: 200, output_tokens: 80 }, modelUsage: { 'claude-opus-4-8': {} } }) + '\n'
const REGISTRY = mergeRegistry(registryJson as unknown as ModelRegistry, null)
const PROVEN = { 'linux-x64': { codex: '0.157.1', git: '2.47.1' }, 'linux-arm64': null }

let n = 0
function fake(over: Partial<RemoteReviewDeps> = {}, stdout = RESULT, code = 0) {
  const machine = { value: MACHINE as RemoteMachineRecord | null }
  const read = vi.fn(async (_m: RemoteMachineRecord, _i: HostReadInput): Promise<HostMaterial> => ({ ok: true, kind: 'diff', diff: DIFF }))
  const run = vi.fn(async (_m: RemoteMachineRecord, _s: HostRunSpec, _input: string, _t: number, _signal?: AbortSignal): Promise<HostRunResult> => ({ outcome: { code, signal: null, timeout: false, cut: false }, stdout, stderr: '', timedOut: false, cancelled: false }))
  const launchRefusal = vi.fn((_p: string) => null as null | { message: string })
  const deps: RemoteReviewDeps = {
    machine: () => machine.value,
    read: read as never,
    run: run as never,
    env: (m) => ({ HOME: m.home, PATH: m.path, LANG: 'C.UTF-8' }),
    registry: () => REGISTRY,
    launchRefusal: launchRefusal as never,
    reviewer: () => claudeRemoteReview,
    proven: PROVEN,
    ...over,
  }
  return { deps, read, run, machine, launchRefusal, sid: `crr-${++n}` }
}

describe('a Claude review on the machine a Codex session runs on', () => {
  it('runs Claude Code there, read-only, on the change read there, in the session\'s folder, on the machine\'s own environment; never here', async () => {
    const f = fake()
    const r = await runRemoteClaudeReview({ mode: 'working', cccSessionId: f.sid }, TARGET, f.deps)
    expect(r.isError).toBe(false)
    expect(f.read).toHaveBeenCalledTimes(1)
    expect(f.read.mock.calls[0][1]).toMatchObject({ cwd: TARGET.cwd, mode: 'working' })
    expect(f.run).toHaveBeenCalledTimes(1)
    const [m, spec, prompt] = f.run.mock.calls[0]
    expect(m.did).toBe(MACHINE.did)
    expect(spec.argv).toEqual([MACHINE.claudePath, ...CLAUDE_REVIEW_ARGS])
    expect(spec.argv.slice(1)).toEqual(claudeReviewArgs({}))
    expect(spec.cwd).toBe(TARGET.cwd)
    expect(spec.env).toEqual({ HOME: MACHINE.home, PATH: MACHINE.path, LANG: 'C.UTF-8' })
    expect(prompt).toContain(DIFF.trim())
    expect(f.launchRefusal).toHaveBeenCalledWith('claude')
    expect(r.text).toContain('1. A finding on the machine.')
    expect(r.text).toContain(`Claude review on ${NAME}, with ${NAME}'s own Claude Code sign-in, on Claude Code's default model for the account (default; Claude Code reports claude-opus-4-8)`)
    expect(r.text).toContain('-- 1200 input tokens (200 cached), 80 output tokens.')
  })

  it('a model and an effort from this app\'s Claude list reach the argv as their own two values', async () => {
    const f = fake()
    const r = await runRemoteClaudeReview({ mode: 'working', cccSessionId: f.sid, model: 'opus' }, TARGET, f.deps)
    expect(r.isError).toBe(false)
    expect(f.run.mock.calls[0][1].argv).toEqual([MACHINE.claudePath, ...CLAUDE_REVIEW_ARGS, '--model', 'opus'])
  })

  it('mode paths reads nothing there first: the prompt names the files, which Claude Code reads there itself', async () => {
    const f = fake()
    const r = await runRemoteClaudeReview({ mode: 'paths', paths: ['src/x.ts'], cccSessionId: f.sid }, TARGET, f.deps)
    expect(r.isError).toBe(false)
    expect(f.read).not.toHaveBeenCalled()
    expect(f.run.mock.calls[0][2]).toContain('these files in this project (read them): src/x.ts')
    const out = await runRemoteClaudeReview({ mode: 'paths', paths: ['../../etc/passwd'], cccSessionId: fake().sid }, TARGET, f.deps)
    expect(out.isError).toBe(true)
    expect(f.run).toHaveBeenCalledTimes(1)
  })

  it('refuses, with nothing read or run anywhere: no registration, no Claude Code there, its version not read or too old, Claude Code off here, an architecture not proven, no git there, a model off the list', async () => {
    const cases: Array<[string, () => Promise<{ isError: boolean; text: string }>, ReturnType<typeof fake>]> = []
    const add = (why: string, f: ReturnType<typeof fake>, target: typeof TARGET | null, args: Record<string, unknown> = { mode: 'working' }) => cases.push([why, () => runRemoteClaudeReview({ ...args, cccSessionId: f.sid }, target, f.deps), f])
    add(REMOTE_CLAUDE_REVIEW_NOT_ENABLED, fake(), null)
    const noClaude = fake(); noClaude.machine.value = { ...MACHINE, claudePath: null }
    add(`Claude Code was not found on ${NAME} at its last Check`, noClaude, TARGET)
    // Fix round 1: the read-only argv needs a Claude Code that knows its flags.
    const unread = fake(); unread.machine.value = { ...MACHINE, claudeVersion: undefined }
    add(`Claude review refused: the version of Claude Code on ${NAME} did not read at its last Check. Press Check on the Machines page.`, unread, TARGET)
    const old = fake(); old.machine.value = { ...MACHINE, claudeVersion: '2.1.100' }
    add(`Claude review refused: ${NAME} has Claude Code 2.1.100, older than ${claudeRemoteReview.minVersion}, the oldest version this app runs. Update Claude Code there, then press Check on the Machines page.`, old, TARGET)
    const off = fake(); off.launchRefusal.mockReturnValue({ message: 'Claude Code is off.' })
    add('Claude review is unavailable. Claude Code is off.', off, TARGET)
    const arm = fake(); arm.machine.value = { ...MACHINE, arch: 'aarch64' }
    add('have not been proven yet', arm, TARGET)
    const noGit = fake(); noGit.machine.value = { ...MACHINE, git: undefined }
    add(`git was not found on ${NAME}`, noGit, TARGET)
    add('is not one a Claude review runs on here', fake(), TARGET, { mode: 'working', model: 'gpt-host-1' })
    for (const [why, call, f] of cases) {
      const r = await call()
      expect(r.isError, why).toBe(true)
      expect(r.text, why).toContain(why)
      expect(f.read, why).not.toHaveBeenCalled()
      expect(f.run, why).not.toHaveBeenCalled()
    }
  })

  // 2.1.3-beta.29 (plan section 5.2): an Intel Mac answers x86_64, as Linux
  // x86-64 does. A PASS recorded for Linux x86-64 does not prove it: the
  // record is keyed by the host's row. The record is made by hand (Add does
  // not take such a machine until L4.1).
  it('a Mac Intel machine is refused by its row\'s name, though Linux x86-64 has a PASS, by this build\'s own record and by a given one; nothing is read or run', async () => {
    for (const [what, proven] of [['this build\'s own record', undefined], ['a given record', PROVEN]] as const) {
      const f = fake({ proven })
      f.machine.value = { ...MACHINE, os: 'Darwin', arch: 'x86_64' }
      const r = await runRemoteClaudeReview({ mode: 'working', cccSessionId: f.sid }, TARGET, f.deps)
      expect(r, what).toEqual({ isError: true, text: 'Claude review refused: reviews on Mac, Intel machines have not been proven yet (probes PV1 and PV2, helper/probes/README.md). Nothing ran there or on this computer.' })
      expect(f.read, what).not.toHaveBeenCalled()
      expect(f.run, what).not.toHaveBeenCalled()
    }
  })

  it('a signed-out Claude Code there is said so, with the machine named', async () => {
    const out = JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key · Please run /login' }) + '\n'
    const f = fake({}, out, 1)
    const r = await runRemoteClaudeReview({ mode: 'working', cccSessionId: f.sid }, TARGET, f.deps)
    expect(r.isError).toBe(true)
    expect(r.text).toContain(`Claude review failed on ${NAME}: Claude Code exited with code 1: Invalid API key`)
    expect(r.text).toContain(`Claude Code there may be signed out: sign it in on ${NAME}`)
  })

  it('is offered while the machine\'s last Check found Claude Code there, and to a registered session only', () => {
    const host = { machine: (did: string) => (did === MACHINE.did ? MACHINE : null) }
    expect(remoteClaudeReviewOffered(TARGET, host)).toBe(true)
    expect(remoteClaudeReviewOffered(null, host)).toBe(false)
    expect(remoteClaudeReviewOffered(TARGET, { machine: () => ({ ...MACHINE, claudePath: null }) })).toBe(false)
    expect(remoteClaudeReviewOffered(TARGET, null)).toBe(false)
  })

  it('a Codex session through the helper registers for a review on its machine, as a Claude Code one does', () => {
    expect(codexRemoteLaunch.reviewsOnMachine).toBe(true)
    expect(claudeRemoteLaunch.reviewsOnMachine).toBe(true)
  })

  it('the Claude package\'s review on a machine: the same argv as here, its own reader, no model list to read there', () => {
    expect(claudeRemoteReview.program).toBe('claude')
    expect(claudeRemoteReview.args({ model: 'opus', effort: 'high' })).toEqual(claudeReviewArgs({ model: 'opus', effort: 'high' }))
    expect(claudeRemoteReview.args({ model: '--evil' })).toEqual({ refused: 'the model is not one this app passes to Claude Code' })
    expect(claudeRemoteReview.modelListRead).toBeUndefined()
    expect(claudeRemoteReview.parseVersion('2.1.300 (Claude Code)')).toBe('2.1.300')
    expect(claudeRemoteReview.tooOld('2.1.1')).toBe(true)
    expect(claudeRemoteReview.tooOld(claudeRemoteReview.minVersion)).toBe(false)
    expect(claudeRemoteReview.readOutput(RESULT)).toEqual({ text: '1. A finding on the machine.', usage: { inputTokens: 1200, cachedInputTokens: 200, outputTokens: 80 }, models: ['claude-opus-4-8'] })
    expect(claudeRemoteReview.readOutput('not json')).toEqual({ text: null })
  })
})
