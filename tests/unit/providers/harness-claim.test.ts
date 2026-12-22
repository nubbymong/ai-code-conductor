/**
 * The harness contract: the judge's own rows (src/main/providers/core/harness.ts harnessProblems), each problem it
 * names shown reachable, and a THIRD HARNESS, made up in this test only. Claiming Basic it passes with Basic's items
 * alone, claiming Middle without Middle's items it fails by name, claiming Middle with members alone (its own and its
 * window's) it passes, and any built-in row fails it. That is the proof a third harness has a checklist to build
 * against. The checklist is 21 items in three levels; a member may name the window's part of the harness
 * (`descriptor.<path>`), resolved on the window descriptor the caller hands the judge for the same id. The two shipped
 * packages are held to their claims by the conformance block (tests/wp1/provider-conformance.test.ts).
 *
 * Names no provider by its word (the WP1 gate): a first-party id is read from PROVIDER_IDS.
 */
import { describe, it, expect } from 'vitest'
import { HARNESS_ITEMS, HARNESS_LEVELS, HARNESS_PLACES, HARNESS_PRICE_BASES, HARNESS_SEAM_GAP, HARNESS_STATUSES } from '../../../src/shared/providers/harness'
import type { HarnessCell, HarnessClaim } from '../../../src/shared/providers/harness'
import { harnessProblems, memberProblem, claimCells } from '../../../src/main/providers/core/harness'
import { PROVIDER_IDS, PROVIDER_USAGE_KINDS } from '../../../src/shared/providers'

/** A group of operations as a class, its methods on the prototype and no field of its own. */
class MethodGroup {
  start(): void {}
}

/** A session provider of the third harness, as a class (its methods on the prototype, as a package's are). */
class ThirdSession {
  readonly id = 'third'
  readonly displayName = 'Third'
  readonly exitKeys = [{ data: '\x03', atMs: 0 }]
  readonly heldHookKinds = ['Stop']
  readonly remoteLaunch = { launch: () => ({}), hostReads: () => [], statusLine: () => null, accounts: () => ({}) }
  readonly lifecycle = { bind: () => {}, unbind: () => {}, describe: () => ({}), takeOver: () => undefined, serveUnseen: () => {} }
  /** The program's own event stream: it reports a status as it happens, and is read again on every reconnect. */
  readonly statusStream = { subscribe: () => ({ stop: () => {} }) }
  readonly clipboardPaste = { keyByPlatform: { win32: 'alt+v' }, formats: ['png'] }
  readonly emptyList: readonly string[] = []
  readonly emptyRecord = {}
  readonly methodGroup = new MethodGroup()
  readonly off = false
  readonly count = 3
  buildSpawnCommand(): { cmd: string; args: string[]; env: Record<string, string> } { return { cmd: 'third-cli', args: [], env: {} } }
  detectUiRunning(): boolean { return true }
  programStatus(): string { return 'working' }
  hookEvents(): void {}
  deliverStatus(): void {}
  configureMcpServer(): Promise<void> { return Promise.resolve() }
}

/** The third harness's window part, as the window registry holds it. */
const WINDOW = {
  id: 'third',
  displayName: 'Third',
  shortName: 'Third',
  accentToken: '--provider-accent-third',
  icon: { viewBox: '0 0 24 24', strokeWidth: 2, paths: ['M12 2v20M2 12h20'] },
  options: [{ id: 'agent', kind: 'text' }],
  authMethods: [{ method: 'apiKey', label: 'Use a key', capability: 'auth.apiKey' }],
  modelControl: { models: () => [], apply: () => ({ kind: 'refused', why: 'none' }) },
  modeControl: { modes: () => [] },
  empty: {},
  off: false,
}

