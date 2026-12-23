// 2.1.3-beta.40 (lane STAT40, PR 1): what the user-facing surfaces say of the title bar's
// status signals. Only CHANGELOG.md is guarded by CI; the Feature Guide, what Ask Conductor
// knows, the tips, the guided tour's Settings card, the README and the user guide drift
// silently. This pins that each says the same five things (a lost machine is a part of the
// bar only while a tab is open there, Slow is on every build with its thresholds, a wrong
// service waits 10 s, Freezes today is listed on every build, the card names the tabs its
// helper keeps), and that none still says the dot beats or the Froze toast.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const tipText = (id: string): string => flat(JSON.stringify(TIPS_LIBRARY.find((t) => t.id === id)!.variants))
const read = (p: string): string => flat(readFileSync(resolve(ROOT, p), 'utf8'))

const lines = flat(changelog.find((e) => e.version === '2.1.3-beta.40')!.changes.map((c) => c.description).join(' '))

describe('the 2.1.3-beta.40 changelog lines for the title bar signals', () => {
  it('says the lost machine, Slow on every build, the 10 s wait and the keepers', () => {
    for (const w of [
      'names a machine whose link is lost, and the session that needs it, while a tab is open on that machine',
      'Reconnecting', 'Unreachable', 'Not reporting',
      'says Slow for a freeze that is slow now, on every build, in place of the beta Froze toast',
      '20 seconds or more, or three of 5 seconds or more ending within 10 minutes',
      'says Down, Degraded or Fallback only after 10 seconds',
      'says which tabs its session helper keeps running',
    ]) expect(lines, w).toContain(w)
    expect(lines).not.toContain('\u2014')
  })
})

describe('the lost machine, Not reporting and Copy report, said right on every surface (the review round)', () => {
  const guide = read('docs/USER_GUIDE.md')
  const readme = read('README.md')

  it('Services has no broken join, and Not reporting is a helper that has stopped reporting', () => {
    const s = section('services')
    expect(s).not.toContain('), ;')
    expect(s).not.toContain(', ;')
    expect(s).toContain('A helper that gives no report because it is older than this version reads No report (see Known issues); a helper that holds sessions and has stopped reporting reads Not reporting.')
    expect(s).not.toContain('has given no report')
    expect(s).not.toContain('(its helper gave no report)')
    expect(s).toContain('Not reporting (its helper holds sessions and has stopped reporting)')
  })

  it('the lost machine part says what Unreachable is, Disconnected on This computer, the fold, and that Reconnect leaves a live link alone', () => {
    const s = section('services')
    expect(s).toContain('on This computer it reads Disconnected')
    expect(s).toContain('never touches a tab whose link is up')
    expect(s).toContain('With more than one machine lost, the bar folds them into one part that says how many (2 machines)')
    expect(guide).toContain('**Disconnected** on This computer')
    expect(guide).toContain('with more than one machine lost, one part says how many (*2 machines*)')
    expect(lines).toContain('Two or more lost machines are one part that says how many')
    expect(lines).toContain('This computer reads Disconnected')
  })

  it('This week has a Copy, and each surface that tells a user to report a freeze says so', () => {
    const s = section('services')
    expect(s).toContain("Its Copy puts on the clipboard the week's causes")
    expect(s).toContain("then each of today's freezes with its report")
    expect(s).toContain('A freeze is never a toast')
    expect(section('troubleshooting')).toContain('To report a freeze, press Copy on This week')
    expect(tipText('tip.freeze-report')).toContain('To report one, press **Copy** on the line')
    expect(guide).toContain("then each of today's freezes with its report")
    expect(readme).toContain("a **Copy** that carries each of today's with its report")
    expect(lines).toContain('with a Copy report in its header')
  })

  it('the README says an unreachable machine once', () => {
    expect(readme.split('A machine you added that is unreachable shows in the title bar').length - 1).toBe(1)
    expect(readme).toContain('with its session, only while a tab is open on it or a session you left running waits for it. **Reconnect** shows while it is unreachable, and two or more machines are one part that says how many.')
  })
})

describe('the Feature Guide, Ask Conductor, the tips, the tour card, the README and the user guide', () => {
  it('Services says the lost machine part, Slow on every build, the 10 s wait and the keepers', () => {
    const s = section('services')
    for (const w of [
      'The line is on every build.',
      'one freeze of 20 s or more, or three of 5 s or more ending within 10 minutes of each other',
      'Down, Degraded and Fallback show only after 10 seconds',
      'A machine whose link is lost is a part of its own, first in the group',
      'It shows only while a tab is open on that machine',
      'reads Not reporting',
      'the card says Kept and their names, up to three',
    ]) expect(s, w).toContain(w)
    expect(s).not.toContain('beats a few times')
  })

  it('Troubleshooting says Slow in place of a toast, and that This week is on every build', () => {
    const t = section('troubleshooting')
    expect(t).toContain('On every build, Services, Advanced ends with This week')
    expect(t).toContain('makes Services in the title bar say Slow, not a toast')
    expect(t).not.toContain('shows Froze N s')
  })

  it('the freeze tip, the services tip and the Settings card say it too, and none says Froze', () => {
    expect(tipText('tip.freeze-report')).toContain('say **Slow**; press it to open that line')
    expect(tipText('tip.freeze-report')).not.toContain('Froze 8 s')
    expect(tipText('tip.services-panel')).toContain('A machine you added that is unreachable shows in the title bar')
    const settings = flat(JSON.stringify(trainingSteps.find((c) => c.id === 'settings')))
    expect(settings).toContain('a freeze that is slow now makes the part say **Slow**')
    expect(settings).not.toContain('**Froze**')
  })

  it('the What\'s New row for the freeze record says Slow and no Froze toast: the toast is gone on every build', () => {
    // The row is read from the source, not imported: WhatsNewV2Step pulls in the renderer's stores.
    const page = read('src/renderer/onboarding/WhatsNewV2Step.tsx')
    const row = /title: 'Freezes are recorded\.', desc: '([^']*)'/.exec(page)
    expect(row, 'the Freezes are recorded row').not.toBeNull()
    const desc = row![1]
    expect(desc).toContain('Every freeze of 2 s or more is logged and counted in Services, Advanced; a slow one makes Services say Slow.')
    expect(desc).not.toContain('Froze')
    expect(desc).not.toContain('on a beta')
    expect(desc).not.toContain('Copy report')
  })

  it('the README and the user guide say the same, and neither says the dot beats', () => {
    const readme = read('README.md')
    const guide = read('docs/USER_GUIDE.md')
    expect(readme).toContain('a freeze that is slow now makes Services in the title bar say **Slow**')
    expect(guide).toContain('say **Slow**, never a toast; press it to open Advanced at that line')
    expect(guide).toContain('**Down**, **Degraded** or **Fallback** only after 10 seconds')
    for (const t of [readme, guide]) {
      expect(t).not.toContain('shows **Froze**')
      expect(t).not.toContain('then turns amber, with no word')
    }
  })
})
