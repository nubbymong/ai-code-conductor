/**
 * [host] The Feature Guide and the app, held to each other on every push (2.1.3-beta.45, GUIDE45). Four rules, each
 * with its red case below:
 *
 *   1. every feature of the feature map has a guide entry, unless it is something nobody opens (each with its reason)
 *      or on the short list of features with no entry yet, which is exact and only gets shorter;
 *   2. every page of the app has a guide entry whose button opens it;
 *   3. a walk names no part that the map or the file it names no longer has;
 *   4. a step keeps the rules of a step.
 *
 * A button that names a page or tab that is gone does not compile (src/renderer/guide/names-held.ts), which is the
 * fifth. WHAT THIS DOES NOT SEE: a part of the app that is on no map (NOT_YET in src/shared/feature-map counts them);
 * rules 1 and 3 are silent about it.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { FEATURE_MAP, NOT_YET } from '../../../src/shared/feature-map'
import { GUIDE_NAMES, GUIDE_WALKS, type GuideName, type Walk } from '../../../src/shared/guide'
import { MAP, faults, mapIdOf, parts, stepFaults } from '../../helpers/guide-walk-rules'
import { flat, unionMembers } from './feature-map-world'

/** Features nobody opens, each with why. */
const NOBODY_OPENS: Readonly<Record<string, string>> = {
  'waiting.part': 'the line a part shows while it waits for what does not answer',
  'app.minute': 'the line the app writes to its own log each minute, and the button that opens the log folder',
}

/** Features no guide entry explains yet, each with why. A feature names an entry only where the entry shows it or
 *  says it. Exact: one that gets an entry leaves this list, and a new feature is not added to it. */
const WITHOUT_ENTRY: Readonly<Record<string, string>> = {
  'tab-strip.more-tabs': 'no entry shows the count of the tabs out of sight',
  'sidebar.toggle': 'no entry says what the button that shows or hides the left panel does',
  'status-strip.mode': 'no step of The status line shows the mode',
  'terminal.earlier-lines': 'no step of Transcripts shows the row above a terminal\'s earlier lines',
  'accounts.launch-notice': 'no step of Accounts shows the notice after a launch',
  'accounts.setup-token': 'no step of Accounts shows the setup token',
  'app.key-store': 'no step of What is kept shows the question before a secret is saved',
  'app.close': 'the entry about sessions after an update does not show the window that closes the app',
  'app.crash': 'no entry shows the page after a crash',
  'guide.page': 'it is the guide itself: every entry is read on it',
}

/** The sessions view is the app itself, and Help is the guide. */
const NOT_A_PAGE = new Set(['sessions', 'help'])

interface Feature { id: string; name: string; file: string; entries: string[] }
interface GuideWorld {
  features: Feature[]
  pages: string[]
  walks: Record<string, Walk>
  nobodyOpens: Record<string, string>
  withoutEntry: Record<string, string>
}

const load = (): GuideWorld => ({
  features: FEATURE_MAP.flatMap((layer) => layer.features.map((feature) => ({
    id: feature.id,
    name: feature.name,
    file: feature.files[0],
    entries: [...(feature.guide ?? []), ...flat(layer, feature).flatMap((e) => e.el.explainedBy?.guide ?? [])],
  }))),
  pages: unionMembers('src/renderer/types/views.ts', 'ViewType').filter((p) => !NOT_A_PAGE.has(p)),
  walks: { ...GUIDE_WALKS },
  nobodyOpens: { ...NOBODY_OPENS },
  withoutEntry: { ...WITHOUT_ENTRY },
})

const unmapped = (): string => `This rule sees only what is on the map: ${Object.values(NOT_YET.elements).reduce((a, b) => a + b, 0)} elements in ${Object.keys(NOT_YET.elements).length} files are not mapped, and it is silent about them.`

