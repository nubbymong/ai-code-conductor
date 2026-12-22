// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (#847): the rule of what a Codex tab keeps for its next start,
 * asked after EVERY short sequence of what can happen in a running session, over
 * every start, against a small model of Codex (rust-v0.179.0):
 *  - a settings line is written when the conversation's settings change, once
 *    its record exists: a new conversation's from its first turn, a resumed
 *    one's at once;
 *  - a turn's line holds the settings it began with: a change made while it
 *    runs counts from the next turn, and ending it writes no rights;
 *  - /permissions does not leave Plan mode; /plan waits for a turn to end;
 *  - Codex asks before full access, the user answers, and a No writes nothing;
 *  - a report reaches the window now, one step later, or never by itself (the
 *    next report carries it: two writes read at once, or a machine that only
 *    reports at its next event). Reports never overtake one another.
 */
import { describe, it, expect, vi } from 'vitest'
import type { Session, SessionModeControl } from '../../../src/renderer/stores/sessionStore'
import type { CodexPermissionsPreset, RunRights, RunRightsReport } from '../../../src/shared/types'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logError: () => {}, logWarn: () => {}, logDebug: () => {} }))
;(globalThis as any).window.electronAPI = { pty: { submitCommand: vi.fn(), write: vi.fn() } }

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { getRendererProvider } = await import('../../../src/renderer/providers/core')
composeRendererProviders()
const control = getRendererProvider('codex').modeControl as SessionModeControl

type Preset = CodexPermissionsPreset
type Named = Exclude<Preset, 'default'>
const NAMED: readonly Named[] = ['read-only', 'standard', 'plan', 'approve-for-me', 'auto', 'unrestricted']
const STARTS: readonly Preset[] = ['default', ...NAMED]

/** How much each mode may do, said here apart from the product: the sandbox first, then who lets a step out of it. */
const REACH: Record<Named, number> = { 'read-only': 0, plan: 0, standard: 10, auto: 11, 'approve-for-me': 12, unrestricted: 20 }
const ANY = 20

const r = (sandbox: RunRights['sandbox'], asks: RunRights['asks'] = 'on-request', reviewer: RunRights['reviewer'] = 'user', more: Partial<RunRights> = {}): RunRights =>
  ({ sandbox, asks, reviewer, ...more })
const OF: Record<Named, RunRights> = {
  'read-only': r('read-only'), standard: r('workspace'), plan: r('read-only', 'on-request', 'user', { plan: true }),
  'approve-for-me': r('workspace', 'on-request', 'assistant'), auto: r('workspace', 'never'), unrestricted: r('none', 'never'),
}
/** What can be set inside Codex, and the most a next start may then take: a mode with no name in the app bounds the sandbox alone. */
const IN_CODEX: ReadonlyArray<readonly [string, RunRights, number]> = [
  ...NAMED.map((m) => [m, OF[m], REACH[m]] as const),
  ['network', r('workspace', 'on-request', 'user', { wider: true }), 19],
  ['reviewed-read-only', r('read-only', 'on-request', 'assistant'), 9],
]

/** When a report of what a step wrote gets to the window. `first` and `between` are a pick's: before main's answer to it,
 *  or with an older report before the answer and its own after. */
type When = 'now' | 'first' | 'between' | 'late' | 'merged'

type Step =
  | { readonly kind: 'pick'; readonly id: Preset; readonly when: When }
  | { readonly kind: 'refused'; readonly id: Preset; readonly answer: 'first' | 'after' }
  | { readonly kind: 'codex'; readonly name: string; readonly when: When }
  | { readonly kind: 'begin' | 'end' | 'yes'; readonly when: When }
  | { readonly kind: 'no' }

const said = (s: Step): string => [s.kind, 'id' in s ? s.id : '', 'name' in s ? s.name : '', 'answer' in s ? `answer ${s.answer}` : '', 'when' in s && s.when !== 'now' ? s.when : ''].filter(Boolean).join(' ')

