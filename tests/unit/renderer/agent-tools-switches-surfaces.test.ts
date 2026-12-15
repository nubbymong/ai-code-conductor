// 2.1.3-beta.39 (Agent tools, PR 1) user-facing surface sweep. The PR changes
// what two things do, and the changelog is the only surface a guard checks:
//
//   - the Agent Canvas has no switch (it is always on while Agent tools are);
//   - Vision's switch governs Vision's browser: on runs it, off stops it, and
//     Start browser is refused, with the switch's name, while it is off.
//
// So this pins the other surfaces a user reads: the tip, the training step, the
// README and the user guide, and the Feature Guide the app answers from. None
// may say the browser starts "when the app starts" with no condition, give the
// Agent Canvas a switch, or leave the Vision rule out.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'
import { changelog } from '../../../src/renderer/changelog'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)

describe('the Vision browser follows its switch: what every surface says', () => {
  it('the tip: the browser runs while Vision and Agent tools are on, and stops when either goes off', () => {
    const tip = TIPS_LIBRARY.find((t) => t.variants.primary.title === 'Agent tools')!.variants.primary.body
    expect(tip).toContain('The app runs its headless Chrome/Edge while **Vision** and **Agent tools** are on, and stops it when either goes off')
    expect(tip).toContain('Start browser says why while a switch is off')
    expect(tip).not.toContain('starts its headless Chrome/Edge when it starts')
  })

  it('the Feature Guide (Ask Conductor answers from it): the services card and the tools card', () => {
    const services = section('services')
    expect(services).toContain('(while Vision and Agent tools are on, the app starts it when it starts, and again when it stops, up to four times in a row)')
    expect(services).toContain('Start browser is refused while a switch is off, and says Vision is off or Agent tools are off (turning either off stops the browser, and turning it back on starts it)')
    expect(services).not.toContain('(the app starts it when it starts, and again')
    // The sentence the existing Stop browser pin reads whole is untouched.
    expect(services).toContain('Stop browser ends it for this run; one that failed says Not started or Not stopped')
    const tools = section('tools')
    expect(tools).toContain('Vision on runs its browser, and Vision off stops it (so does turning Agent tools off); a vision tool a session calls after that says which switch is off.')
  })

  it('the README and the user guide', () => {
    const readme = read('README.md')
    expect(readme).toContain('Vision on runs its browser and Vision off stops it')
    expect(readme).toContain('Start browser says why while Vision or Agent tools is off')
    const guide = read('docs/USER_GUIDE.md')
    expect(guide).toContain('except while Vision or Agent tools is off, when it says *Vision is off* or *Agent tools are off* (turning either off stops the browser, and turning it back on starts it)')
  })

  it('the training step: the browser rule in its summary, with and without the first assistant', () => {
    const step = trainingSteps.find((s) => s.id === 'vision')!
    expect(step.summary).toContain('Vision on runs its browser and off stops it.')
    expect(step.withoutClaude!.summary).toContain('Vision on runs its browser and off stops it.')
  })
})

describe('the Agent Canvas has no switch: what every surface says', () => {
  const NONE = 'the Agent Canvas has none: it is always on while Agent tools are on'

  it('the README row says it, and the training step does in both summaries', () => {
    expect(read('README.md')).toContain(`its switch (${NONE})`)
    const step = trainingSteps.find((s) => s.id === 'vision')!
    expect(step.summary).toContain(`its switch (${NONE})`)
    expect(step.withoutClaude!.summary).toContain(`its switch (${NONE})`)
  })

  // What's New is read by someone coming from an older build, so a line about
  // the tools they were given must still be true today.
  it('What\'s New names no switch for the Agent Canvas, in the 2.0.0 line or the beta.38 one', () => {
    const src = read('src/renderer/onboarding/WhatsNewV2Step.tsx')
    expect(src).toContain("Vision, code review and host screenshots each get a real switch, and the Agent Canvas is always on.")
    // One line of at most 110 characters (upgrade-flow.test.ts): it says the canvas has none.
    expect(src).toContain('behind a spanner, with a switch for each tool but the Agent Canvas.')
    expect(src).not.toContain('host screenshots and the Agent Canvas each get a real switch')
    expect(src).not.toContain('with one switch for each tool')
  })

  it('the training step\'s bullets and highlights give the canvas no switch of its own', () => {
    const step = trainingSteps.find((s) => s.id === 'vision')!
    const lines = [...step.highlights, ...(step.bullets ?? []), ...(step.withoutClaude?.highlights ?? []), ...(step.withoutClaude?.bullets ?? [])]
    for (const line of lines) {
      if (/each tool, the machines using it, its switch/.test(line)) expect(line, line).toContain('(Agent Canvas is always on)')
    }
  })
})

// The ring is drawn by the shared ToggleSwitch alone. Most of Settings' switches
// are SettingsPage's own Toggle, which draws none, so a What's New line that says
// "in Settings" for the ring is false for a user who opens Settings, General.
describe('the off ring line in What\'s New names only surfaces that draw the ring', () => {
  const line = changelog.find((e) => e.version === '2.1.3-beta.39')!.changes.find((c) => c.description.includes('thin ring'))!.description

  it('names the Agent tools page, the Providers card in Settings, Accounts, and the GitHub panel', () => {
    expect(line).toContain('on the Agent tools page, on the Providers card in Settings, Accounts and in the GitHub panel')
  })

  it('does not name Settings as a whole: SettingsPage\'s own Toggle draws no ring', () => {
    expect(line).not.toMatch(/\bin Settings\b(?!, Accounts)/)
    expect(read('src/renderer/components/SettingsPage.tsx')).not.toContain('switch-off-ring')
    expect(read('src/renderer/components/SettingsPage.tsx')).not.toMatch(/import ToggleSwitch/)
  })

  it('each surface it names draws the shared ToggleSwitch', () => {
    for (const file of [
      'src/renderer/components/AgentToolsPage.tsx',
      'src/renderer/components/settings/accounts/ProvidersCard.tsx',
      'src/renderer/components/github/config/AccountPanel.tsx',
      'src/renderer/components/github/config/AppWideFeatures.tsx',
    ]) {
      expect(read(file), file).toMatch(/import ToggleSwitch from '[^']*ToggleSwitch'/)
    }
  })
})
