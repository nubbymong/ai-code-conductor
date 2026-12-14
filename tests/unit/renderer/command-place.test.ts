// @vitest-environment jsdom
/**
 * Command buttons v1 (approved 2026-12-11, canvas b02fbd20; ADR-040, PR 2):
 * where a command button runs.
 *
 * A partner button holds a place. Absent is the session's machine, which is
 * what every button stored before it means, so a load writes nothing. 'here'
 * is this computer: on a tab whose session runs on another machine (a far
 * tab), this computer's partner; on a tab on this computer, its one partner,
 * where every button runs whatever it holds. A value this build does not know
 * fails closed: not run, greyed in "N more" with its reason.
 *
 * Pinned (each named for the mutant it turns red):
 *   the place rule: 'here' on a far tab is this computer's partner (mutant 3)
 *   a secret reaches this computer's partner of a far tab (mutant 4)
 *   a load writes nothing and adds no place (mutant 5)
 *   an unknown place is not read as the session's machine (mutant 6)
 *   the words: the chip's hover is its place on a far tab only; the mark
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  placeOf, placeKnown, partnerFor, partnerRunsHere, tabIsFar, chipPlaceWord, chipShowsHere,
  tabPlaceWord, storedPlaceWord, machineWord, PLACE_WORDS, COMMAND_PLACES,
} from '../../../src/renderer/lib/command-place'
import { sessionCapabilities } from '../../../src/renderer/lib/session-capabilities'
import { inapplicability, planBar, chipHover, chipTitle, clusterTitle } from '../../../src/renderer/components/command-bar/layout'
import type { CustomCommand } from '../../../src/renderer/stores/commandStore'

const FAR_SESSION = { sessionType: 'ssh' as const, provider: 'claude' as const, configId: 'cfg-1', sshConfig: { host: '10.0.0.9', port: 22, username: 'u' } }
const NEAR_SESSION = { sessionType: 'local' as const, provider: 'claude' as const, configId: 'cfg-1' }
const far = sessionCapabilities(FAR_SESSION, 'build-box')
const farUnnamed = sessionCapabilities(FAR_SESSION)
const near = sessionCapabilities(NEAR_SESSION)

const cmd = (over: Partial<CustomCommand> & Record<string, unknown> = {}): CustomCommand => ({
  id: 'c1', label: 'Test', prompt: 'npm test', scope: 'global', kind: 'shell', target: 'partner', ...over,
} as CustomCommand)

describe('the place a stored button holds', () => {
  it('absent is the session\'s machine; the two known values are themselves', () => {
    expect(placeOf({})).toBe('session')
    expect(placeOf({ place: 'session' })).toBe('session')
    expect(placeOf({ place: 'here' })).toBe('here')
    expect(COMMAND_PLACES).toEqual(['session', 'here'])
  })

  it('mutant 6: a value this build does not know is null, never the session\'s machine', () => {
    for (const v of ['mars', '', 'HERE', null, 1, {}]) {
      expect(placeOf({ place: v })).toBeNull()
      expect(placeKnown(cmd({ place: v as never }))).toBe(false)
      expect(partnerFor({ place: v }, far)).toBeNull()
      expect(partnerFor({ place: v }, near)).toBeNull()
    }
  })

  it('a prompt and a page hold no place, so an odd value on them is not read', () => {
    expect(placeKnown(cmd({ kind: 'prompt', target: 'claude', place: 'mars' as never }))).toBe(true)
    expect(placeKnown(cmd({ kind: 'page', target: undefined, pageUrl: 'https://x', place: 'mars' as never }))).toBe(true)
  })
})

describe('mutant 3: which partner a press types into', () => {
  it('a far tab is one whose partner runs on another machine', () => {
    expect(tabIsFar(far)).toBe(true)
    expect(tabIsFar(near)).toBe(false)
  })

  it('on a far tab: here is this computer\'s partner, anything else the session\'s', () => {
    expect(partnerFor({ place: 'here' }, far)).toBe('here')
    expect(partnerFor({ place: 'session' }, far)).toBe('session')
    expect(partnerFor({}, far)).toBe('session')
    expect(partnerRunsHere({ place: 'here' }, far)).toBe(true)
    expect(partnerRunsHere({}, far)).toBe(false)
  })

  it('on a tab on this computer every button runs in its one partner', () => {
    expect(partnerFor({ place: 'here' }, near)).toBe('session')
    expect(partnerFor({}, near)).toBe('session')
    expect(partnerRunsHere({ place: 'here' }, near)).toBe(true)
    expect(partnerRunsHere({}, near)).toBe(true)
  })

  it('caps.runsOn: a here button runs on this computer on a far tab', () => {
    expect(far.runsOn('partner', 'here')).toBe('local')
    expect(far.runsOn('partner', 'session')).toBe('remote')
    expect(far.runsOn('partner')).toBe('remote')
    expect(far.runsOn('claude', 'here')).toBe('remote')
    expect(near.runsOn('partner', 'session')).toBe('local')
  })
})

describe('mutant 4: a secret reaches a shell on this computer only', () => {
  it('this computer\'s partner of a far tab takes it; the machine\'s does not', () => {
    expect(far.canDeliverSecret('partner', 'here')).toBe(true)
    expect(far.canDeliverSecret('partner', 'session')).toBe(false)
    expect(far.canDeliverSecret('partner')).toBe(false)
    expect(near.canDeliverSecret('partner', 'session')).toBe(true)
    expect(near.canDeliverSecret('partner', 'here')).toBe(true)
    // An unknown place never does.
    expect(near.canDeliverSecret('partner', null)).toBe(false)
  })

  it('a secret button set to the session\'s machine is greyed on a far tab with "this computer only"', () => {
    expect(inapplicability(cmd({ hasSecretArg: true }), far)).toEqual({ reason: 'this computer only', why: 'This computer only' })
    expect(inapplicability(cmd({ hasSecretArg: true, place: 'here' }), far)).toBeNull()
    expect(inapplicability(cmd({ hasSecretArg: true }), near)).toBeNull()
  })
})

describe('mutant 6: an unknown place fails closed on the row', () => {
  it('not run: greyed in its band\'s "N more" with its reason', () => {
    const odd = cmd({ id: 'odd', label: 'Odd', place: 'mars' as never })
    for (const caps of [far, near]) {
      expect(inapplicability(odd, caps)).toEqual({ reason: PLACE_WORDS.unknown, why: 'Unknown place' })
      const [global] = planBar([odd], [], caps, 'cfg-1')
      expect(global.chips.map((c) => c.id)).toEqual([])
      expect(global.inapplicable).toEqual([{ cmd: odd, reason: 'Unknown place' }])
    }
  })

  it('a known place stays on the row', () => {
    const [global] = planBar([cmd({ place: 'here' }), cmd({ id: 'c2' })], [], far, 'cfg-1')
    expect(global.chips.map((c) => c.id)).toEqual(['c1', 'c2'])
    expect(global.inapplicable).toEqual([])
  })
})

describe('the words', () => {
  it('a chip\'s hover on a far tab is its place and nothing else', () => {
    expect(chipPlaceWord(cmd({ place: 'here' }), far, 'shell')).toBe('This computer')
    expect(chipPlaceWord(cmd(), far, 'shell')).toBe('build-box')
    expect(chipPlaceWord(cmd(), farUnnamed, 'shell')).toBe("Session's machine")
    expect(chipHover(cmd({ place: 'here' }), far)).toBe('This computer')
    expect(chipHover(cmd(), far)).toBe('build-box')
  })

  it('no hover on a tab on this computer, nor for a prompt or a page', () => {
    expect(chipHover(cmd({ place: 'here' }), near)).toBeUndefined()
    expect(chipHover(cmd(), near)).toBeUndefined()
    expect(chipHover(cmd({ kind: 'prompt', target: 'claude' }), far)).toBeUndefined()
    expect(chipHover(cmd({ kind: 'page', target: undefined, pageUrl: 'https://x' }), far)).toBeUndefined()
  })

  it('the here mark: a here button on a far tab only', () => {
    expect(chipShowsHere(cmd({ place: 'here' }), far)).toBe(true)
    expect(chipShowsHere(cmd(), far)).toBe(false)
    expect(chipShowsHere(cmd({ place: 'here' }), near)).toBe(false)
    expect(chipShowsHere(cmd({ kind: 'prompt', target: 'claude', place: 'here' }), far)).toBe(false)
  })

  it('the shell mark is one Partner terminal; a terminal-only tab\'s own is This terminal', () => {
    expect(clusterTitle('partner')).toBe('Partner terminal')
    expect(clusterTitle('main-shell')).toBe('This terminal')
  })

  it('a place on this tab, for the chip\'s menu', () => {
    expect(tabPlaceWord(cmd({ kind: 'prompt', target: 'claude' }), far, 'prompt')).toBe('Agent')
    expect(tabPlaceWord(cmd({ place: 'here' }), far, 'shell')).toBe('This computer')
    expect(tabPlaceWord(cmd(), far, 'shell')).toBe('build-box')
    expect(tabPlaceWord(cmd(), near, 'shell')).toBe('This computer')
    expect(tabPlaceWord(cmd({ place: 'mars' as never }), near, 'shell')).toBe('Unknown place')
    expect(tabPlaceWord(cmd({ target: 'claude' }), near, 'shell')).toBe('This terminal')
    expect(tabPlaceWord(cmd({ kind: 'page', target: undefined }), far, 'page')).toBeUndefined()
    expect(chipTitle(cmd({ label: 'Test', place: 'here' }), far)).toBe('Test — Command · This computer · All configs')
    expect(chipTitle(cmd({ label: 'Test' }), far)).toBe('Test — Command · build-box · All configs')
  })

  it('a stored place, for the settings list', () => {
    const gen = sessionCapabilities(null)
    expect(storedPlaceWord(cmd(), 'shell', gen)).toBe("Session's machine")
    expect(storedPlaceWord(cmd({ place: 'here' }), 'shell', gen)).toBe('This computer')
    expect(storedPlaceWord(cmd({ scope: 'config', configId: 'cfg-1' }), 'shell', far)).toBe('build-box')
    expect(storedPlaceWord(cmd({ scope: 'config', configId: 'cfg-1' }), 'shell', near)).toBe('This computer')
    expect(storedPlaceWord(cmd({ kind: 'prompt', target: 'claude' }), 'prompt', far)).toBe('Agent')
    expect(storedPlaceWord(cmd({ kind: 'page', target: undefined }), 'page', far)).toBeUndefined()
  })

  it('a machine is named by its given name, never its address', () => {
    expect(machineWord(far)).toBe('build-box')
    expect(machineWord(farUnnamed)).toBe("Session's machine")
    expect(far.machineName).toBe('build-box')
    // A tab on this computer has no machine name, whatever it is handed.
    expect(sessionCapabilities(NEAR_SESSION, 'build-box').machineName).toBeUndefined()
    for (const w of [chipHover(cmd(), farUnnamed), chipTitle(cmd(), farUnnamed)]) expect(w).not.toContain('10.0.0.9')
  })

  it('no word says "this PC"', () => {
    const all = [...Object.values(PLACE_WORDS), clusterTitle('partner'), clusterTitle('main-shell')]
    for (const w of all) expect(w.toLowerCase()).not.toContain('this pc')
  })
})

describe('mutant 5: a load writes nothing and adds no place', () => {
  const saves: Array<{ key: string; data: unknown }> = []
  beforeEach(() => {
    saves.length = 0
    ;(globalThis as any).window.electronAPI = {
      config: { save: vi.fn((key: string, data: unknown) => { saves.push({ key, data }); return Promise.resolve(true) }) },
    }
  })

  it('buttons with no place, here and an unknown place load as stored', async () => {
    const { hydrateStores } = await import('../../../src/renderer/utils/configHydration')
    const { useCommandStore } = await import('../../../src/renderer/stores/commandStore')
    const stored = [
      { id: 'a', label: 'Test', prompt: 'npm test', scope: 'global', kind: 'shell', target: 'partner', order: 0 },
      { id: 'b', label: 'Here', prompt: 'npm run lint', scope: 'global', kind: 'shell', target: 'partner', place: 'here', order: 1 },
      { id: 'c', label: 'Odd', prompt: 'ls', scope: 'global', kind: 'shell', target: 'partner', place: 'mars', order: 2 },
      { id: 'd', label: 'Review', prompt: 'Review the diff', scope: 'global', kind: 'prompt', target: 'claude', order: 3 },
    ]
    hydrateStores({ commands: stored, commandBarUi: { upgradeReviewVersion: 1 } })
    await Promise.resolve()
    expect(saves.filter((s) => s.key === 'commands')).toEqual([])
    const loaded = useCommandStore.getState().commands
    expect(loaded.map((c) => ('place' in c ? c.place : 'absent'))).toEqual(['absent', 'here', 'mars', 'absent'])
  })
})
