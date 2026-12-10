/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 to D6): a
 * restart's install step on another machine, through its session helper's
 * one-shot run mode (src/main/remote-helper/program-update.ts
 * updateOnMachine), never a shell line of its own.
 *
 * - The provider's argv reaches the run mode unchanged: argv[0] the absolute
 *   path the machine's Check found, the rest fixed words and the release
 *   main read; its folder the account's home, its environment the account's
 *   own with the updater's folder first on PATH, its input empty, bounded.
 * - A version main did not read as a plain release never reaches the argv.
 * - A provider that tells an install by where its program really is has
 *   that path read there first, by the system's own readlink, through the
 *   same run mode; a read that fails leaves the recorded path.
 * - A refusal starts nothing; a failure is said in the machine's words
 *   (Permission denied, Not reachable, Timed out, No session helper).
 * - Claude Code's own update there is `<claudePath> update`.
 *
 * Nothing runs: the run mode is a fake.
 *
 * Mutants this must catch: an argv joined into a line; a hostile version in
 * the argv; the readlink skipped or run through a shell; a non-zero exit
 * read as ok; a refusal that still runs; an unreachable machine read as a
 * plain failure.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const fakes = vi.hoisted(() => ({ providers: {} as Record<string, unknown> }))
vi.mock('../../../src/main/providers/core', async (original) => ({
  ...(await original<typeof import('../../../src/main/providers/core')>()),
  tryGetProvider: (id: string) => fakes.providers[id] ?? null,
}))

const { updateOnMachine, READLINK, REMOTE_UPDATE_TIMEOUT_MS } = await import('../../../src/main/remote-helper/program-update')
const { claudeRemoteUpdateArgv, claudeRemoteLaunch } = await import('../../../src/main/providers/claude/remote-launch')

const M = {
  did: 'b'.repeat(32), label: 'Pi', user: 'dev', host: 'pi.lan', port: 22, home: '/home/dev', shell: '/bin/bash',
  path: '/usr/local/bin:/usr/bin:/bin', os: 'Linux', flavour: 'posix', claudePath: '/home/dev/.local/bin/claude',
  tool: { path: '/home/dev/.npm-global/bin/tool', version: '1.0.0' },
} as any
const ctx = { runner: {} as any, installId: 'i'.repeat(32), log: vi.fn() }
const done = (code: number | null, stdout = '', stderr = '') => ({ outcome: { code, signal: null, timeout: false, cut: false }, stdout, stderr, timedOut: false, cancelled: false })

const updateArgv = vi.fn((m: any, version: string | null, real?: string) => {
  const where: string = real ?? m.tool.path
  const prefix = where.slice(0, where.indexOf('/lib/node_modules/'))
  return version ? [`${prefix}/bin/npm`, 'install', '-g', `tool@${version}`] : { refused: 'No release read' }
})
beforeEach(() => {
  updateArgv.mockClear()
  ctx.log.mockClear()
  fakes.providers = {
    tool: { remoteLaunch: { updateArgv, updateRealPathOf: (m: any) => m.tool?.path ?? null } },
    claude: { remoteLaunch: claudeRemoteLaunch },
  }
})