const m = (...members: string[]): HarnessCell => ({ members })
const placed = (local: HarnessCell, helperHere: HarnessCell = local, helperThere: HarnessCell = local) => ({ local, helperHere, helperThere })
/** Basic's items, each by the third harness's own members, and by its window's. */
const BASIC = {
  name: m('displayName', 'session.displayName'),
  icon: m('descriptor.icon'),
  launchLine: m('session.buildSpawnCommand'),
  options: m('descriptor.options'),
  tab: placed(m('session.lifecycle.bind', 'session.lifecycle.unbind', 'session.lifecycle.describe'), m('session.heldHookKinds', 'session.lifecycle.takeOver'), m('session.remoteLaunch.launch', 'session.remoteLaunch.hostReads')),
  restartClose: placed(m('session.exitKeys', 'session.detectUiRunning')),
  // Its status from the program's own event stream: no hook.
  status: placed(m('session.statusStream')),
} as const
const MIDDLE_ONLY = {
  events: placed(m('session.statusStream')),
  statusLine: placed(m('session.deliverStatus'), m('session.deliverStatus'), m('session.remoteLaunch.statusLine')),
  modelEffort: placed(m('descriptor.modelControl')),
  imagePaste: placed(m('session.clipboardPaste')),
  agentTools: placed(m('session.configureMcpServer'), m('session.configureMcpServer'), m('session.remoteLaunch.launch')),
} as const
const third = (harness: unknown, id = 'third') => ({ id, displayName: 'Third', mark: 'third-mark', session: new ThirdSession(), harness })
const claim = (level: string, items: Record<string, unknown>, firstParty?: unknown): HarnessClaim => ({ level, items, ...(firstParty === undefined ? {} : { firstParty }) } as unknown as HarnessClaim)
const BUILT_IN = { builtIn: { file: 'src/main/pty-manager.ts', export: 'spawnPty' } }

describe('the checklist', () => {
  it('three levels in order, three places, twenty-one items; only a name, an icon, a launch line, the options and tokenomics have no place', () => {
    expect([...HARNESS_LEVELS]).toEqual(['basic', 'middle', 'full'])
    expect([...HARNESS_PLACES]).toEqual(['local', 'helperHere', 'helperThere'])
    expect(HARNESS_ITEMS.map((i) => `${i.level}:${i.id}`)).toEqual([
      'basic:name', 'basic:icon', 'basic:launchLine', 'basic:options', 'basic:tab', 'basic:restartClose', 'basic:status',
      'middle:events', 'middle:statusLine', 'middle:modelEffort', 'middle:imagePaste', 'middle:agentTools',
      'full:accountIsolation', 'full:settings', 'full:mode', 'full:signIn', 'full:weeklyUsage', 'full:tokenomics', 'full:switchCarry', 'full:resume', 'full:sentinel',
    ])
    expect(HARNESS_ITEMS.length).toBe(21)
    expect(HARNESS_ITEMS.filter((i) => !i.places).map((i) => i.id)).toEqual(['name', 'icon', 'launchLine', 'options', 'tokenomics'])
  })

  it('the one gap name for an item the app\'s own code still does, and the two kinds of usage reading a harness may give', () => {
    expect(HARNESS_SEAM_GAP).toBe('doneInAppCode')
    // No allowance at all is not a third kind: a key paid per use is the per-token status the accounts view already has,
    // and a harness with none (a local model) gives a reading with no window, which the view already words as no limits.
    expect([...PROVIDER_USAGE_KINDS]).toEqual(['windows', 'budget'])
  })

  it('the three states a status stream may report are the three the app shows: working and needs-you as the app spells them, and done as the definition\'s attention list spells the finished state (the app\'s ask state says idle)', () => {
    expect([...HARNESS_STATUSES]).toEqual(['working', 'needs-you', 'done'])
  })

  it('a model\'s price has one of three bases: per token, a plan\'s allowance, or none (a local model): the last two are declared, never a made-up zero', () => {
    expect([...HARNESS_PRICE_BASES]).toEqual(['perToken', 'allowance', 'none'])
  })
})

