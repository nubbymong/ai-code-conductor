/**
 * [host] The Feature Guide and the app, held to each other on every push (2.1.3-beta.45, GUIDE45). Four rules, each
 * with its red case below:
 *
 *   1. every feature of the feature map has a guide entry, unless it is on the short list of features no entry is
 *      written for (each with its reason); and a feature names an entry only where the entry's walk shows or presses
 *      something of it (an element of the feature, or a part in one of its files);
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
import { GUIDE_NAMES, GUIDE_WALKS, STILL_TO_COME, type GuideName, type Walk } from '../../../src/shared/guide'
import { MAP, faults, mapIdOf, parts, stepFaults } from '../../helpers/guide-walk-rules'
import { flat, unionMembers } from './feature-map-world'

/** Features no guide entry is written for, each with why: what a person does not open as a feature, or a walk cannot
 *  show. A new feature is given an entry in the guide; it is not added here to pass. */
const NO_ENTRY: Readonly<Record<string, string>> = {
  'waiting.part': 'the line a part shows while it waits for what does not answer',
  'command-row.artifacts': "opens claude.ai with the person's own sign-in there, which no sample data has, and a picture of a sign-in page explains nothing",
  'terminal.view': "the app's main view: every entry about a session shows it",
  'guide.page': 'it is the guide itself: every entry is read on it',
  'tab-strip.page-tab': "a page's own tab: it opens with its page and closes with it, and its menu says what it does",
  'tab-strip.more-tabs': 'shows only when more tabs are open than fit, and lists them by name',
  'sidebar.toggle': 'one button that folds the left panel away and brings it back, and its hover says so',
  'status-strip.mode': "shows the assistant's own mode and changes it for the session: what the modes are is the assistant's to explain",
  'terminal.earlier-lines': "a row that shows only over a terminal with earlier lines, and says what it opens",
  'accounts.launch-notice': 'shows only after a launch that could not be given what it should, and says what to do',
  'accounts.setup-token': 'made for a machine that cannot sign in through a browser, and read in the details of its account',
  'app.key-store': 'a question asked only on a computer with no key store, before a secret is saved',
  'app.name': "the app's name at the top of the window: there is nothing to press",
  'machines.setup': 'shows only while a machine still lacks something, and says what to do about it',
  'app.crash': 'the page shown only after a crash',
  'setup.frame': 'the setup is walked once by a new install, before the guide can be opened: its Back and Next',
  'setup.assistants': 'the setup is walked once by a new install: its first page, the assistants',
  'setup.sessions': 'the setup is walked once by a new install: its page of saved configs and running sessions',
  'setup.keeps': 'the setup is walked once by a new install: its page of what the app keeps, with the data folder',
  'setup.help': 'the setup is walked once by a new install: its page of where to ask',
  'setup.mac': 'the setup is walked once by a new install: its page of the Mac permissions',
  'setup.name': 'the setup is walked once by a new install: its page that names this computer',
  'setup.first': 'the setup is walked once by a new install: its last page, the first session',
  'setup.update-new': 'no walk shows the pages after an update, which show once for a version: what is new',
  'setup.update-frame': 'no walk shows the pages after an update: their Back and main button',
  'setup.update-finish': 'no walk shows the pages after an update: the rows still to finish',
  'setup.update-machines': 'no walk shows the pages after an update or the window that sets up one machine',
}

/** The sessions view is the app itself, and Help is the guide. */
const NOT_A_PAGE = new Set(['sessions', 'help'])

interface Feature { id: string; name: string; file: string; files: string[]; ids: string[]; entries: string[] }
interface GuideWorld {
  features: Feature[]
  pages: string[]
  walks: Record<string, Walk>
  noEntry: Record<string, string>
}

const load = (): GuideWorld => ({
  features: FEATURE_MAP.flatMap((layer) => layer.features.map((feature) => ({
    id: feature.id,
    name: feature.name,
    file: feature.files[0],
    files: [...feature.files],
    ids: flat(layer, feature).map((e) => e.el.id),
    entries: [...(feature.guide ?? []), ...flat(layer, feature).flatMap((e) => e.el.explainedBy?.guide ?? [])],
  }))),
  pages: unionMembers('src/renderer/types/views.ts', 'ViewType').filter((p) => !NOT_A_PAGE.has(p)),
  walks: { ...GUIDE_WALKS },
  noEntry: { ...NO_ENTRY },
})

