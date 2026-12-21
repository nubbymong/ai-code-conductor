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
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../src/shared/providers'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
// The two review tools, named from the provider list, the second provider's first as
// the page orders them: this file names no harness (the legacy gate does not match it).
const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const cap = (id: string): string => id[0].toUpperCase() + id.slice(1)
const FIRST_REVIEW = `${cap(SECOND)} review`
const SECOND_REVIEW = `${cap(DEFAULT_PROVIDER_ID)} review`

describe('the Vision browser follows its switch: what every surface says', () => {
  it('the tip: the browser starts at the first vision call and ends after 15 minutes, and stops when either switch goes off', () => {
    const tip = TIPS_LIBRARY.find((t) => t.variants.primary.title === 'Agent tools')!.variants.primary.body
    expect(tip).toContain('The app starts its headless Chrome/Edge at the first vision call, not when it starts, ends it 15 minutes after the last one once no session holding a page in it is working, and stops it when **Vision** or **Agent tools** goes off')
    expect(tip).toContain('Start browser says why while a switch is off')
    expect(tip).not.toContain('starts its headless Chrome/Edge when it starts')
    expect(tip).not.toContain('runs its headless Chrome/Edge while')
  })

  it('the Feature Guide (Ask Conductor answers from it): the services card and the tools card', () => {
    const services = section('services')
    expect(services).toContain('(while Vision and Agent tools are on, the app starts the browser when an agent first uses a vision tool, not when the app starts, ends it 15 minutes after the last vision call once no session that holds a page in it is working, and starts it again if it stops by itself in between, up to four times in a row)')
    expect(services).toContain('Start browser is refused while a switch is off, and says Vision is off or Agent tools are off (turning either off stops the browser, and turning it back on starts nothing: the next vision call does)')
    expect(services).not.toContain('(the app starts it when it starts, and again')
    // The sentence the existing Stop browser pin reads whole is untouched.
    expect(services).toContain('Stop browser ends it for this run; one that failed says Not started or Not stopped')
    const tools = section('tools')
    expect(tools).toContain('Vision off stops the browser (so does turning Agent tools off); a vision tool a session calls after that says which switch is off.')
  })

  it('the README and the user guide', () => {
    const readme = read('README.md')
    expect(readme).toContain('Vision on lets its browser run, starting at the first vision call and ending 15 minutes after the last once no session holding a page in it is working, and Vision off stops it')
    expect(readme).toContain('Start browser says why while Vision or Agent tools is off')
    const guide = read('docs/USER_GUIDE.md')
    expect(guide).toContain('except while Vision or Agent tools is off, when it says *Vision is off* or *Agent tools are off* (turning either off stops the browser, and turning it back on starts nothing: the next vision call does)')
  })

  it('the training step: the browser rule in its summary, with and without the first assistant', () => {
    const step = trainingSteps.find((s) => s.id === 'vision')!
    expect(step.summary).toContain('Vision on lets its browser run, starting at the first vision call and ending 15 minutes after the last once no session holding a page in it is working; off stops it.')
    expect(step.withoutClaude!.summary).toContain('Vision on lets its browser run, starting at the first vision call and ending 15 minutes after the last once no session holding a page in it is working; off stops it.')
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
    // 2.1.3-beta.40: the Host screenshots tool and its switch are gone, and this page is read by every
    // new install and by anyone coming from before 2.0.0, so it names the two switches that remain.
    expect(src).toContain("Vision and code review each get a real switch, and the Agent Canvas is always on.")
    expect(src).not.toContain('Vision, code review and host screenshots')
    expect(src.toLowerCase()).not.toContain('host screenshots')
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

// 2.1.3-beta.39 (Agent tools, PR 2): the two What's New lines the page's PR
// writes are the brief's words. The first answers the owner's complaint (a
// switch with no label) and so says every switch is named and says On or Off
// beside it; the second says where the removed section's contents went,
// including where the account reviews use is now.
describe('the page\'s What\'s New lines are the brief\'s words', () => {
  const lines = changelog.find((e) => e.version === '2.1.3-beta.39')!.changes.map((c) => c.description)

  it('the page names every switch and says On or Off beside it, with the machines named and marked', () => {
    expect(lines).toContain(`The Agent tools page says On or Off beside every switch: Agent tools at the top, then a row each for Vision, ${FIRST_REVIEW}, ${SECOND_REVIEW} and Host screenshots. The Agent Canvas has a row and no switch: it is always on while Agent tools are on, and one you turned off in an earlier build is on again. In use on shows each machine's mark and name; point at one for its sessions.`)
  })

  it('Settings, General has no Built-in Tools, and says where the account reviews use is', () => {
    expect(lines).toContain('Settings, General no longer has Built-in Tools: its switches are on the Agent tools page, and the account reviews use is in Settings, Accounts.')
  })

  it('no line claims what the build does not do: Setup\'s step heading is a question, so no line says the step is now called Agent tools', () => {
    expect(lines.join('\n')).not.toContain('step is now called Agent tools')
    expect(lines.join('\n')).not.toContain('one home each')
  })
})

// No tip sends a user to Settings, General for the tools master, and each says
// what the page is called.
describe('the tips name the Agent tools page, not Settings, General', () => {
  const body = (title: string): string => {
    for (const t of TIPS_LIBRARY) for (const v of Object.values(t.variants)) if (v?.title === title) return v.body
    throw new Error('no tip titled ' + title)
  }

  it('the push-to-browser tip needs Agent tools on, on the Agent tools page', () => {
    const tip = body('Agent Pushes to Your Browser')
    expect(tip).toContain('Needs **Agent tools** on (the Agent tools page, the spanner on the rail).')
    expect(tip).not.toContain('Settings, General')
  })

  it('the remote status tip says where the line comes from, and no longer sends anyone to the Agent tools page', () => {
    const tip = body('What a Remote Session Reports Back')
    // 2.1.3-beta.39: the status line comes through the session helper whatever Agent tools says (remote-helper/signals.ts asks: only the tools follow it).
    expect(tip).toContain('All of this comes through the **session helper** on the machine. If a remote status line is the only one missing, press **Check** for its machine on the **Machines** page, then **Restart** the tab.')
    expect(tip).not.toMatch(/Agent tools|the spanner page/)
  })

  it('no tip body sends anyone to Settings, General for the built-in or Conductor tools', () => {
    for (const t of TIPS_LIBRARY) {
      for (const v of Object.values(t.variants)) {
        if (!v) continue
        expect(v.body, t.id).not.toMatch(/(built-in|Conductor) tools[^.]{0,40}Settings, General/i)
      }
    }
  })
})

// A comment that puts a tool switch in the Vision row is read as the
// switch's home by the next lane. (Host screenshots, once a row of its own, was
// removed in 2.1.3-beta.40.)
describe('no source comment puts a tool switch in the Vision row, or the tool toggles in Settings', () => {
  it.each([
    'src/main/conductor-mcp-server.ts',
    `src/main/providers/${SECOND}/conductor-tools.ts`,
    'src/renderer/stores/settingsStore.ts',
  ])('%s', (file) => {
    const text = read(file)
    expect(text).not.toMatch(/Vision row/)
    expect(text).not.toContain('(onboarding p6 / Settings)')
    // The Settings, General section is gone; the Agent tools page and onboarding are the writers.
    expect(text).not.toContain('Settings, General, Built-in Tools')
  })
})