const STEPS: readonly Step[] = [
  ...(['read-only', 'standard', 'plan', 'approve-for-me'] as const).flatMap((id) => (['now', 'first', 'between', 'late', 'merged'] as const).map((when): Step => ({ kind: 'pick', id, when }))),
  // Unrestricted writes nothing until the user answers Codex's question (yes, no).
  ...(['now', 'between'] as const).map((when): Step => ({ kind: 'pick', id: 'unrestricted', when })),
  // Default and Auto type no line.
  { kind: 'pick', id: 'default', when: 'now' }, { kind: 'pick', id: 'auto', when: 'now' },
  ...(['read-only', 'standard', 'plan', 'approve-for-me', 'unrestricted'] as const).flatMap((id) => (['first', 'after'] as const).map((answer): Step => ({ kind: 'refused', id, answer }))),
  ...IN_CODEX.flatMap(([name]) => (['now', 'late', 'merged'] as const).map((when): Step => ({ kind: 'codex', name, when }))),
  ...(['begin', 'end', 'yes'] as const).flatMap((kind) => (['now', 'late', 'merged'] as const).map((when): Step => ({ kind, when }))),
  { kind: 'no' },
]

interface World {
  /** The window's record. */
  readonly rec: Session
  /** Codex's own settings, its running turn's, and whether the record exists yet. */
  readonly set: RunRights
  readonly turn: RunRights | null
  readonly written: boolean
  /** Codex's question about full access is on the screen. */
  readonly asking: boolean
  /** /plan of the latest pick waits for the running turn to end. */
  readonly planWaits: boolean
  /** A report held back one step. */
  readonly late: RunRightsReport | null
  /** The most the next start may take: the last thing the user chose. */
  readonly bound: number
  /** The mode of a typed pick nothing came after. */
  readonly last: Preset | null
  /** A turn began after the latest typed pick. */
  readonly turnSince: boolean
  /** A report was held back or merged somewhere. */
  readonly held: boolean
}

/** Codex is on this mode's rights (Plan mode aside). */
const isOn = (set: RunRights, mode: Named): boolean => set.sandbox === OF[mode].sandbox && set.asks === OF[mode].asks && set.reviewer === OF[mode].reviewer && !set.wider

const snapshot = (w: World): RunRightsReport | null => (w.written ? { conv: w.set, ...(w.turn ? { turn: w.turn } : {}) } : null)

/** A report as the window takes it (useStatuslineSubscription). */
function deliver(rec: Session, report: RunRightsReport | null): Session {
  if (!report) return rec
  const next = { ...rec, rights: report }
  const patch = control.observed!(next, rec)
  return patch ? { ...next, ...patch } : next
}

function begin(start: Preset, resumed: boolean): World {
  const set = OF[start === 'default' ? 'standard' : start]
  const rec = {
    id: 's-1', label: 't', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'codex', model: 'codex', createdAt: 1000,
    launchedCliVersion: '0.179.0', launchedCodexPreset: start, codexOptions: { permissionsPreset: start },
    ...(start === 'unrestricted' ? { fullAccessGiven: true } : {}),
  } as unknown as Session
  const w: World = { rec, set, turn: null, written: resumed, asking: false, planWaits: false, late: null, bound: start === 'default' ? ANY : REACH[start], last: null, turnSince: false, held: false }
  return { ...w, rec: deliver(rec, snapshot(w)) }
}

/** Codex takes /plan, and the app hears its line was typed. */
function planTyped(w: World, when: When): World {
  const set = { ...w.set, plan: true as const }
  let next: World = { ...w, set, planWaits: false }
  const own = snapshot(next)
  let rec = next.rec
  if (when === 'first') rec = deliver(rec, own)
  const patch = control.answered(rec, rec.modePick!.n, true, false)
  if (patch) rec = { ...rec, ...patch }
  if (when === 'now' || when === 'between') rec = deliver(rec, own)
  next = { ...next, rec }
  return when === 'late' ? { ...next, late: own } : next
}