const unmapped = (): string => `This rule sees only what is on the map: ${Object.values(NOT_YET.elements).reduce((a, b) => a + b, 0)} elements in ${Object.keys(NOT_YET.elements).length} files are not mapped, and it is silent about them.`

/** 1: a feature with no guide entry. */
function featuresWithoutEntry(w: GuideWorld): string[] {
  const out: string[] = []
  for (const f of w.features) {
    const listed = f.id in w.noEntry
    if (!f.entries.length && !listed) out.push(`Feature "${f.name}" (${f.id}, ${f.file}) has no guide entry. Name one in its guide list in src/shared/feature-map. ${unmapped()}`)
    if (f.entries.length && listed) out.push(`Feature "${f.name}" (${f.id}) has a guide entry: take it off NO_ENTRY in tests/unit/architecture/guide-walks.test.ts.`)
  }
  const known = new Set(w.features.map((f) => f.id))
  for (const id of Object.keys(w.noEntry)) if (!known.has(id)) out.push(`${id} is listed on NO_ENTRY and is no feature of the map: take it off the list in tests/unit/architecture/guide-walks.test.ts.`)
  for (const [id, why] of Object.entries(w.noEntry)) if (!why.trim()) out.push(`${id} is listed as a feature with no guide entry, with no reason.`)
  return out
}

/** 1 too: a feature that names an entry whose walk shows and presses nothing of it. A walk still to come holds only
 *  words and is not judged. */
function entriesThatShowNothing(w: GuideWorld): string[] {
  const out: string[] = []
  for (const f of w.features) {
    for (const key of new Set(f.entries)) {
      const walk = w.walks[key]
      if (!walk || (STILL_TO_COME as readonly string[]).includes(key)) continue
      if (parts(walk).some(([, t]) => f.ids.includes(t.map ?? mapIdOf(MAP, t) ?? '') || (!!t.file && f.files.includes(t.file)))) continue
      out.push(`Feature "${f.name}" (${f.id}) names the guide entry "${walk.name}", and no step of it shows or presses anything of that feature. Take ${key} out of its guide list in src/shared/feature-map; with no entry left, list the feature on NO_ENTRY.`)
    }
  }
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

  it('1: every entry a feature names shows or presses something of it', () => {
    expect(entriesThatShowNothing(world)).toEqual([])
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

  it('the Transcripts walk says both ways in: the left panel, and the button under a session', () => {
    const [first] = GUIDE_WALKS.transcripts.steps
    expect(first.says).toContain('in the left panel')
    expect(first.says).toContain('Transcripts under a session')
  })
})

describe('each rule bites', () => {
  const copy = (): GuideWorld => structuredClone(world)
  const walkOf = (w: GuideWorld, key: GuideName): Walk => w.walks[key]

  it('1: a feature with no entry, a listed one that has one, and a listed name that is no feature', () => {
    const w = copy()
    w.features.push({ id: 'new.thing', name: 'New thing', file: 'src/renderer/components/New.tsx', files: ['src/renderer/components/New.tsx'], ids: [], entries: [] })
    expect(featuresWithoutEntry(w)).toEqual([expect.stringMatching(/^Feature "New thing" \(new\.thing, src\/renderer\/components\/New\.tsx\) has no guide entry\..* silent about them\.$/)])
    w.features.at(-1)!.entries.push('tips')
    w.noEntry['new.thing'] = 'no entry shows it'
    expect(featuresWithoutEntry(w)).toEqual([expect.stringContaining('take it off NO_ENTRY')])
    const gone = copy()
    gone.noEntry['no.such.feature'] = 'gone'
    gone.noEntry['waiting.part'] = ' '
    expect(featuresWithoutEntry(gone)).toEqual([expect.stringContaining('no.such.feature is listed on NO_ENTRY and is no feature of the map'), expect.stringContaining('waiting.part is listed as a feature with no guide entry, with no reason')])
  })

  it('1: a feature that names an entry which shows nothing of it', () => {
    const w = copy()
    const tab = w.features.find((f) => f.id === 'tab-strip.page-tab')!
    tab.entries = ['tips']
    expect(entriesThatShowNothing(w)).toEqual([expect.stringMatching(/^Feature "Page tab" \(tab-strip\.page-tab\) names the guide entry "Tips and shortcuts", and no step of it shows or presses anything of that feature\..*list the feature on NO_ENTRY\.$/)])
    // A walk still to come holds words only: a link to one is not judged.
    tab.entries = ['coming-back']
    expect(entriesThatShowNothing(w)).toEqual([])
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
