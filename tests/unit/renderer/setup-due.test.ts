// 2.1.3-beta.45, the one short setup. When it is due (scope section 3): only when no app of ours was ever in use here.
// The rows below are the people it answers for, with app-meta.json as their version left it. And the pages of the
// setup, in order, each with the one thing that holds its Next.
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { setupCovers, setupDue } from '../../../src/renderer/setup/due'
import { firstSetupAsks } from '../../../src/shared/first-setup'
import { setupPages, pageToShow, nextHeld, type HoldState } from '../../../src/renderer/setup/pages'

const fixture = (folder: string, file: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(__dirname, '../../fixtures/upgrade', folder, file), 'utf8')) as Record<string, unknown>

/** What a finished setup of an older version left: every step it knew, its version of the setup, and the version. */
const finished = (version: string, steps: string[]): Record<string, unknown> => ({
  setupVersion: version,
  lastSeenVersion: version,
  lastRunVersion: version,
  completedSteps: Object.fromEntries(steps.map((s) => [s, version])),
  onboardingCompletedVersion: '3',
  onboardingAppVersion: version,
})
const BETA_43_STEPS = ['whatsNewV2', 'machinesMove', 'welcome', 'assistants', 'commandBar', 'statuses', 'findClaude', 'compatibility', 'accounts', 'codexSetup', 'helloCodex', 'github', 'statusline', 'builtinTools', 'transparency', 'finish']

describe('the setup is due only when no app of ours was ever in use here', () => {
  it('a clean computer: the setup', () => {
    expect(setupDue({}, 0)).toBe(true)
  })

  it('in the middle of the old setup (steps marked done, no finish, no version seen, no saved config): the new setup', () => {
    const meta = { setupVersion: '2.1.3-beta.44', lastRunVersion: '2.1.3-beta.44', completedSteps: { welcome: '2.1.3-beta.44', assistants: '2.1.3-beta.44' } }
    expect(setupDue(meta, 0)).toBe(true)
    expect(pageToShow(setupPages('win32'), (meta as Record<string, unknown>).setupPage)).toBe('assistants')
  })

  it('in the middle of the new setup (closed, crashed or restarted): the setup, even with the config its last page saved', () => {
    expect(setupDue({ setupPage: 'adds', lastRunVersion: '2.1.3-beta.45' }, 0)).toBe(true)
    expect(setupDue({ setupPage: 'first', lastRunVersion: '2.1.3-beta.45' }, 1)).toBe(true)
  })

  it('from 2.1.2: never, with its saved configs and without them', () => {
    const meta = fixture('stable-2.1.2', 'app-meta.json')
    expect(setupDue(meta, 3)).toBe(false)
    expect(setupDue(meta, 0)).toBe(false)
  })

  it('from beta.43 and from beta.44: never', () => {
    for (const version of ['2.1.3-beta.43', '2.1.3-beta.44']) {
      const meta = finished(version, BETA_43_STEPS)
      expect(setupDue(meta, 2), version).toBe(false)
      expect(setupDue(meta, 0), version).toBe(false)
    }
  })

  it('from the older app (Claude Command Center): never, by the marks its version left', () => {
    expect(setupDue({ lastSeenVersion: '1.2.0' }, 0)).toBe(false)
    expect(setupDue({ lastTrainingVersion: 5 }, 0)).toBe(false)
    expect(setupDue({ hasCreatedFirstConfig: true }, 0)).toBe(false)
  })

  it('saved configs and no readable marks: in use, so no setup', () => {
    expect(setupDue({}, 2)).toBe(false)
  })

  it('after a finished new setup: never again, for this or a later version', () => {
    expect(setupDue({ setupDone: '2.1.3-beta.45' }, 0)).toBe(false)
    expect(setupDue({ setupDone: '2.1.3-beta.45', setupPage: 'first' }, 1)).toBe(false)
  })
})

describe('the pages, in order, each with the one thing that holds its Next', () => {
  it('a Mac has its permissions page after the fifth, and no other system does', () => {
    expect(setupPages('win32')).toEqual(['assistants', 'sessions', 'adds', 'yours', 'help', 'name', 'first'])
    expect(setupPages('linux')).toEqual(setupPages('win32'))
    expect(setupPages('darwin')).toEqual(['assistants', 'sessions', 'adds', 'yours', 'help', 'mac', 'name', 'first'])
  })

  it('shows the page it was on, and the first page for a mark it does not have', () => {
    const win = setupPages('win32')
    expect(pageToShow(win, 'yours')).toBe('yours')
    expect(pageToShow(win, undefined)).toBe('assistants')
    expect(pageToShow(win, 'mac')).toBe('assistants')
    expect(pageToShow(win, 7)).toBe('assistants')
  })

  const state = (over: Partial<HoldState> = {}): HoldState => ({ readyAssistants: 1, computerName: 'STUDIO-PC', folderThere: true, folderEditorBad: false, ...over })

  it('the assistants page waits for one ready assistant', () => {
    expect(nextHeld('assistants', state({ readyAssistants: 0 }))).toBe(true)
    expect(nextHeld('assistants', state())).toBe(false)
  })

  it('the name page waits for a name, the first session page for a folder that is there', () => {
    expect(nextHeld('name', state({ computerName: '   ' }))).toBe(true)
    expect(nextHeld('name', state())).toBe(false)
    expect(nextHeld('first', state({ folderThere: false }))).toBe(true)
    expect(nextHeld('first', state())).toBe(false)
  })

  it('the kept page waits only while the folder typed cannot be used; the others never wait', () => {
    expect(nextHeld('yours', state({ folderEditorBad: true }))).toBe(true)
    for (const page of ['sessions', 'adds', 'yours', 'help', 'mac'] as const) {
      expect(nextHeld(page, state({ readyAssistants: 0, computerName: '', folderThere: false })), page).toBe(false)
    }
  })
})

describe('the setup covers the window only where the config was read', () => {
  it('is due on a clean computer, and not while a read that failed holds the writes', () => {
    expect(setupCovers({}, 0, false)).toBe(true)
    expect(setupCovers({}, 0, true)).toBe(false)
    expect(setupCovers({ setupDone: '2.1.3-beta.45' }, 0, false)).toBe(false)
  })
})

// Main asks the same marks before the setup's look at an assistant nobody has said yes to.
describe('whether this computer is still in its first setup, as main reads app-meta.json', () => {
  it('is yes while there is no file, none of an older app\'s marks, or the new setup under way', () => {
    expect(firstSetupAsks({ outcome: 'absent' })).toBe(true)
    expect(firstSetupAsks({ outcome: 'ok', value: {} })).toBe(true)
    expect(firstSetupAsks({ outcome: 'ok', value: { setupPage: 'sessions' } })).toBe(true)
  })

  it('is no once a setup or a release was finished here, for what an older app left, and for a file that does not read', () => {
    for (const value of [{ setupDone: '2.1.3-beta.45' }, { onboardingCompletedVersion: 3 }, { lastSeenVersion: '2.1.2' }, { setupPage: 'sessions', setupDone: 'x' }, { onboardingAppVersion: '2.1.2' }, { lastTrainingVersion: '' }, { hasCreatedFirstConfig: true }]) {
      expect(firstSetupAsks({ outcome: 'ok', value }), JSON.stringify(value)).toBe(false)
    }
    expect(firstSetupAsks({ outcome: 'unreadable' })).toBe(false)
  })
})