describe('updateOnMachine', () => {
  it('reads the real path by readlink first, then runs the provider\'s argv unchanged, in the home folder, the updater\'s folder first on PATH, bounded', async () => {
    const run = vi.fn(async (_c: any, _m: any, spec: any) => spec.argv[0] === READLINK
      ? done(0, '/home/dev/.npm-global/lib/node_modules/tool/bin/tool.js\n')
      : done(0, 'added 1 package'))
    const r = await updateOnMachine(ctx, M, 'tool', '1.2.3', run)
    expect(r).toEqual({ ok: true, machine: 'Pi (dev@pi.lan:22)' })
    expect(run).toHaveBeenCalledTimes(2)
    const [read, step] = run.mock.calls.map((c) => c[2])
    expect(read.argv).toEqual(['/usr/bin/readlink', '-f', '/home/dev/.npm-global/bin/tool'])
    expect(step.argv).toEqual(['/home/dev/.npm-global/bin/npm', 'install', '-g', 'tool@1.2.3'])
    expect(step.cwd).toBe('/home/dev')
    expect(step.env.PATH).toBe('/home/dev/.npm-global/bin:/usr/local/bin:/usr/bin:/bin')
    expect(step.env.HOME).toBe('/home/dev')
    expect(run.mock.calls[1][3]).toBe('')
    expect(run.mock.calls[1][4]).toBe(REMOTE_UPDATE_TIMEOUT_MS)
  })

  it('a readlink that fails leaves the recorded path', async () => {
    const run = vi.fn(async (_c: any, _m: any, spec: any) => spec.argv[0] === READLINK ? done(1, '', 'no') : done(0))
    await updateOnMachine(ctx, { ...M, tool: { path: '/opt/n/lib/node_modules/tool/bin/tool' } }, 'tool', '1.2.3', run)
    expect(run.mock.calls[1][2].argv[0]).toBe('/opt/n/bin/npm')
  })

  it('a hostile version never reaches the argv: the provider is asked with none, and refuses', async () => {
    const run = vi.fn(async () => done(0, '/home/dev/.npm-global/lib/node_modules/tool/bin/tool.js'))
    for (const v of ['1.2.3; rm -rf ~', '$(id)', 'latest', '--registry=x']) {
      const r = await updateOnMachine(ctx, M, 'tool', v, run)
      expect(r.ok, v).toBe(false)
      expect(updateArgv.mock.calls.at(-1)![1], v).toBeNull()
    }
    // Only readlink ran: no install step started.
    expect(run.mock.calls.every((c: any) => c[2].argv[0] === READLINK)).toBe(true)
  })

  it('a provider with no install step there, or a refusal, starts nothing', async () => {
    const run = vi.fn(async () => done(0))
    expect(await updateOnMachine(ctx, M, 'none', '1.2.3', run)).toEqual({ ok: false, reason: 'Not allowed', line: 'Not allowed', machine: 'Pi (dev@pi.lan:22)' })
    fakes.providers.tool = { remoteLaunch: { updateArgv: () => ({ refused: 'Installer only' }) } }
    expect(await updateOnMachine(ctx, M, 'tool', '1.2.3', run)).toEqual({ ok: false, reason: 'Installer only', line: 'Installer only', machine: 'Pi (dev@pi.lan:22)' })
    expect(run).not.toHaveBeenCalled()
  })

  it('a failure is said in the machine\'s words', async () => {
    const step = (r: any) => vi.fn(async (_c: any, _m: any, spec: any) => (spec.argv[0] === READLINK ? done(1) : r))
    expect(await updateOnMachine(ctx, M, 'tool', '1.2.3', step(done(243, '', 'npm error code EACCES\nnpm error path /usr/lib')))).toMatchObject({ ok: false, reason: 'Permission denied', line: 'npm error path /usr/lib' })
    expect(await updateOnMachine(ctx, M, 'tool', '1.2.3', step({ outcome: null, stdout: '', stderr: '', timedOut: false, cancelled: false, failure: 'pi.lan could not be reached: Connection refused' }))).toMatchObject({ ok: false, reason: 'Not reachable' })
    expect(await updateOnMachine(ctx, M, 'tool', '1.2.3', step({ outcome: null, stdout: '', stderr: '', timedOut: true, cancelled: false }))).toMatchObject({ ok: false, reason: 'Timed out' })
    expect(await updateOnMachine(ctx, M, 'tool', '1.2.3', step({ outcome: { code: null, signal: 9, timeout: true, cut: false }, stdout: '', stderr: '', timedOut: false, cancelled: false }))).toMatchObject({ ok: false, reason: 'Timed out' })
    expect(await updateOnMachine(ctx, M, 'tool', '1.2.3', step({ outcome: null, stdout: '', stderr: '', timedOut: false, cancelled: false, failure: 'Pi did not answer the session helper (is it still added? press Check on the Machines page)' }))).toMatchObject({ ok: false, reason: 'No session helper' })
    expect(await updateOnMachine(ctx, M, 'tool', '1.2.3', step({ outcome: null, stdout: '', stderr: '', timedOut: false, cancelled: false, failure: 'the session helper started nothing there: No such file or directory' }))).toMatchObject({ ok: false, reason: 'Not found' })
  })

  it('a run that throws ends nothing and says No answer', async () => {
    const run = vi.fn(async (_c: any, _m: any, spec: any) => { if (spec.argv[0] === READLINK) return done(1); throw new Error('ssh gone') })
    expect(await updateOnMachine(ctx, M, 'tool', '1.2.3', run)).toMatchObject({ ok: false, reason: 'No answer', line: 'ssh gone' })
  })

  it('Claude Code\'s own update there: `<claudePath> update`, no version, no readlink', async () => {
    const run = vi.fn(async () => done(0))
    expect(await updateOnMachine(ctx, M, 'claude', null, run)).toMatchObject({ ok: true })
    expect(run).toHaveBeenCalledTimes(1)
    expect((run.mock.calls[0] as any)[2].argv).toEqual(['/home/dev/.local/bin/claude', 'update'])
    expect(claudeRemoteUpdateArgv({ claudePath: '' } as any)).toEqual({ refused: 'Not found' })
  })
})
