/**
 * S2.7.3, the harness contract: the judge's own rows (src/main/providers/core/harness.ts harnessProblems), each
 * problem it names shown reachable, and a FIXTURE HARNESS, a third harness in this test only: claiming Basic it
 * passes with Basic's items alone, claiming Middle without Middle's items it fails by name, and any built-in row fails
 * it. That is the proof a third harness has a checklist to build against. The two shipped packages are held to their
 * claims by the conformance block (tests/wp1/provider-conformance.test.ts).
 *
 * Names no provider by its word (the WP1 gate): a first-party id is read from PROVIDER_IDS.
 */
import { describe, it, expect } from 'vitest'
import { HARNESS_ITEMS, HARNESS_LEVELS, HARNESS_PLACES } from '../../../src/shared/providers/harness'
import type { HarnessCell, HarnessClaim } from '../../../src/shared/providers/harness'
import { harnessProblems, memberProblem, claimCells } from '../../../src/main/providers/core/harness'
import { PROVIDER_IDS } from '../../../src/shared/providers'

/** A group of operations as a class, its methods on the prototype and no field of its own. */
class MethodGroup {
  start(): void {}
}

/** A session provider of the fixture harness, as a class (its methods on the prototype, as a package's are). */
class FixtureSession {
  readonly id = 'fixture'
  readonly displayName = 'Fixture'
  readonly exitKeys = [{ data: '\x03', atMs: 0 }]
  readonly heldHookKinds = ['Stop']
  readonly remoteLaunch = { launch: () => ({}), hostReads: () => [], statusLine: () => null }
  readonly lifecycle = { bind: () => {}, unbind: () => {}, describe: () => ({}), takeOver: () => undefined, serveUnseen: () => {} }
  readonly emptyList: readonly string[] = []
  readonly emptyRecord = {}
  readonly methodGroup = new MethodGroup()
  readonly off = false
  readonly count = 3
  buildSpawnCommand(): { cmd: string; args: string[]; env: Record<string, string> } { return { cmd: 'fixture', args: [], env: {} } }
  detectUiRunning(): boolean { return true }
  programStatus(): string { return 'working' }
  hookEvents(): void {}
  deliverStatus(): void {}
}

const m = (...members: string[]): HarnessCell => ({ members })
const placed = (local: HarnessCell, helperHere: HarnessCell = local, helperThere: HarnessCell = local) => ({ local, helperHere, helperThere })
/** Basic's items, each by the fixture's own members. */
const BASIC = {
  name: m('displayName', 'session.displayName'),
  icon: m('mark'),
  launchLine: m('session.buildSpawnCommand'),
  tab: placed(m('session.lifecycle.bind', 'session.lifecycle.unbind', 'session.lifecycle.describe'), m('session.heldHookKinds', 'session.lifecycle.takeOver'), m('session.remoteLaunch.launch', 'session.remoteLaunch.hostReads')),
  restartClose: placed(m('session.exitKeys', 'session.detectUiRunning')),
  status: placed(m('session.programStatus')),
} as const
const MIDDLE_ONLY = {
  events: placed(m('session.hookEvents')),
  statusLine: placed(m('session.deliverStatus'), m('session.deliverStatus'), m('session.remoteLaunch.statusLine')),
} as const
const fixture = (harness: unknown, id = 'fixture') => ({ id, displayName: 'Fixture', mark: 'fixture-mark', session: new FixtureSession(), harness })
const claim = (level: string, items: Record<string, unknown>, firstParty?: unknown): HarnessClaim => ({ level, items, ...(firstParty === undefined ? {} : { firstParty }) } as unknown as HarnessClaim)
const BUILT_IN = { builtIn: { file: 'src/main/pty-manager.ts', export: 'spawnPty' } }

describe('the checklist', () => {
  it('three levels in order, three places, thirteen items; only a name, an icon and a launch line have no place', () => {
    expect([...HARNESS_LEVELS]).toEqual(['basic', 'middle', 'full'])
    expect([...HARNESS_PLACES]).toEqual(['local', 'helperHere', 'helperThere'])
    expect(HARNESS_ITEMS.map((i) => `${i.level}:${i.id}`)).toEqual([
      'basic:name', 'basic:icon', 'basic:launchLine', 'basic:tab', 'basic:restartClose', 'basic:status',
      'middle:events', 'middle:statusLine',
      'full:accountIsolation', 'full:weeklyUsage', 'full:switchCarry', 'full:resume', 'full:sentinel',
    ])
    expect(HARNESS_ITEMS.filter((i) => !i.places).map((i) => i.id)).toEqual(['name', 'icon', 'launchLine'])
  })
})

