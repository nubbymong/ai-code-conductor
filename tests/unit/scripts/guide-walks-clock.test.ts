/**
 * [host] The zone the recording's clock is set to (scripts/guide-walks/lib/clock.cjs).
 * The status strip shows when each limit resets, in the runner's local time,
 * and it has room for an hour of one digit: with two, the words are cut and the
 * walk fails. So whatever hour a run starts at, the zone makes the local time
 * one where the sample's reset times are short.
 *
 * The sample's own figures are read from the staging; nothing is started.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import yaml from 'js-yaml'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'lib', 'clock.cjs'))
const { zoneFor } = req('./clock.cjs') as { zoneFor: (utcHour: number) => { id: string; hours: number } }
const { ACCOUNTS } = createRequire(join(REPO, 'scripts', 'readme-shots', 'stage', 'content.js'))('./content.js') as { ACCOUNTS: { sessionResetsInMin: number; weeklyResetsInDays: number }[] }

const MIN = 60_000
/** The hour as a 12-hour clock shows it. */
const shownHour = (at: number) => ((new Date(at).getUTCHours() + 11) % 12) + 1

describe('the zone of the recording’s clock', () => {
  it('shows every sample limit of the first account with a one-digit hour, at whatever hour a run starts', () => {
    const { sessionResetsInMin, weeklyResetsInDays } = ACCOUNTS[0]
    const wrong: string[] = []
    for (let start = 0; start < 24; start++) {
      const zone = zoneFor(start)
      // A job starts in its hour and records for up to another.
      for (let minute = 0; minute < 120; minute++) {
        const now = Date.UTC(2026, 11, 25, start, minute) + zone.hours * 60 * MIN
        const session = now + sessionResetsInMin * MIN
        const weekly = now + weeklyResetsInDays * 24 * 60 * MIN
        const ok = shownHour(session) <= 9 && shownHour(weekly) <= 9 && new Date(session).getUTCDate() === new Date(now).getUTCDate()
        if (!ok) wrong.push(`start ${start}:00 UTC, minute ${minute}`)
      }
    }
    expect(wrong.slice(0, 3)).toEqual([])
  })

  it('is one Windows knows by this name, at most twelve hours from the runner’s', () => {
    for (let h = 0; h < 24; h++) {
      const zone = zoneFor(h)
      expect(zone.id, String(h)).toMatch(/^(UTC([+-]\d\d)?|[A-Za-z. ]+ Standard Time)$/)
      expect(Math.abs(zone.hours), zone.id).toBeLessThanOrEqual(12)
    }
  })

  it('is set by the recording job before it records', () => {
    const flow = yaml.load(readFileSync(join(REPO, '.github', 'workflows', 'guide-walks.yml'), 'utf8')) as { jobs: { record: { steps: { name?: string; run?: string; shell?: string }[] } } }
    const steps = flow.jobs.record.steps
    const set = steps.findIndex((s) => /tzutil \/s .*lib\/clock\.cjs/.test(s.run ?? ''))
    expect(set).toBeGreaterThan(-1)
    // Git Bash would read /s as a path.
    expect(steps[set].shell).toBe('pwsh')
    // WMI's providers keep the zone they started in and then give a process's
    // start hours off, by which the stage knows its own app to end it: they are
    // ended after the zone is set, and the two clocks are compared.
    expect(steps[set].run).toMatch(/tzutil \/s[\s\S]*Get-Process WmiPrvSE[\s\S]*Stop-Process[\s\S]*Get-CimInstance Win32_Process[\s\S]*StartTime[\s\S]*exit 1/)
    expect(set).toBeLessThan(steps.findIndex((s) => s.name === 'Record'))
  })
})