describe('the third harness: a third harness has a checklist to build against', () => {
  it('claiming Basic, it passes with Basic\'s items alone', () => {
    expect(harnessProblems(third(claim('basic', BASIC)), WINDOW)).toEqual([])
  })

  it('claiming Middle without Middle\'s items, it fails, each missing item by name', () => {
    expect(harnessProblems(third(claim('middle', BASIC)), WINDOW)).toEqual([
      'events: missing (a middle item)', 'statusLine: missing (a middle item)', 'modelEffort: missing (a middle item)', 'imagePaste: missing (a middle item)', 'agentTools: missing (a middle item)',
    ])
  })

  it('claiming Middle with members alone, its own and its window\'s, it passes: no built-in row, no exemption', () => {
    expect(harnessProblems(third(claim('middle', { ...BASIC, ...MIDDLE_ONLY })), WINDOW)).toEqual([])
  })

  it('the same Middle claim with a built-in row fails, at the place and item the row is in (unchanged)', () => {
    expect(harnessProblems(third(claim('middle', { ...BASIC, ...MIDDLE_ONLY, modelEffort: placed(m('descriptor.modelControl'), m('descriptor.modelControl'), BUILT_IN) })), WINDOW))
      .toEqual(['modelEffort at helperThere: a built-in row, for third, whose claim is not first-party'])
  })

  it('claiming Full with Middle\'s items, it fails on each Full item', () => {
    expect(harnessProblems(third(claim('full', { ...BASIC, ...MIDDLE_ONLY })), WINDOW)).toEqual(
      HARNESS_ITEMS.filter((i) => i.level === 'full').map((i) => `${i.id}: missing (a full item)`),
    )
  })

  it('any built-in row fails it: built in is for the first-party harnesses only', () => {
    expect(harnessProblems(third(claim('basic', { ...BASIC, icon: BUILT_IN })), WINDOW)).toEqual(['icon: a built-in row, for third, whose claim is not first-party'])
    expect(harnessProblems(third(claim('basic', { ...BASIC, tab: placed(BASIC.tab.local, BASIC.tab.helperHere, BUILT_IN) })), WINDOW)).toEqual(['tab at helperThere: a built-in row, for third, whose claim is not first-party'])
  })

  it('a known gap by name is a cell like any other', () => {
    expect(harnessProblems(third(claim('basic', { ...BASIC, status: placed(m('session.programStatus'), m('session.programStatus'), { gap: 'statusOnMachine' }) })), WINDOW)).toEqual([])
  })

  it('a doneInAppCode gap is judged like any gap: a name, and nothing more, at any item and place', () => {
    expect(harnessProblems(third(claim('basic', { ...BASIC, options: { gap: HARNESS_SEAM_GAP } })), WINDOW)).toEqual([])
    expect(harnessProblems(third(claim('middle', { ...BASIC, ...MIDDLE_ONLY, agentTools: placed(m('session.configureMcpServer'), { gap: HARNESS_SEAM_GAP }, m('session.remoteLaunch.launch')) })), WINDOW)).toEqual([])
    // Not a cell kind of its own: it has to be the gap's own form (one name, no members beside it).
    expect(harnessProblems(third(claim('basic', { ...BASIC, options: { gap: HARNESS_SEAM_GAP, members: ['descriptor.options'] } })), WINDOW)).toEqual(['options: a cell is exactly one of members, built in or a gap'])
  })
})