describe('the fixture harness: a third harness has a checklist to build against', () => {
  it('claiming Basic, it passes with Basic\'s items alone', () => {
    expect(harnessProblems(fixture(claim('basic', BASIC)))).toEqual([])
  })

  it('claiming Middle without Middle\'s items, it fails, each missing item by name', () => {
    expect(harnessProblems(fixture(claim('middle', BASIC)))).toEqual(['events: missing (a middle item)', 'statusLine: missing (a middle item)'])
    expect(harnessProblems(fixture(claim('middle', { ...BASIC, ...MIDDLE_ONLY })))).toEqual([])
  })

  it('claiming Full with Middle\'s items, it fails on each Full item', () => {
    expect(harnessProblems(fixture(claim('full', { ...BASIC, ...MIDDLE_ONLY })))).toEqual(
      HARNESS_ITEMS.filter((i) => i.level === 'full').map((i) => `${i.id}: missing (a full item)`),
    )
  })

  it('any built-in row fails it: built in is for the first-party harnesses only', () => {
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, icon: BUILT_IN })))).toEqual(['icon: a built-in row, for fixture, whose claim is not first-party'])
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, tab: placed(BASIC.tab.local, BASIC.tab.helperHere, BUILT_IN) })))).toEqual(['tab at helperThere: a built-in row, for fixture, whose claim is not first-party'])
  })

  it('a known gap by name is a cell like any other', () => {
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, status: placed(m('session.programStatus'), m('session.programStatus'), { gap: 'statusOnMachine' }) })))).toEqual([])
  })
})

