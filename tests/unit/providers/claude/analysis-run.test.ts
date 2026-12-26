// Claude Code's text-only run through the contract (ProviderReviewOperations.run
// with purpose 'analysis'; 2.1.3-beta.45): the form Sentinel's own run uses, the
// text on standard input, no tool, no project or user instructions, nothing
// kept, the account held and let go as for a review, and the whole process tree
// ended with it. Pure: every port is a fake, and no process is started.
import { describe, it, expect, vi } from 'vitest'
import { createClaudeReviewOperations } from '../../../../src/main/providers/claude'
import type { ClaudeCliCommand, ClaudeCliRunOptions, ClaudeCliRunResult, ClaudeReviewDeps } from '../../../../src/main/providers/claude'
import { cliCommandLine, codexShellEnv } from '../../../../src/main/providers/codex'
import { CLAUDE_ANALYSIS_ARGS, CLAUDE_ANALYSIS_ENV, CLAUDE_TEXT_RUN_SWITCHES } from '../../../../src/main/sentinel/sentinel-analysis'

const EXE = 'C:\\Users\\u\\.local\\bin\\claude.exe'
const stream = (result: Record<string, unknown> = {}) => [
  JSON.stringify({ type: 'system', subtype: 'init', tools: [] }),
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Press New.' }] } }),
  JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Press New.', ...result }),
].join('\n') + '\n'

function setup(out: Partial<ClaudeCliRunResult> & { stdout?: string } = { stdout: stream() }, over: Partial<ClaudeReviewDeps> = {}) {
  const calls: Array<{ cmd: ClaudeCliCommand; opts: ClaudeCliRunOptions }> = []
  const events: string[] = []
  const release = vi.fn(() => { events.push('release') })
  const deps: ClaudeReviewDeps = {
    platform: 'win32',
    profileOf: async () => 'profile-abc123-0a1b2c',
    holdProfile: vi.fn(async () => { events.push('hold'); return release }),
    recordPreflight: vi.fn(),
    transportEnv: async () => ({ HTTPS_PROXY: 'http://proxy.example:3128' }),
    commandLine: (e, a, p, s) => cliCommandLine(e, a, p, s, 'Claude Code'),
    shellEnv: codexShellEnv,
    run: async (cmd, opts) => {
      calls.push({ cmd, opts })
      events.push('run')
      const r: ClaudeCliRunResult = { exitCode: 0, stdout: '', stderr: '', timedOut: false, truncated: false, ...out }
      if (r.stdout) opts.onChunk?.(r.stdout, 'stdout')
      return r
    },
    ...over,
  }
  return { ops: createClaudeReviewOperations(deps), deps, calls, events, release }
}
const input = (over: Record<string, unknown> = {}) => ({
  executable: EXE,
  env: { PATH: 'C:\\Windows;C:\\Tools', SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\res\\p', CONDUCTOR_MCP_TOKEN: 'secret', CCC_SESSION_ID: 's1' },
  cwd: 'C:\\temp\\ask-1',
  prompt: 'Guide text and "a question" %PATH% & echo x',
  timeoutMs: 60_000,
  realm: { authRealmId: 'realm-' + '1'.repeat(32) },
  purpose: 'analysis' as const,
  ...over,
})

describe('a text-only analysis through Claude Code', () => {
  it('runs Sentinel\'s constant form, with no tool, no settings file and nothing kept', async () => {
    const h = setup()
    expect(await h.ops.run(input())).toMatchObject({ ok: true, text: 'Press New.' })
    expect(h.calls[0].cmd.args).toEqual([...CLAUDE_ANALYSIS_ARGS])
    for (const flag of ['--no-session-persistence', '--strict-mcp-config', '--setting-sources=', '--tools=']) expect(h.calls[0].cmd.args).toContain(flag)
    expect(h.calls[0].cmd.args).not.toContain('--restricted')
  })

  it('gives the text on standard input and none of it on the command line', async () => {
    const h = setup()
    await h.ops.run(input())
    expect(h.calls[0].opts.stdin).toBe(input().prompt)
    expect(h.calls[0].cmd.args.join(' ')).not.toContain('a question')
  })

  it('switches off instruction files and memory, keeps the account\'s network settings and no Conductor variable', async () => {
    const h = setup()
    await h.ops.run(input())
    const env = h.calls[0].opts.env
    for (const [k, v] of Object.entries({ ...CLAUDE_TEXT_RUN_SWITCHES, ...CLAUDE_ANALYSIS_ENV })) expect(env[k], k).toBe(v)
    expect(env.HTTPS_PROXY).toBe('http://proxy.example:3128')
    expect(Object.keys(env).filter((k) => /^(CCC_|CONDUCTOR_)/.test(k))).toEqual([])
  })

  it('holds the account for the run, lets it go after, and ends the whole tree when it stops', async () => {
    const h = setup()
    await h.ops.run(input())
    expect(h.events).toEqual(['hold', 'run', 'release'])
    expect(h.calls[0].opts.killScope).toBe('tree')
    expect(h.calls[0].opts.settleAfterExitMs).toBeGreaterThan(0)
  })

  it('keeps the account held until a kill still under way has ended', async () => {
    let done!: () => void
    const killSettled = new Promise<void>((r) => { done = r })
    const h = setup({ stdout: '', exitCode: null, stopped: 'cancel', killSettled })
    expect(await h.ops.run(input())).toMatchObject({ ok: false, code: 'cancelled', killSettled })
    expect(h.release).not.toHaveBeenCalled()
    done()
    await killSettled
    await Promise.resolve()
    expect(h.release).toHaveBeenCalledTimes(1)
  })

  it('takes no model or effort of the caller\'s, and starts nothing then', async () => {
    for (const bad of [{ model: 'opus' }, { effort: 'high' }]) {
      const h = setup()
      expect(await h.ops.run(input(bad))).toEqual({ ok: false, code: 'not-started', message: 'Claude Code could not be started: a text-only analysis runs on its own model and effort.' })
      expect(h.calls).toHaveLength(0)
      expect(h.deps.holdProfile).not.toHaveBeenCalled()
    }
  })

  it('runs without network settings when there are none to read', async () => {
    const h = setup({ stdout: stream() }, { transportEnv: async () => { throw new Error('no such file') } })
    expect(await h.ops.run(input())).toMatchObject({ ok: true })
    expect(h.calls[0].opts.env.HTTPS_PROXY).toBeUndefined()
  })

  it('a review is as it was: its own constant argv and no network settings added', async () => {
    const h = setup({ stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ok' }) })
    await h.ops.run(input({ purpose: 'review' }))
    expect(h.calls[0].cmd.args).toContain('--restricted')
    expect(h.calls[0].opts.env.HTTPS_PROXY).toBeUndefined()
    expect(h.calls[0].opts.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS).toBeUndefined()
    expect(h.calls[0].opts.killScope).toBeUndefined()
  })
})