describe('a member of the window\'s part: descriptor.<path>', () => {
  it('resolves on the window descriptor handed in, under the same rules as a package member', () => {
    const pkg = third(claim('basic', BASIC))
    expect(memberProblem(pkg, 'descriptor.icon', WINDOW), 'a record with members').toBeNull()
    expect(memberProblem(pkg, 'descriptor.displayName', WINDOW), 'a non-empty string').toBeNull()
    expect(memberProblem(pkg, 'descriptor.options', WINDOW), 'a non-empty list').toBeNull()
    expect(memberProblem(pkg, 'descriptor.modelControl.models', WINDOW), 'a function, two names deep').toBeNull()
    expect(memberProblem(pkg, 'descriptor.authMethods', WINDOW)).toBeNull()
    expect(memberProblem(pkg, 'descriptor.nope', WINDOW)).toBe('member descriptor.nope does not resolve on the window descriptor')
    expect(memberProblem(pkg, 'descriptor.modelControl.nope', WINDOW)).toBe('member descriptor.modelControl.nope does not resolve on the window descriptor')
    expect(memberProblem(pkg, 'descriptor.toString', WINDOW), 'what every object has').toBe('member descriptor.toString does not resolve on the window descriptor')
    expect(memberProblem(pkg, 'descriptor.modelControl.models.name', WINDOW), 'a function\'s own name').toBe('member descriptor.modelControl.models.name does not resolve on the window descriptor')
    expect(memberProblem(pkg, 'descriptor.empty', WINDOW)).toBe('member descriptor.empty resolves to an empty record, which does nothing')
    expect(memberProblem(pkg, 'descriptor.off', WINDOW)).toBe('member descriptor.off resolves to false, which does nothing')
    expect(memberProblem(pkg, 'descriptor', WINDOW)).toBe('member descriptor is the window descriptor as a whole')
  })

  it('is a problem when no descriptor was handed, never a pass', () => {
    const pkg = third(claim('basic', BASIC))
    expect(memberProblem(pkg, 'descriptor.icon')).toBe('member descriptor.icon names the window descriptor, and none was handed')
    expect(memberProblem(pkg, 'descriptor.icon', null)).toBe('member descriptor.icon names the window descriptor, and none was handed')
    expect(memberProblem(pkg, 'descriptor.icon', undefined)).toBe('member descriptor.icon names the window descriptor, and none was handed')
    expect(harnessProblems(third(claim('basic', BASIC)))).toEqual([
      'icon: member descriptor.icon names the window descriptor, and none was handed',
      'options: member descriptor.options names the window descriptor, and none was handed',
    ])
  })

  it('is read on the window descriptor only: a package member of that name does not stand in for it, and a package path needs no descriptor', () => {
    expect(harnessProblems(third(claim('basic', { ...BASIC, icon: m('session.buildSpawnCommand'), options: { gap: HARNESS_SEAM_GAP } })))).toEqual([])
    const pkg = { ...third(claim('basic', BASIC)), descriptor: { icon: 'a package field named like the window' } }
    expect(memberProblem(pkg, 'descriptor.icon')).toBe('member descriptor.icon names the window descriptor, and none was handed')
  })

  it('the descriptor handed is the package\'s own: one for another id is a problem, once, before any cell', () => {
    expect(harnessProblems(third(claim('basic', BASIC)), { ...WINDOW, id: PROVIDER_IDS[0] })).toEqual([`the window descriptor handed is for "${PROVIDER_IDS[0]}", not "third"`])
    expect(harnessProblems(third(claim('basic', BASIC)), { ...WINDOW, id: 'third' })).toEqual([])
  })

  it('a descriptor that names no id is a problem too, once, before any cell: it is never taken as the package\'s own', () => {
    const { id: _id, ...noId } = WINDOW
    const NO_ID = 'the window descriptor handed names no id'
    expect(harnessProblems(third(claim('basic', BASIC)), noId)).toEqual([NO_ID])
    for (const id of [undefined, null, 3, '', {}]) {
      expect(harnessProblems(third(claim('basic', BASIC)), { ...WINDOW, id }), JSON.stringify(id)).toEqual([NO_ID])
    }
    // Not a record at all: a string or a list is not a window descriptor.
    expect(harnessProblems(third(claim('basic', { ...BASIC, icon: m('session.buildSpawnCommand'), options: { gap: HARNESS_SEAM_GAP } })), 'third')).toEqual([NO_ID])
    expect(harnessProblems(third(claim('basic', { ...BASIC, icon: m('session.buildSpawnCommand'), options: { gap: HARNESS_SEAM_GAP } })), [WINDOW])).toEqual([NO_ID])
    // None handed (undefined or null) is not this problem: the members that name the window say it for themselves.
    expect(harnessProblems(third(claim('basic', { ...BASIC, icon: m('session.buildSpawnCommand'), options: { gap: HARNESS_SEAM_GAP } })), null)).toEqual([])
  })
})