describe('the judge\'s rows', () => {
  it('no claim, or a claim of no shape', () => {
    expect(harnessProblems({ id: 'fixture' })).toEqual(['fixture: no harness claim'])
    expect(harnessProblems(fixture('full'))).toEqual(['fixture: no harness claim'])
    expect(harnessProblems(fixture({ level: 'basic' }))).toEqual(['the claim names no items'])
  })

  it('a level that is not one of the three', () => {
    expect(harnessProblems(fixture(claim('expert', BASIC)))).toEqual(['level "expert" is not a harness level'])
  })

  it('an item missing at each level, by name and level', () => {
    const { tab: _tab, ...noTab } = BASIC
    expect(harnessProblems(fixture(claim('basic', noTab)))).toEqual(['tab: missing (a basic item)'])
    const { statusLine: _sl, ...noStatusLine } = MIDDLE_ONLY
    expect(harnessProblems(fixture(claim('middle', { ...BASIC, ...noStatusLine })))).toEqual(['statusLine: missing (a middle item)'])
  })

  it('an item not on the checklist', () => {
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, sandbox: placed(m('session.programStatus')) })))).toEqual(['sandbox: not on the checklist'])
  })

  it('a place missing, a key that is not a place, places on an item that has none, one cell on an item that has places', () => {
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, status: { local: m('session.programStatus'), helperHere: m('session.programStatus') } })))).toEqual(['status at helperThere: missing'])
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, status: { ...placed(m('session.programStatus')), cloud: m('session.programStatus') } })))).toEqual(['status: "cloud" is not a place'])
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, name: placed(m('displayName')) })))).toEqual(['name: has no places'])
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, status: m('session.programStatus') })))).toEqual(['status: is owed at each place (local, helperHere, helperThere)'])
  })

  it('a cell is exactly one of members, built in or a gap', () => {
    for (const bad of [{}, { members: ['displayName'], gap: 'twoKinds' }, { members: ['displayName'], note: 'x' }]) {
      expect(harnessProblems(fixture(claim('basic', { ...BASIC, name: bad }))), JSON.stringify(bad)).toEqual(['name: a cell is exactly one of members, built in or a gap'])
    }
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, name: { members: [] } })))).toEqual(['name: members name at least one member'])
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, name: m('displayName', 'displayName') })))).toEqual(['name: a member is named twice'])
  })

  it('a member that does not resolve, or resolves to something that does nothing', () => {
    const pkg = fixture(claim('basic', BASIC))
    expect(memberProblem(pkg, 'session.buildSpawnCommand'), 'a class method').toBeNull()
    expect(memberProblem(pkg, 'session.lifecycle.bind'), 'an own field of a group named bind').toBeNull()
    expect(memberProblem(pkg, 'session.heldHookKinds')).toBeNull()
    expect(memberProblem(pkg, 'session.exitKeys')).toBeNull()
    expect(memberProblem(pkg, 'session.remoteLaunch')).toBeNull()
    expect(memberProblem(pkg, 'session.usage')).toBe('member session.usage does not resolve on the package')
    expect(memberProblem(pkg, 'session.buildSpawnCommand.bind'), 'what every function has').toBe('member session.buildSpawnCommand.bind does not resolve on the package')
    expect(memberProblem(pkg, 'toString'), 'what every object has').toBe('member toString does not resolve on the package')
    expect(memberProblem(pkg, 'session.constructor')).toBe('member session.constructor does not resolve on the package')
    expect(memberProblem(pkg, 'session')).toBe('member session is the package or its session as a whole')
    expect(memberProblem(pkg, 'harness')).toBe('member harness names the claim itself')
    expect(memberProblem(pkg, 'session.off')).toBe('member session.off resolves to false, which does nothing')
    expect(memberProblem(pkg, 'session.count')).toBe('member session.count resolves to 3, which does nothing')
    expect(memberProblem(pkg, 'session.emptyList')).toBe('member session.emptyList resolves to an empty list, which does nothing')
    expect(memberProblem(pkg, 'session.emptyRecord'), 'a record with no member').toBe('member session.emptyRecord resolves to an empty record, which does nothing')
    expect(memberProblem(pkg, 'session.methodGroup'), 'a class instance whose members are all on its prototype').toBeNull()
    expect(memberProblem(pkg, 'session.buildSpawnCommand.name'), 'a function\'s own name is not a member').toBe('member session.buildSpawnCommand.name does not resolve on the package')
    expect(memberProblem(pkg, 'session.buildSpawnCommand.length'), 'a function\'s own parameter count is not a member').toBe('member session.buildSpawnCommand.length does not resolve on the package')
    expect(memberProblem(pkg, 'session.lifecycle.bind.name')).toBe('member session.lifecycle.bind.name does not resolve on the package')
    expect(memberProblem(pkg, 'session..id')).toBe('member "session..id" is not a dotted path')
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, launchLine: m('session.buildSpawnCommand', 'session.resolveBinary') })))).toEqual(['launchLine: member session.resolveBinary does not resolve on the package'])
  })

  it('a built-in row: first-party only, naming a source file under src/ and an exported name', () => {
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, icon: BUILT_IN }, true)))).toEqual([])
    for (const builtIn of [{ file: 'src/main/../pty-manager.ts', export: 'spawnPty' }, { file: 'docs/x.md', export: 'x' }, { file: 'src\\main\\pty-manager.ts', export: 'spawnPty' }, { file: 'src/main/pty-manager.ts', export: 'not a name' }, { file: 'src/main/pty-manager.ts' }]) {
      expect(harnessProblems(fixture(claim('basic', { ...BASIC, icon: { builtIn } }, true))), JSON.stringify(builtIn)).toEqual(['icon: a built-in row names a source file under src/ and the name it exports'])
    }
  })

  it('first-party is a fact the claim declares, not a name the judge tests: a registrable id that does not claim it is refused a built-in row', () => {
    // The first id the registry accepts: before, the judge took every registrable id as first-party, so this row passed.
    const registrable = PROVIDER_IDS[0]
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, icon: BUILT_IN }), registrable))).toEqual([`icon: a built-in row, for ${registrable}, whose claim is not first-party`])
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, icon: BUILT_IN }, true), registrable))).toEqual([])
    // And the other way: the id decides nothing; a claim that declares it carries the row.
    expect(harnessProblems(fixture(claim('basic', { ...BASIC, icon: BUILT_IN }, true), 'fixture'))).toEqual([])
    // A claim with no built-in row needs no declaration.
    expect(harnessProblems(fixture(claim('basic', BASIC, true), registrable))).toEqual([])
  })

  it('first-party is true or not there', () => {
    for (const firstParty of [false, 'yes', 1, null, {}]) {
      expect(harnessProblems(fixture(claim('basic', BASIC, firstParty))), JSON.stringify(firstParty)).toEqual(['firstParty is true, or not in the claim'])
    }
  })

  it('a gap with no name', () => {
    for (const gap of ['', 'x', 'Has spaces', 42]) {
      expect(harnessProblems(fixture(claim('basic', { ...BASIC, icon: { gap } }))), String(gap)).toEqual(['icon: a gap with no name'])
    }
  })

  it('the cells of a claim, in the checklist\'s order and then its places\'', () => {
    const cells = claimCells(claim('basic', BASIC))
    expect(cells.map((c) => `${c.item}${c.place ? `@${c.place}` : ''}`)).toEqual([
      'name', 'icon', 'launchLine',
      'tab@local', 'tab@helperHere', 'tab@helperThere',
      'restartClose@local', 'restartClose@helperHere', 'restartClose@helperThere',
      'status@local', 'status@helperHere', 'status@helperThere',
    ])
    expect(claimCells(undefined)).toEqual([])
  })
})