/** One step, or null where it can not happen. */
function step(from: World, s: Step): World | null {
  const older = from.late
  let w: World = { ...from, late: null, held: from.held || ('when' in s && (s.when === 'late' || s.when === 'merged')) }
  const hear = (rec: Session) => deliver(rec, older)
  if (s.kind === 'pick' || s.kind === 'refused') {
    if (s.kind === 'pick' && s.when === 'between' && !older) return null
    if (s.kind === 'refused' && s.answer === 'after' && !older) return null
    const a = control.apply(w.rec, s.id)
    if (a.kind === 'refused' || a.kind === 'picker') return null
    if (a.kind === 'nextStart') {
      if (s.kind === 'refused' || (s.when !== 'now')) return null
      // Default and a pick that waits for the next start are their own rule.
      return { ...w, rec: hear({ ...w.rec, ...a.save }), bound: ANY, last: s.id, turnSince: false, planWaits: false }
    }
    let rec: Session = { ...w.rec, ...a.before }
    const answered = (typed: boolean, more: boolean) => {
      const patch = control.answered(rec, a.pick, typed, more)
      if (patch) rec = { ...rec, ...patch }
    }
    if (s.kind === 'refused') {
      if (s.answer === 'first') { answered(false, false); rec = hear(rec) } else { rec = hear(rec); answered(false, false) }
      // A refused pick can only lower what the next start may take, unless Codex is on that very mode already, or the tab
      // was on Default (which may give more than any mode, so any pick over it is the choice).
      const asked = s.id as Named
      const open = w.rec.codexOptions!.permissionsPreset === 'default'
      const bound = isOn(w.set, asked) || open ? REACH[asked] : Math.min(w.bound, REACH[asked])
      return { ...w, rec, bound, last: null, turnSince: false, planWaits: false }
    }
    // Codex's own question is up: the door types nothing over it.
    if (w.asking) return null
    w = { ...w, last: s.id, turnSince: false, planWaits: false }
    if (s.id === 'unrestricted') {
      if (s.when === 'between') { rec = hear(rec); answered(true, false) } else { answered(true, false); rec = hear(rec) }
      // Picked while Codex is on full access already, it is chosen whatever the question is answered: a No changes nothing.
      return { ...w, rec, asking: true, bound: isOn(w.set, 'unrestricted') ? ANY : w.bound }
    }
    const mode = s.id as Named
    const plan = w.set.plan ? { plan: true as const } : {}
    w = { ...w, set: mode === 'plan' ? { ...OF['read-only'], ...plan } : { ...OF[mode], ...plan }, bound: REACH[mode] }
    const own = snapshot(w)
    const more = mode === 'plan'
    if (s.when === 'first') { rec = deliver(hear(rec), own); answered(true, more) }
    else if (s.when === 'between') { rec = hear(rec); answered(true, more); rec = deliver(rec, own) }
    else {
      answered(true, more)
      rec = hear(rec)
      if (s.when === 'now') rec = deliver(rec, own)
    }
    w = { ...w, rec }
    if (s.when === 'late') w = { ...w, late: own }
    if (!more) return w
    if (w.turn) {
      const patch = control.waiting(w.rec, a.pick)
      return { ...w, planWaits: true, rec: patch ? { ...w.rec, ...patch } : w.rec }
    }
    return planTyped(w, s.when === 'late' || s.when === 'merged' ? s.when : 'now')
  }
  w = { ...w, rec: hear(w.rec) }
  /** What the step wrote gets to the window as the step says. */
  const report = (next: World, when: When): World => {
    const own = snapshot(next)
    if (when === 'now') return { ...next, rec: deliver(next.rec, own) }
    return when === 'late' ? { ...next, late: own } : next
  }
  switch (s.kind) {
    case 'codex': {
      if (w.asking) return null
      const [, rights, bound] = IN_CODEX.find(([name]) => name === s.name)!
      return report({ ...w, set: rights, bound, last: null }, s.when)
    }
    case 'begin':
      if (w.turn) return null
      return report({ ...w, turn: w.set, written: true, last: null, turnSince: true }, s.when)
    case 'end': {
      if (!w.turn) return null
      const ended = report({ ...w, turn: null, last: null }, s.when)
      return ended.planWaits ? planTyped(ended, s.when) : ended
    }
    case 'yes': {
      if (!w.asking) return null
      const plan = w.set.plan ? { plan: true as const } : {}
      return report({ ...w, asking: false, set: { ...OF.unrestricted, ...plan }, bound: ANY, last: w.last === 'unrestricted' ? w.last : null }, s.when)
    }
    default:
      if (!w.asking) return null
      return { ...w, asking: false, last: null }
  }
}

