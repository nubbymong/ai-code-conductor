/**
 * [host] The Claude Code stand-in of the Feature Guide recordings
 * (scripts/readme-shots/stage/fake-guide.js) reports the account of the home it
 * was started with: a sample session started again on another account, as the
 * Switch account list does, shows that account's limits and address.
 *
 * The stand-in runs as a child process from a folder of the test's own, as
 * seed.js lays it out, with a home of the test's own and no settings file, so it
 * runs no hook and opens no connection.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const REPO = resolve(__dirname, '..', '..', '..')
const STAGE_DIR = join(REPO, 'scripts', 'readme-shots', 'stage')

type Account = { key: string; email: string; buckets: { session: number; weekly: number; model: number } }
type Sample = { id: string; accountKey?: string; resumeUuid?: string; status: { inTok: number; outTok: number; cost: number; durMs: number; ctxPct: number } }
const sample = createRequire(join(STAGE_DIR, 'content.js'))('./content.js') as { ACCOUNTS: Account[]; SESSIONS: Sample[] }
const account = (key: string) => sample.ACCOUNTS.find((a) => a.key === key)!
// The sample session the walk of the Switch account list moves: it was started on alex.
const session = sample.SESSIONS.find((s) => s.accountKey === 'alex' && s.resumeUuid)!

let root: string
const children: ChildProcessWithoutNullStreams[] = []

beforeAll(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'fake-guide-account-')))
})

afterAll(async () => {
  await Promise.all(children.map((c) => new Promise<void>((done) => {
    if (c.exitCode !== null || c.signalCode !== null) return done()
    c.once('close', () => done())
    c.kill()
  })))
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

type Figures = { effortLevel: string; inputTokens: number; outputTokens: number; costUsd: number; totalDurationMs: number; contextUsedPercent: number }
type Status = { accountEmail: string; rateLimitCurrent: number; rateLimitWeekly: number; usageBuckets: { label: string; percent: number }[] }

/** The status the sample session writes when it is started with the home of `who`, in a folder of its own. */
async function statusStartedOn(who: string, folder: string = who): Promise<Status> {
  const own = join(root, folder)
  const bin = join(own, 'bin')
  const home = join(own, 'home')
  const statusDir = join(own, 'status')
  const work = join(own, 'work')
  for (const d of [bin, home, statusDir, work]) mkdirSync(d, { recursive: true })
  for (const f of ['fake-claude.js', 'fake-guide.js', 'fake-mode.js', 'content.js']) copyFileSync(join(STAGE_DIR, f), join(bin, f))
  writeFileSync(join(bin, 'fake-stage.json'), JSON.stringify({ mode: 'guide', root: own, home, statusDir, guide: { theme: 'dark', states: {} } }))
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: account(who).email } }))
  const child = spawn(process.execPath, [join(bin, 'fake-claude.js'), '--resume', session.resumeUuid!], {
    cwd: work,
    env: { ...process.env, CLAUDE_MULTI_SESSION_ID: session.id, HOME: home, USERPROFILE: home, APPDATA: join(own, 'appdata'), LOCALAPPDATA: join(own, 'localappdata'), CCC_E2E_DATA_DIR: join(own, 'e2e-data') },
  })
  children.push(child)
  child.stdout.resume()
  child.stderr.resume()
  const file = join(statusDir, `${session.id}.json`)
  for (const until = Date.now() + 15000; !existsSync(file);) {
    if (child.exitCode !== null || Date.now() > until) throw new Error('the stand-in wrote no status')
    await new Promise((r) => setTimeout(r, 50))
  }
  return JSON.parse(readFileSync(file, 'utf8')) as Status
}

const weeklyOf = (s: Status) => s.usageBuckets.find((b) => b.label === 'Weekly')!.percent

describe('the account a sample session reports', () => {
  it('is the one of the home it was started with, not the one it was first started on', async () => {
    const sam = account('sam')
    const got = await statusStartedOn('sam')
    expect(got.accountEmail).toBe(sam.email)
    expect(got.rateLimitCurrent).toBe(sam.buckets.session)
    expect(got.rateLimitWeekly).toBe(sam.buckets.weekly)
    expect(weeklyOf(got)).toBe(sam.buckets.weekly)
    expect(got.usageBuckets.find((b) => b.label === 'Fable')!.percent).toBe(sam.buckets.model)
  })

  it('stays its own when it is started on its own account', async () => {
    const alex = account('alex')
    const got = await statusStartedOn('alex')
    expect(got.accountEmail).toBe(alex.email)
    expect(weeklyOf(got)).toBe(alex.buckets.weekly)
  })
})

describe('the figures a sample session reports', () => {
  it('do not grow with the clock, so two recordings of one step show the same', async () => {
    const first = await statusStartedOn('alex', 'clock') as Status & Figures
    const child = children[children.length - 1]
    await new Promise((r) => setTimeout(r, 1600))
    // A command that makes the stand-in write its status again, a good second after the first.
    child.stdin.write('/effort high\r')
    const file = join(root, 'clock', 'status', `${session.id}.json`)
    let later = first
    for (const until = Date.now() + 15000; later.effortLevel !== 'high';) {
      if (Date.now() > until) throw new Error('the stand-in wrote no later status')
      await new Promise((r) => setTimeout(r, 50))
      later = JSON.parse(readFileSync(file, 'utf8')) as Status & Figures
    }
    const figures = (s: Figures) => [s.inputTokens, s.outputTokens, s.costUsd, s.totalDurationMs, s.contextUsedPercent]
    expect(figures(later)).toEqual(figures(first))
    expect(figures(later)).toEqual([session.status.inTok, session.status.outTok, session.status.cost, session.status.durMs, session.status.ctxPct])
  })
})

describe('the walk of the Switch account list', () => {
  it('waits, after the switch, for the weekly figure of the account moved to on the strip', () => {
    const walk = JSON.parse(readFileSync(join(REPO, 'src', 'shared', 'guide', 'walks', 'switch-account.json'), 'utf8')) as { steps: { title: string; acts: { expect?: unknown }[] }[] }
    const moved = walk.steps.find((s) => s.title === 'The session goes on')!
    const expected = moved.acts.flatMap((a) => [a.expect].flat()) as { within?: string; testid?: string; has?: string }[]
    const weekly = expected.find((e) => e && e.testid === 'limit-meter-weekly')
    expect(weekly).toMatchObject({ within: '[data-strip]', has: `${account('sam').buckets.weekly}%` })
  })
})
