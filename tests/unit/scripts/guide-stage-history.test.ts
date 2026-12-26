/**
 * [host] The sample history of the Feature Guide recordings says what its
 * second account has used (scripts/readme-shots/stage/content.js codexRollout,
 * written by seed.js). The app reads the figure of an account with no session
 * from the newest rollout of its sessions folder, so these write that account's
 * history into a folder of the test's own and read it with the app's own
 * reader. The switch account walk shows the same figure.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { readLastSeenAllowance, realCodexUsageFsPort } from '../../../src/main/providers/codex/usage'
import { readingToBuckets } from '../../../src/main/providers/codex/rate-limits'
import { planLabelFor } from '../../../src/shared/usage-types'

const REPO = resolve(__dirname, '..', '..', '..')
const STAGE_DIR = join(REPO, 'scripts', 'readme-shots', 'stage')
const HOUR = 3_600_000
const DAY = 24 * HOUR
const WEEK = 7 * DAY

const C = createRequire(join(STAGE_DIR, 'content.js'))('./content.js') as {
  CODEX_ACCOUNTS: { key: string; accountId: string; plan: string }[]
  CODEX_HISTORY: { account: string; daysAgo: number; turns: number }[]
  codexRollout: (r: unknown, o: { now: number; id: string; rint: (lo: number, hi: number) => number }) => { file: string; lines: string[]; endedAt: number }
}
const account = C.CODEX_ACCOUNTS.find((a) => a.key === 'reviews')!

/** What the switch list shows for the account: its week's share and the hours to that week's reset. */
const SHARE = 7
const HOURS = 120

let folder = ''
afterEach(() => {
  if (folder) rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  folder = ''
})

/** The account's history as the seed writes it, as of `now`, in a sessions folder of this test's own. */
function seeded(now: number): { sessions: string; lines: string[] } {
  folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'stage-history-')))
  const sessions = join(folder, 'sessions')
  const lines: string[] = []
  const history = C.CODEX_HISTORY.filter((r) => r.account === account.key)
  for (const [i, r] of history.entries()) {
    const id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
    const rollout = C.codexRollout(r, { now, id, rint: (lo) => lo })
    const file = join(sessions, ...rollout.file.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, rollout.lines.join('\n') + '\n')
    utimesSync(file, new Date(rollout.endedAt), new Date(rollout.endedAt))
    lines.push(...rollout.lines)
  }
  return { sessions, lines }
}

describe('the sample history of the account that has no session', () => {
  it('gives the app its week’s share and the hours to the reset, on the account’s own plan', async () => {
    const now = Date.now()
    const reading = await readLastSeenAllowance(seeded(now).sessions, realCodexUsageFsPort(), now)
    expect(reading).not.toBeNull()
    expect(planLabelFor(reading!.planType)).toBe(account.plan)
    // The newest conversation's figure, not an older one's.
    expect(now - reading!.readingAt!).toBeLessThan(2 * DAY)
    const week = readingToBuckets(reading).find((b) => b.group === 'weekly')!
    expect(week.percent).toBe(SHARE)
    expect(Math.ceil((Date.parse(week.resetsAt) - now) / HOUR)).toBe(HOURS)
  })

  it('writes, beside each token count, a week that holds the time of that count', () => {
    const counts = seeded(Date.now()).lines.map((l) => JSON.parse(l)).filter((l) => l.payload.type === 'token_count')
    expect(counts.length).toBeGreaterThan(3)
    for (const c of counts) {
      const at = Date.parse(c.timestamp)
      const week = c.payload.rate_limits?.secondary
      expect(week?.window_minutes, c.timestamp).toBe(WEEK / 60_000)
      expect(week.resets_at * 1000, c.timestamp).toBeGreaterThan(at)
      expect(week.resets_at * 1000 - WEEK, c.timestamp).toBeLessThanOrEqual(at)
    }
  })

  it('is the figure the switch account walk waits for', () => {
    const walk = JSON.parse(readFileSync(join(REPO, 'src', 'shared', 'guide', 'walks', 'switch-account.json'), 'utf8')) as {
      steps: { acts?: { expect?: { testid?: string; has?: string } | { testid?: string; has?: string }[] }[] }[]
    }
    const waits = walk.steps.flatMap((s) => (s.acts ?? []).flatMap((a) => [a.expect ?? []].flat()))
    expect(waits.filter((w) => w.testid === `switch-row-${account.accountId}-week`).map((w) => w.has)).toEqual([`${SHARE}%`])
  })
})