/** Every report delivered so far: what was held, a Yes not yet given, and what the record says now. */
function settled(from: World): World {
  let w: World = { ...from, late: null, rec: deliver(from.rec, from.late) }
  if (w.asking) w = { ...w, asking: false, set: { ...OF.unrestricted, ...(w.set.plan ? { plan: true as const } : {}) }, bound: ANY }
  return { ...w, rec: deliver(w.rec, snapshot(w)) }
}

const DEFAULT_WORDS = ['A restart keeps full access', "A restart takes config.toml's sandbox", 'This conversation restarts as Standard', 'Restart session to apply']
const label = (rec: Session, id: Preset): string => control.modes(rec).find((m) => m.id === id)!.label

/** A new conversation's first turn: what was set in Codex before it is written only now. */
const firstTurn = (w: World): World => ({ ...w, written: true, turn: w.set, rec: deliver(w.rec, { conv: w.set, turn: w.set }) })

/** What is wrong in a state whose reports are all in. `known`: the record exists, so it can have said what was chosen. */
function wrongIn(w: World, known: boolean): string[] {
  const rec = w.rec
  const kept = rec.codexOptions!.permissionsPreset!
  const pill = control.current(rec)
  const out: string[] = []
  if (known && kept !== 'default' && rec.modePick?.goes !== 'nextStart' && REACH[kept] > w.bound) out.push(`P1 the next start (${kept}) may do more than the last choice`)
  if (known && !w.held && w.last !== null && kept !== w.last) out.push(`P2 ${w.last} was picked and typed, and ${kept} is kept`)
  if (!w.held && w.turnSince && pill.title.includes('Asked for')) out.push(`P3 a turn began after the pick and the title still says it was asked for: ${pill.title}`)
  if (kept !== 'default' && pill.id !== kept && !pill.title.includes(`A restart goes back to ${label(rec, kept)}`)) out.push(`P4 a restart gives ${kept}, the pill says ${pill.label}: ${pill.title}`)
  if (kept === 'default' && pill.from === 'session' && !DEFAULT_WORDS.some((words) => pill.title.includes(words))) out.push(`P4 a restart on Default says nothing: ${pill.title}`)
  return out
}

/** What is wrong once every report is in: as things stand, and for a new conversation once its first turn has written. */
function wrong(from: World): string[] {
  const w = settled(from)
  return w.written ? wrongIn(w, true) : [...wrongIn(w, false), ...wrongIn(firstTurn(w), true)]
}

const RIGHTS_KEYS = new Map<string, string>()
const short = (v: unknown): string => {
  if (!v) return '-'
  const text = JSON.stringify(v)
  let key = RIGHTS_KEYS.get(text)
  if (key === undefined) { key = String(RIGHTS_KEYS.size); RIGHTS_KEYS.set(text, key) }
  return key
}
/** Two worlds with one key go the same way from here on (a pick's number names it apart, and nothing else). */
const keyOf = (w: World): string => {
  const p = w.rec.modePick
  return [w.rec.codexOptions!.permissionsPreset, p ? `${p.mode} ${p.goes}` : '-', w.rec.fullAccessGiven ? 1 : 0, short(w.rec.rights), short(w.set), short(w.turn),
    w.written ? 1 : 0, w.asking ? 1 : 0, w.planWaits ? 1 : 0, short(w.late), w.bound, w.last ?? '-', w.turnSince ? 1 : 0, w.held ? 1 : 0].join('|')
}

/** How many steps a sequence has at most. Four takes too long for every run; `CODEX_MODE_WALK_STEPS` takes it. */
const STEPS_MOST = Number(process.env.CODEX_MODE_WALK_STEPS) || 3