/** 1: a feature with no guide entry. */
function featuresWithoutEntry(w: GuideWorld): string[] {
  const out: string[] = []
  for (const f of w.features) {
    const listed = f.id in w.nobodyOpens || f.id in w.withoutEntry
    if (!f.entries.length && !listed) out.push(`Feature "${f.name}" (${f.id}, ${f.file}) has no guide entry. Name one in its guide list in src/shared/feature-map. ${unmapped()}`)
    if (f.entries.length && f.id in w.withoutEntry) out.push(`Feature "${f.name}" (${f.id}) has a guide entry: take it off WITHOUT_ENTRY in tests/unit/architecture/guide-walks.test.ts.`)
  }
  const known = new Set(w.features.map((f) => f.id))
  for (const id of [...Object.keys(w.nobodyOpens), ...Object.keys(w.withoutEntry)]) if (!known.has(id)) out.push(`${id} is listed and is no feature of the map: take it off the list in tests/unit/architecture/guide-walks.test.ts.`)
  for (const [id, why] of Object.entries(w.nobodyOpens)) if (!why.trim()) out.push(`${id} is listed as something nobody opens, with no reason.`)
  for (const [id, why] of Object.entries(w.withoutEntry)) if (!why.trim()) out.push(`${id} is listed as a feature with no entry yet, with no reason.`)
  return out
}

/** 2: a page of the app that no entry's button opens. */
function pagesWithoutEntry(w: GuideWorld): string[] {
  const opened = new Set(Object.values(w.walks).flatMap((walk) => {
    const o = walk.button.opens
    return 'page' in o ? [o.page] : 'settings' in o ? ['settings'] : []
  }))
  return w.pages.filter((p) => !opened.has(p as never)).map((p) => `Page "${p}": no guide entry's button opens it. Give one in src/shared/guide/walks a button that opens {"page": "${p}"}, then record it again: push this commit to guide-walks/<its name>.`)
}

const mend = (key: string): string => `Mend src/shared/guide/walks/${key}.json, then record it again: push this commit to guide-walks/${key}.`
const where = (walk: Walk, step?: number): string => `Guide entry "${walk.name}"${step ? `, step ${step} "${walk.steps[step - 1].title}"` : ''}`

/** 3: a part the map, or the file it is named by, no longer has. */
function partsGone(w: GuideWorld): string[] {
  const out: string[] = []
  for (const [key, walk] of Object.entries(w.walks)) {
    for (const [at, t] of parts(walk)) {
      const found = faults(t)
      if (!found.length) continue
      const step = Number(/^step (\d+)/.exec(at)?.[1]) || undefined
      const file = t.file ?? MAP.get(t.map ?? '')?.files[0] ?? w.features.find((f) => t.map?.startsWith(`${f.id}.`))?.file ?? 'no file'
      const name = t.map ?? mapIdOf(MAP, t) ?? `found by ${['testid', 'uxid', 'tour', 'label', 'button', 'section', 'sketch', 'session'].filter((k) => k in t).map((k) => `${k} ${String(t[k as keyof typeof t])}`).join(', ')}`
      out.push(`${where(walk, step)}${step ? '' : `, ${at}`}: the part ${name} (${file}) is gone: ${found.join('; ')}. ${mend(key)}`)
    }
  }
  return out
}

/** 4: a step outside the rules of a step. */
function stepsOutsideTheRules(w: GuideWorld): string[] {
  return Object.entries(w.walks).flatMap(([key, walk]) => stepFaults(key as GuideName, walk).map((f) => `${where(walk, f.step)}: ${f.what}. ${mend(key)}`))
}

let world: GuideWorld
beforeAll(() => { world = load() }, 120_000)

describe('the Feature Guide and the app', () => {
  it('reads the map and the walks (a broken read cannot pass empty)', () => {
    expect(world.features.length).toBeGreaterThan(30)
    expect(world.pages.length).toBeGreaterThanOrEqual(9)
    expect(Object.keys(world.walks)).toEqual([...GUIDE_NAMES])
  })

  it('1: every feature has a guide entry, or is on a list with its reason', () => {
    expect(featuresWithoutEntry(world)).toEqual([])
  })

  it('2: every page of the app has a guide entry that opens it', () => {
    expect(pagesWithoutEntry(world)).toEqual([])
  })

  it('3: no walk names a part that is gone', () => {
    expect(partsGone(world)).toEqual([])
  })

  it('4: every step keeps the rules of a step', () => {
    expect(stepsOutsideTheRules(world)).toEqual([])
  })
})

