/**
 * [host] The zone the recorder gives the app's page (scripts/guide-walks/lib/clock.cjs).
 * The status strip shows when each limit resets, in the page's local time,
 * and it has room for an hour of one digit: with two, the words are cut and the
 * walk fails. So whatever hour a run starts at, the zone makes the local time
 * one where the sample's reset times are short. Only a walk that asks for it
 * gets the zone: every other walk keeps the runner's clock, by which the app's
 * main process dates what it lists, so the page and it agree.
 *
 * The sample's own figures are read from the staging; nothing is started.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'lib', 'clock.cjs'))
type Zone = { id: string; hours: number }
const { zoneFor, zoneOf } = req('./clock.cjs') as { zoneFor: (utcHour: number) => Zone; zoneOf: (walk: unknown, utcHour: number) => Zone | null }
const { camera } = req('../record.cjs') as { camera: (page: unknown, zone: Zone | null) => Promise<unknown> }
const WALK_DIR = join(REPO, 'src', 'shared', 'guide', 'walks')
const { ACCOUNTS } = createRequire(join(REPO, 'scripts', 'readme-shots', 'stage', 'content.js'))('./content.js') as { ACCOUNTS: { sessionResetsInMin: number; weeklyResetsInDays: number }[] }

const MIN = 60_000
/** The hour as a 12-hour clock shows it. */
const shownHour = (at: number) => ((new Date(at).getUTCHours() + 11) % 12) + 1

describe('the zone of the recorded page', () => {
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

  it('is named so that a clock of it shows that many hours from the runner’s', () => {
    for (let h = 0; h < 24; h++) {
      const zone = zoneFor(h)
      const at = Date.UTC(2026, 11, 25, h, 30)
      const shown = Number(new Intl.DateTimeFormat('en-US', { timeZone: zone.id, hour: 'numeric', hourCycle: 'h23' }).format(at))
      expect(shown, `${zone.id} at ${h}:30 UTC`).toBe((h + zone.hours + 24) % 24)
    }
  })

  it('is given to the app’s page, and the runner’s own clock is left alone', async () => {
    const sent: [string, unknown][] = []
    const cdp = { send: async (method: string, params: unknown) => { sent.push([method, params]) } }
    const zone = zoneFor(20)
    await camera({ context: () => ({ newCDPSession: async () => cdp }) }, zone)
    expect(sent).toContainEqual(['Emulation.setTimezoneOverride', { timezoneId: zone.id }])
    // The stage knows its own app by when the system says it started: a zone
    // changed under the runner moves what the system says.
    expect(readFileSync(join(REPO, '.github', 'workflows', 'guide-walks.yml'), 'utf8')).not.toMatch(/tzutil|Set-TimeZone/)
  })

  it('is not given to a walk that does not ask for it', async () => {
    const sent: string[] = []
    const cdp = { send: async (method: string) => { sent.push(method) } }
    for (const walk of [{}, { sample: {} }, { sample: { states: { storefront: 'idle' } } }]) expect(zoneOf(walk, 20), JSON.stringify(walk)).toBeNull()
    await camera({ context: () => ({ newCDPSession: async () => cdp }) }, zoneOf({ sample: {} }, 20))
    expect(sent).not.toContain('Emulation.setTimezoneOverride')
    // The size of the window is held all the same.
    expect(sent).toContain('Emulation.setDeviceMetricsOverride')
    expect(zoneOf({ sample: { zone: true } }, 20)).toEqual(zoneFor(20))
  })

  it('is asked for by the status line walk alone', () => {
    const asking = readdirSync(WALK_DIR).filter((f) => f.endsWith('.json') && zoneOf(JSON.parse(readFileSync(join(WALK_DIR, f), 'utf8')), 20))
    expect(asking).toEqual(['status-line.json'])
  })
})