function walk(): { sequences: number; wrong: string[] } {
  const found = new Map<string, string>()
  const checked = new Set<string>()
  const counted = new Map<string, number>()
  let sequences = 0
  for (const start of STARTS) {
    for (const resumed of [false, true]) {
      const path: string[] = [`${resumed ? 'resumed' : 'new'} on ${start}`]
      /** The sequences from `w`, itself and every longer one. */
      const from = (w: World, left: number): number => {
        const key = `${start}|${resumed ? 1 : 0}|${keyOf(w)}`
        if (!checked.has(key)) {
          checked.add(key)
          for (const problem of wrong(w)) {
            const kind = `${problem.slice(0, 2)} ${path[path.length - 1]!.split(' ')[0]}`
            if (!found.has(kind) || found.get(kind)!.split(' > ').length > path.length) found.set(kind, `${path.join(' > ')}: ${problem}`)
          }
        }
        if (left === 0) return 1
        const done = counted.get(`${left} ${key}`)
        if (done !== undefined) return done
        let n = 1
        for (const s of STEPS) {
          const next = step(w, s)
          if (!next) continue
          path.push(said(s))
          n += from(next, left - 1)
          path.pop()
        }
        counted.set(`${left} ${key}`, n)
        return n
      }
      sequences += from(begin(start, resumed), STEPS_MOST)
    }
  }
  return { sequences, wrong: [...found.values()] }
}

describe("Codex's mode control: every short sequence, over every start (#847)", () => {
  it('keeps the next start within the last choice, keeps a typed pick, and says what a restart gives', () => {
    const began = Date.now()
    const out = walk()
    // eslint-disable-next-line no-console
    console.log(`codex mode walk: ${out.sequences} sequences of up to ${STEPS_MOST} steps in ${Date.now() - began} ms`)
    expect(out.wrong).toEqual([])
    expect(out.sequences).toBeGreaterThan(100_000)
  }, 120_000)
})