describe('each rule bites', () => {
  const copy = (): GuideWorld => structuredClone(world)
  const walkOf = (w: GuideWorld, key: GuideName): Walk => w.walks[key]

  it('1: a feature with no entry, a listed one that has one, and a listed name that is no feature', () => {
    const w = copy()
    w.features.push({ id: 'new.thing', name: 'New thing', file: 'src/renderer/components/New.tsx', entries: [] })
    expect(featuresWithoutEntry(w)).toEqual([expect.stringMatching(/^Feature "New thing" \(new\.thing, src\/renderer\/components\/New\.tsx\) has no guide entry\..* silent about them\.$/)])
    w.features.at(-1)!.entries.push('tips')
    w.withoutEntry['new.thing'] = 'no entry shows it'
    expect(featuresWithoutEntry(w)).toEqual([expect.stringContaining('take it off WITHOUT_ENTRY')])
    const gone = copy()
    gone.withoutEntry['no.such.feature'] = 'gone'
    gone.nobodyOpens['app.minute'] = ' '
    gone.withoutEntry['app.crash'] = ''
    expect(featuresWithoutEntry(gone)).toEqual([expect.stringContaining('no.such.feature is listed and is no feature of the map'), expect.stringContaining('app.minute is listed as something nobody opens, with no reason'), expect.stringContaining('app.crash is listed as a feature with no entry yet, with no reason')])
  })

  it('2: a page no button opens', () => {
    const w = copy()
    w.pages.push('new-page')
    expect(pagesWithoutEntry(w)).toEqual([expect.stringContaining('Page "new-page": no guide entry\'s button opens it')])
  })

  it('3: a part gone from the map, and one its file no longer draws, say which entry, step, part and what to do', () => {
    const w = copy()
    walkOf(w, 'command-buttons').steps[1].acts.push({ do: 'press', target: { map: 'command-row.dialog.gone' } })
    expect(partsGone(w)).toEqual([
      `Guide entry "Command buttons", step 2 "${walkOf(w, 'command-buttons').steps[1].title}": the part command-row.dialog.gone (src/renderer/components/CommandDialog.tsx) is gone: command-row.dialog.gone is not on the feature map. Mend src/shared/guide/walks/command-buttons.json, then record it again: push this commit to guide-walks/command-buttons.`,
    ])
    const drawn = copy()
    walkOf(drawn, 'status-line').steps[0].acts.push({ do: 'press', target: { file: 'src/renderer/components/TitleBar.tsx', testid: 'nothing-like-this' } })
    expect(partsGone(drawn)).toEqual([expect.stringContaining('the part found by testid nothing-like-this (src/renderer/components/TitleBar.tsx) is gone: src/renderer/components/TitleBar.tsx draws no testid nothing-like-this.')])
  })

  it('4: a step outside the rules says which entry and step, and what to do', () => {
    const w = copy()
    const step = walkOf(w, 'canvas').steps[0]
    step.says = 'No full stop'
    expect(stepsOutsideTheRules(w)).toEqual([
      `Guide entry "Agent Canvas", step 1 "${step.title}": its text does not end with a full stop. Mend src/shared/guide/walks/canvas.json, then record it again: push this commit to guide-walks/canvas.`,
    ])
  })

  it('4: every rule of a step is told', () => {
    const w = copy()
    const walk = walkOf(w, 'canvas')
    walk.name = 'agent Canvas'
    walk.steps = walk.steps.slice(0, 1)
    walk.steps[0].title = 'Open The Canvas'
    walk.steps[0].says = `${'a'.repeat(151)}, the hook –`
    walk.steps[0].view = ['nowhere']
    walk.steps[0].acts = [{ do: 'fly' as never }, { do: 'wait', tells: 'x' }, { do: 'rest', target: { map: 'tab-strip.session-tab.close' } }]
    walk.views = { wide: { parts: [], max: 2 } }
    const said = stepsOutsideTheRules(w).join('\n')
    for (const piece of [
      'a recorded walk has 4 to 12', 'a long dash', 'a word of the inside of the app', 'does not begin with a capital', 'is not in sentence case',
      'characters, and at most', 'does not end with a full stop', 'no view is called nowhere', 'does not leave before the picture at rest',
      'view wide: no parts', 'view wide: 0.6 to 2', 'the recorder cannot do', 'only a resting pointer tells',
    ]) expect(said).toContain(piece)
  })
})