describe('the judge\'s rows', () => {
  it('no claim, or a claim of no shape', () => {
    expect(harnessProblems({ id: 'third' })).toEqual(['third: no harness claim'])
    expect(harnessProblems(third('full'))).toEqual(['third: no harness claim'])
    expect(harnessProblems(third({ level: 'basic' }))).toEqual(['the claim names no items'])
  })

  it('a level that is not one of the three', () => {
    expect(harnessProblems(third(claim('expert', BASIC)), WINDOW)).toEqual(['level "expert" is not a harness level'])
  })

  it('an item missing at each level, by name and level', () => {
    const { tab: _tab, ...noTab } = BASIC
    expect(harnessProblems(third(claim('basic', noTab)), WINDOW)).toEqual(['tab: missing (a basic item)'])
    const { options: _options, ...noOptions } = BASIC
    expect(harnessProblems(third(claim('basic', noOptions)), WINDOW)).toEqual(['options: missing (a basic item)'])
    const { statusLine: _sl, ...noStatusLine } = MIDDLE_ONLY
    expect(harnessProblems(third(claim('middle', { ...BASIC, ...noStatusLine })), WINDOW)).toEqual(['statusLine: missing (a middle item)'])
  })

  it('an item not on the checklist', () => {
    expect(harnessProblems(third(claim('basic', { ...BASIC, sandbox: placed(m('session.programStatus')) })), WINDOW)).toEqual(['sandbox: not on the checklist'])
  })

  it('a place missing, a key that is not a place, places on an item that has none, one cell on an item that has places', () => {
    expect(harnessProblems(third(claim('basic', { ...BASIC, status: { local: m('session.programStatus'), helperHere: m('session.programStatus') } })), WINDOW)).toEqual(['status at helperThere: missing'])
    expect(harnessProblems(third(claim('basic', { ...BASIC, status: { ...placed(m('session.programStatus')), cloud: m('session.programStatus') } })), WINDOW)).toEqual(['status: "cloud" is not a place'])
    expect(harnessProblems(third(claim('basic', { ...BASIC, name: placed(m('displayName')) })), WINDOW)).toEqual(['name: has no places'])
    expect(harnessProblems(third(claim('basic', { ...BASIC, options: placed(m('descriptor.options')) })), WINDOW)).toEqual(['options: has no places'])
    expect(harnessProblems(third(claim('basic', { ...BASIC, status: m('session.programStatus') })), WINDOW)).toEqual(['status: is owed at each place (local, helperHere, helperThere)'])
  })

  it('a cell is exactly one of members, built in or a gap', () => {
    for (const bad of [{}, { members: ['displayName'], gap: 'twoKinds' }, { members: ['displayName'], note: 'x' }]) {
      expect(harnessProblems(third(claim('basic', { ...BASIC, name: bad })), WINDOW), JSON.stringify(bad)).toEqual(['name: a cell is exactly one of members, built in or a gap'])
    }
    expect(harnessProblems(third(claim('basic', { ...BASIC, name: { members: [] } })), WINDOW)).toEqual(['name: members name at least one member'])
    expect(harnessProblems(third(claim('basic', { ...BASIC, name: m('displayName', 'displayName') })), WINDOW)).toEqual(['name: a member is named twice'])
  })

  it('a member that does not resolve, or resolves to something that does nothing', () => {
    const pkg = third(claim('basic', BASIC))
    expect(memberProblem(pkg, 'session.buildSpawnCommand'), 'a class method').toBeNull()
    expect(memberProblem(pkg, 'session.lifecycle.bind'), 'an own field of a group named bind').toBeNull()
    expect(memberProblem(pkg, 'session.heldHookKinds')).toBeNull()
    expect(memberProblem(pkg, 'session.exitKeys')).toBeNull()
    expect(memberProblem(pkg, 'session.remoteLaunch')).toBeNull()
    expect(memberProblem(pkg, 'session.statusStream')).toBeNull()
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
    expect(harnessProblems(third(claim('basic', { ...BASIC, launchLine: m('session.buildSpawnCommand', 'session.resolveBinary') })), WINDOW)).toEqual(['launchLine: member session.resolveBinary does not resolve on the package'])
  })

  it('a built-in row: first-party only, naming a source file under src/ and an exported name', () => {
    expect(harnessProblems(third(claim('basic', { ...BASIC, icon: BUILT_IN }, true)), WINDOW)).toEqual([])
    for (const builtIn of [{ file: 'src/main/../pty-manager.ts', export: 'spawnPty' }, { file: 'docs/x.md', export: 'x' }, { file: 'src\\main\\pty-manager.ts', export: 'spawnPty' }, { file: 'src/main/pty-manager.ts', export: 'not a name' }, { file: 'src/main/pty-manager.ts' }]) {
      expect(harnessProblems(third(claim('basic', { ...BASIC, icon: { builtIn } }, true)), WINDOW), JSON.stringify(builtIn)).toEqual(['icon: a built-in row names a source file under src/ and the name it exports'])
    }
  })

  it('first-party is a fact the claim declares, not a name the judge tests: a registrable id that does not claim it is refused a built-in row', () => {
    // The first id the registry accepts: before, the judge took every registrable id as first-party, so this row passed.
    const registrable = PROVIDER_IDS[0]
    expect(harnessProblems(third(claim('basic', { ...BASIC, icon: BUILT_IN }), registrable), { ...WINDOW, id: registrable })).toEqual([`icon: a built-in row, for ${registrable}, whose claim is not first-party`])
    expect(harnessProblems(third(claim('basic', { ...BASIC, icon: BUILT_IN }, true), registrable), { ...WINDOW, id: registrable })).toEqual([])
    // And the other way: the id decides nothing; a claim that declares it carries the row.
    expect(harnessProblems(third(claim('basic', { ...BASIC, icon: BUILT_IN }, true), 'third'), WINDOW)).toEqual([])
    // A claim with no built-in row needs no declaration.
    expect(harnessProblems(third(claim('basic', BASIC, true), registrable), { ...WINDOW, id: registrable })).toEqual([])
  })

  it('first-party is true or not there', () => {
    for (const firstParty of [false, 'yes', 1, null, {}]) {
      expect(harnessProblems(third(claim('basic', BASIC, firstParty)), WINDOW), JSON.stringify(firstParty)).toEqual(['firstParty is true, or not in the claim'])
    }
  })

  it('a gap with no name', () => {
    for (const gap of ['', 'x', 'Has spaces', 42]) {
      expect(harnessProblems(third(claim('basic', { ...BASIC, icon: { gap } })), WINDOW), String(gap)).toEqual(['icon: a gap with no name'])
    }
  })

  it('the cells of a claim, in the checklist\'s order and then its places\'', () => {
    const cells = claimCells(claim('basic', BASIC))
    expect(cells.map((c) => `${c.item}${c.place ? `@${c.place}` : ''}`)).toEqual([
      'name', 'icon', 'launchLine', 'options',
      'tab@local', 'tab@helperHere', 'tab@helperThere',
      'restartClose@local', 'restartClose@helperHere', 'restartClose@helperThere',
      'status@local', 'status@helperHere', 'status@helperThere',
    ])
    expect(claimCells(undefined)).toEqual([])
  })
})