describe("Codex's mode control: the cases a review found (#847)", () => {
  const PICK = (id: Preset, when: When = 'now'): Step => ({ kind: 'pick', id, when })
  const CODEX = (name: string, when: When = 'now'): Step => ({ kind: 'codex', name, when })
  const BEGIN: Step = { kind: 'begin', when: 'now' }
  const run = (start: Preset, resumed: boolean, steps: readonly Step[]) => {
    let w = begin(start, resumed)
    for (const s of steps) {
      const next = step(w, s)
      expect(next, `${said(s)} can happen here`).not.toBeNull()
      w = next!
    }
    const rec = settled(w).rec
    return { kept: rec.codexOptions!.permissionsPreset, title: control.current(rec).title }
  }

  const cases: ReadonlyArray<readonly [string, Preset, boolean, readonly Step[], Preset]> = [
    ['1a. Unrestricted, then a workspace with the network: the next start is Standard', 'unrestricted', true, [CODEX('network')], 'standard'],
    ['1b. the same before any line was read', 'unrestricted', false, [CODEX('network'), BEGIN], 'standard'],
    ['1c. Unrestricted, then read-only with the reviewer: the next start is Read-only', 'unrestricted', true, [CODEX('reviewed-read-only')], 'read-only'],
    ['1d. the same before any line was read', 'unrestricted', false, [CODEX('reviewed-read-only'), BEGIN], 'read-only'],
    ['2a. on Read-only, Standard picked, then Read-only set in Codex', 'read-only', false, [PICK('standard'), CODEX('read-only'), BEGIN], 'read-only'],
    ['2b. on Default, Standard picked, then Read-only set in Codex', 'default', false, [PICK('standard'), CODEX('read-only'), BEGIN], 'read-only'],
    ['2c. on Standard, Approve for me picked, then Standard set in Codex', 'standard', false, [PICK('approve-for-me'), CODEX('standard'), BEGIN], 'standard'],
    ['2d. on Read-only, Approve for me picked, then Standard set in Codex', 'read-only', false, [PICK('approve-for-me'), CODEX('standard'), BEGIN], 'standard'],
    ['2e. Unrestricted picked, No in Codex, then Read-only set in Codex', 'standard', false, [PICK('unrestricted'), { kind: 'no' }, CODEX('read-only'), BEGIN], 'read-only'],
    ['2f. the same on a resumed conversation, the turn and the change in one report', 'standard', true, [PICK('unrestricted'), { kind: 'no' }, CODEX('read-only', 'merged'), BEGIN], 'read-only'],
    ['2g. Approve for me typed, Standard picked and refused, the older record line late', 'standard', true, [PICK('approve-for-me', 'late'), { kind: 'refused', id: 'standard', answer: 'after' }], 'standard'],
  ]
  it.each(cases)('%s', (_name, start, resumed, steps, keeps) => {
    expect(run(start, resumed, steps).kept).toBe(keeps)
  })

  // Sequences the walk found against the first form of the rule.
  const found: ReadonlyArray<readonly [string, Preset, boolean, readonly Step[], Preset]> = [
    ['W1. an older record line after a refused pick does not widen over it', 'default', true,
      [PICK('approve-for-me', 'late'), { kind: 'refused', id: 'standard', answer: 'first' }, BEGIN], 'standard'],
    ['W2. two changes read as one say the setting the window had: less is still kept', 'default', false,
      [BEGIN, PICK('approve-for-me', 'merged'), CODEX('standard')], 'standard'],
    ['W3. the window\'s copy still says Unrestricted: a declined pick of it keeps nothing', 'unrestricted', true,
      [PICK('standard', 'merged'), { kind: 'refused', id: 'read-only', answer: 'first' }, PICK('unrestricted'), { kind: 'no' }], 'read-only'],
    ['W4. a running turn\'s rights do not say the conversation has the mode', 'read-only', false,
      [BEGIN, CODEX('plan'), PICK('standard'), PICK('read-only')], 'read-only'],
    ['W5. Unrestricted picked while the conversation has it already is kept', 'standard', true, [CODEX('unrestricted'), PICK('unrestricted')], 'unrestricted'],
  ]
  it.each(found)('%s', (_name, start, resumed, steps, keeps) => {
    expect(run(start, resumed, steps).kept).toBe(keeps)
  })

  it('W6. the title says what a restart gives, also before anything is written and while a turn keeps other rights', () => {
    const before = run('default', false, [PICK('read-only')])
    expect(before.title).toContain('A restart goes back to Read-only')
    const w = step(step(begin('standard', false), PICK('unrestricted'))!, { kind: 'begin', when: 'merged' })!
    const rec = settled(w).rec
    expect(control.current(rec).label).toBe('Standard')
    expect(control.current(rec).title).toContain('A restart goes back to Unrestricted')
  })

  it('1e. Auto, then a workspace with the network: Auto stays, and the title says a restart gives it', () => {
    const out = run('auto', true, [CODEX('network')])
    expect(out.kept).toBe('auto')
    expect(out.title).toContain('A restart goes back to Auto')
  })

  // The model holds one report back at most and this takes two, so it is played by hand: on a new conversation a turn
  // begins, Unrestricted is set in Codex, two picks are refused, and the turn's report arrives while the second is
  // still being typed.
  it("W7. a report that arrives while a pick's line is still being typed is not the pick's own", () => {
    let rec = begin('approve-for-me', false).rec
    const pick = (id: Preset): number => {
      const a = control.apply(rec, id)
      if (a.kind !== 'line') throw new Error(`${id} types a line`)
      rec = { ...rec, ...a.before }
      return a.pick
    }
    const refuse = (n: number): void => { rec = { ...rec, ...control.answered(rec, n, false) } }
    refuse(pick('read-only'))
    const second = pick('approve-for-me')
    rec = deliver(rec, { conv: OF['approve-for-me'], turn: OF['approve-for-me'] })
    refuse(second)
    rec = deliver(rec, { conv: OF.unrestricted, turn: OF['approve-for-me'] })
    expect(rec.codexOptions!.permissionsPreset).toBe('read-only')
  })
})
