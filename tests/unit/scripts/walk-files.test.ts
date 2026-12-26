/**
 * [host] What a walk of the Feature Guide may say and point at
 * (src/shared/guide/walks, its shape in types.ts): the rules of a step, views
 * with sizes the page can show, acts the recorder can do, and every part named
 * by a feature map id or by a file of the app and something that file draws.
 * A part named by file and test id is found on the map by those two
 * (scripts/guide-walks/lib/map.cjs), so the recorder writes its name.
 *
 * Reads the checkout's own files and bundles the feature map in memory.
 */
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { GUIDE_NAMES, GUIDE_PAGE_NAMES, GUIDE_POPOVERS, GUIDE_SETTINGS_TABS, GUIDE_WALKS, STILL_TO_COME, STEP_RULES, type GuideOpens, type PartRef, type Walk, type WalkAct } from '../../../src/shared/guide'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'lib', 'map.cjs'))
type Element = { id: string; anchor: { testid?: string }; files: string[] }
const { loadMap, mapIdOf } = req('./map.cjs') as {
  loadMap: () => Map<string, Element>
  mapIdOf: (byId: Map<string, Element>, ref: PartRef) => string | null
}
const CONTENT = createRequire(join(REPO, 'scripts', 'readme-shots', 'stage', 'content.js'))('./content.js') as { SESSIONS: { label: string }[] }
const MAP = loadMap()

/** Names a title may spell with a capital after its first word. */
const NAMES = new Set([
  'Accounts', 'Agent', 'Ask', 'Browser', 'Canvas', 'Channel', 'Claude', 'Code', 'Codex', 'Conductor', 'Config', 'Excalidraw', 'Freeze', 'GitHub',
  'Insights', 'Machines', 'Memory', 'More', 'New', 'Orchestration', 'Restart', 'Saved', 'Sentinel', 'Services', 'Settings', 'Snap', 'Tokenomics',
  'Transcripts', 'Update',
])

const ACTS: Record<string, (a: WalkAct) => boolean> = {
  press: (a) => !!a.target,
  'right-press': (a) => !!a.target,
  rest: (a) => !!a.target,
  type: (a) => !!a.target && !!a.text,
  key: (a) => !!a.key,
  wait: () => true,
  drag: (a) => !!a.target && !!a.to,
  scroll: (a) => !!a.target && Array.isArray(a.by) && a.by.length === 2,
  restart: () => true,
}

/** Is `id` written in the file, either whole or by a template (`menu-${x}`)
 *  that has at least four characters of its own. */
function drawn(source: string, id: string): boolean {
  if (source.includes(id)) return true
  for (const m of source.matchAll(/`([^`\n]*\$\{[^`\n]*)`/g)) {
    const parts = m[1].split(/\$\{[^}]*\}/)
    if (parts.join('').length < 4) continue
    if (new RegExp(`^${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`).test(id)) return true
  }
  return false
}

/** What is wrong with a part, or nothing. */
function faults(t: PartRef): string[] {
  const out: string[] = []
  // A terminal's line and a part of the page in the canvas are not the app's own code.
  if (t.through !== undefined && t.terminal === undefined) return ['a block is a terminal line through another']
  if (t.terminal !== undefined) return out
  if (t.frame !== undefined) return t.uxid ? out : ['a part of a page needs its own id']
  if (t.session !== undefined && !CONTENT.SESSIONS.some((s) => s.label === t.session) && !t.file) out.push(`no sample session is called ${t.session}`)
  if (t.map !== undefined) {
    if (!MAP.has(t.map)) out.push(`${t.map} is not on the feature map`)
    return out
  }
  const found = (['testid', 'uxid', 'tour', 'label', 'button', 'section', 'sketch'] as const).filter((k) => t[k] !== undefined)
  if (!found.length && t.session === undefined) return [`nothing finds it: ${JSON.stringify(t)}`]
  if (!t.file) return found.length ? [`${JSON.stringify(t)} names no file`] : out
  if (!existsSync(join(REPO, t.file))) return [`no file ${t.file}`]
  const source = readFileSync(join(REPO, t.file), 'utf8')
  // A section's id is a short word any file holds: it is drawn where the file gives it to its frame.
  // The drawing tool's parts are its library's: drawn where the file holds the tool.
  const draws = (k: string) => (k === 'section' ? source.includes('SectionFrame') && source.includes(`id="${t.section}"`) : k === 'sketch' ? source.includes('<Excalidraw') : drawn(source, String(t[k])))
  for (const k of found) if (!draws(k)) out.push(`${t.file} draws no ${k} ${t[k]}`)
  if (!found.length && !source.includes('data-session-id')) out.push(`${t.file} draws no session card`)
  return out
}

/** What is wrong with the name of where a button goes, or nothing. */
function opensFaults(opens: GuideOpens): string[] {
  const held: [name: string | undefined, of: readonly string[], what: string][] = [
    ['page' in opens ? opens.page : undefined, GUIDE_PAGE_NAMES, 'page'],
    ['settings' in opens ? opens.settings : undefined, GUIDE_SETTINGS_TABS, 'tab of Settings'],
    ['popover' in opens ? opens.popover : undefined, GUIDE_POPOVERS, 'small window'],
  ]
  return held.filter(([name, of]) => name !== undefined && !of.includes(name)).map(([name, , what]) => `no ${what} is called ${name}`)
}

/** Every part a walk names, with where it names it. */
function parts(walk: Walk): [string, PartRef][] {
  const out: [string, PartRef][] = []
  const act = (where: string, a: WalkAct) => {
    if (a.target) out.push([where, a.target])
    if (a.to) out.push([`${where} to`, a.to])
    // Words of a session's web page are not a part of the app's code.
    for (const e of ([] as object[]).concat(a.expect ?? [])) if (!('web' in e)) out.push([`${where} expects`, ('gone' in e ? (e as { gone: PartRef }).gone : e) as PartRef])
  }
  for (const [i, a] of (walk.sample?.setup ?? []).entries()) act(`setup ${i + 1}`, a)
  walk.steps.forEach((s, i) => {
    s.acts.forEach((a) => act(`step ${i + 1}`, a))
    for (const t of s.shows ?? []) for (const p of [t, ...(t.with ?? [])]) out.push([`step ${i + 1} shows`, p])
    for (const t of s.varies ?? []) out.push([`step ${i + 1} varies`, t])
  })
  for (const [name, v] of Object.entries(walk.views ?? {})) for (const p of v.parts) if (p !== 'window') out.push([`view ${name}`, p])
  const opens = walk.button.opens
  if ('session' in opens && opens.session !== 'terminal') out.push(['button', opens.session])
  if ('sidebar' in opens) out.push(['button', opens.sidebar])
  return out
}

const texts = (walk: Walk): [string, string][] => [
  ['name', walk.name], ['line', walk.line], ['button', walk.button.label],
  ...walk.steps.flatMap((s, i): [string, string][] => [[`step ${i + 1} title`, s.title], [`step ${i + 1} sentence`, s.says]]),
]

describe('the rules of a step', () => {
  it('a recorded walk has 4 to 12 steps', () => {
    for (const key of GUIDE_NAMES) {
      const n = GUIDE_WALKS[key].steps.length
      if (STILL_TO_COME.includes(key)) expect(n, key).toBeLessThanOrEqual(STEP_RULES.most)
      else {
        expect(n, key).toBeGreaterThanOrEqual(STEP_RULES.fewest)
        expect(n, key).toBeLessThanOrEqual(STEP_RULES.most)
      }
    }
  })

  it('a step’s text is at most 150 characters and ends with a full stop, and a title is in sentence case', () => {
    const wrong: string[] = []
    for (const key of GUIDE_NAMES) {
      const walk = GUIDE_WALKS[key]
      walk.steps.forEach((s, i) => {
        if (s.says.length > STEP_RULES.sentence) wrong.push(`${key} step ${i + 1}: ${s.says.length} characters`)
        if (!/\.$/.test(s.says)) wrong.push(`${key} step ${i + 1}: the text does not end with a full stop`)
      })
      for (const [where, t] of [['name', walk.name], ['button', walk.button.label], ...walk.steps.map((s, i) => [`step ${i + 1}`, s.title])]) {
        if (!/^[A-Z]/.test(t)) wrong.push(`${key} ${where}: "${t}" does not begin with a capital`)
        for (const word of t.split(/\s+/).slice(1)) {
          const bare = word.replace(/[^A-Za-z]/g, '')
          if (/^[A-Z]/.test(bare) && !NAMES.has(bare)) wrong.push(`${key} ${where}: "${t}" is not in sentence case (${bare})`)
        }
      }
    }
    expect(wrong).toEqual([])
  })

  it('no long dash, and no word of the inside of the app', () => {
    const wrong: string[] = []
    const inside = new RegExp(`\\b(${STEP_RULES.wordsNotToUse.join('|')})\\b`, 'i')
    for (const key of GUIDE_NAMES) {
      for (const [where, t] of texts(GUIDE_WALKS[key])) {
        if (/[–—]/.test(t)) wrong.push(`${key} ${where}: a long dash`)
        if (inside.test(t)) wrong.push(`${key} ${where}: "${t}"`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('every view a step looks through is named, has parts, and a size the stage shows', () => {
    const wrong: string[] = []
    for (const key of GUIDE_NAMES) {
      const walk = GUIDE_WALKS[key]
      const views = walk.views ?? {}
      walk.steps.forEach((s, i) => {
        if (!s.view.length) wrong.push(`${key} step ${i + 1}: no view`)
        for (const name of [...s.view, ...(s.shows ?? []).flatMap((t) => (t.view ? [t.view] : []))]) if (!views[name]) wrong.push(`${key} step ${i + 1}: no view called ${name}`)
        if (s.rest !== undefined && s.rest !== 'after') wrong.push(`${key} step ${i + 1}: rest ${s.rest}`)
      })
      for (const [name, v] of Object.entries(views)) {
        if (!v.parts.length) wrong.push(`${key} view ${name}: no parts`)
        const max = v.max ?? 1.25
        const min = v.min ?? 0.6
        if (!(max > 0 && max <= 1.25 && min >= 0 && min <= max)) wrong.push(`${key} view ${name}: ${min} to ${max}`)
        if ((v.pad ?? 0) < 0) wrong.push(`${key} view ${name}: pad ${v.pad}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('every act is one the recorder knows and has what it needs', () => {
    const wrong: string[] = []
    for (const key of GUIDE_NAMES) {
      const walk = GUIDE_WALKS[key]
      const acts = [...(walk.sample?.setup ?? []), ...walk.steps.flatMap((s) => s.acts)]
      for (const a of acts) {
        if (!ACTS[a.do]?.(a)) wrong.push(`${key}: ${JSON.stringify(a)}`)
        if (a.tells !== undefined && a.do !== 'rest') wrong.push(`${key}: only a resting pointer tells: ${JSON.stringify(a)}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('a pointer that rests on a part of a tab leaves before the picture at rest', () => {
    // A pointer on a tab shows the tab's close cross, which covers part of its name.
    const stays: string[] = []
    for (const key of GUIDE_NAMES) {
      GUIDE_WALKS[key].steps.forEach((s, i) => {
        for (const a of s.acts) if (a.do === 'rest' && a.target?.map?.startsWith('tab-strip.session-tab.') && !a.leave) stays.push(`${key} step ${i + 1}`)
      })
    }
    expect(stays).toEqual([])
  })

  it('every part is on the feature map or is drawn by the file it names', () => {
    const wrong: string[] = []
    for (const key of GUIDE_NAMES) for (const [where, t] of parts(GUIDE_WALKS[key])) for (const f of faults(t)) wrong.push(`${key} ${where}: ${f}`)
    expect(wrong).toEqual([])
  })

  it('a button goes to a page, a tab of Settings or a window the app has', () => {
    expect(GUIDE_NAMES.flatMap((key) => opensFaults(GUIDE_WALKS[key].button.opens).map((f) => `${key}: ${f}`))).toEqual([])
  })

  it('the check finds a button that goes to a name that is not there', () => {
    for (const opens of [{ page: 'nowhere' }, { settings: 'nowhere' }, { popover: 'nowhere' }]) {
      expect(opensFaults(opens as unknown as GuideOpens), JSON.stringify(opens)).not.toEqual([])
    }
  })

  it('the check finds a part that is not there', () => {
    expect(faults({ file: 'src/renderer/components/TitleBar.tsx', testid: 'nothing-like-this' })).not.toEqual([])
    expect(faults({ map: 'no.such.part' })).not.toEqual([])
    expect(faults({ file: 'src/renderer/components/no-such-file.tsx', testid: 'x' })).not.toEqual([])
    expect(faults({ testid: 'x' })).not.toEqual([])
    expect(faults({ file: 'src/renderer/components/TitleBar.tsx', through: 'x' })).not.toEqual([])
    expect(drawn('testid={`${prefix}-menu-item`}', 'model-menu-item')).toBe(true)
    expect(drawn('key={`${a}-${b}`}', 'model-menu-item')).toBe(false)
  })

  it('the check reads every part of a ring round several', () => {
    const walk = { button: { opens: { page: 'logs' } }, steps: [{ acts: [], shows: [{ terminal: 'x', with: [{ map: 'no.such.part' }] }] }] } as unknown as Walk
    expect(parts(walk).flatMap(([, t]) => faults(t))).toEqual(['no.such.part is not on the feature map'])
  })
})

describe('a part named by its file and test id', () => {
  it('is found on the feature map, so its name is written', () => {
    const [id, element] = [...MAP].find(([, e]) => e.anchor.testid && !e.anchor.testid.endsWith('*'))!
    expect(mapIdOf(MAP, { file: element.files[0], testid: element.anchor.testid })).toBeTruthy()
    expect(MAP.get(mapIdOf(MAP, { file: element.files[0], testid: element.anchor.testid })!)!.anchor.testid).toBe(element.anchor.testid)
    expect(id).toBeTruthy()
  })

  it('is found by a map anchor that stands for a family of test ids', () => {
    const family = [...MAP.values()].find((e) => e.anchor.testid?.endsWith('*'))
    if (!family) return
    const testid = `${family.anchor.testid!.slice(0, -1)}one`
    expect(mapIdOf(MAP, { file: family.files[0], testid })).toBeTruthy()
  })

  it('is not found in another feature’s file, nor where nothing has that id', () => {
    const element = [...MAP.values()].find((e) => e.anchor.testid && !e.anchor.testid.endsWith('*'))!
    expect(mapIdOf(MAP, { file: 'src/renderer/nowhere.tsx', testid: element.anchor.testid })).toBeNull()
    expect(mapIdOf(MAP, { file: element.files[0], testid: 'no-such-test-id' })).toBeNull()
    expect(mapIdOf(MAP, { file: element.files[0] })).toBeNull()
  })
})

describe('a section of a panel as a part', () => {
  const file = 'src/renderer/components/github/sections/CISection.tsx'
  it('is one its file draws', () => {
    expect(faults({ file, section: 'ci' })).toEqual([])
    expect(faults({ file, section: 'nope' })).toEqual([`${file} draws no section nope`])
  })
})

describe('a part of the drawing tool', () => {
  const file = 'src/renderer/components/ExcalidrawModal.tsx'
  it('is a part where the file holds the drawing tool', () => {
    expect([faults({ file, sketch: 'canvas' }), faults({ file, sketch: 'rectangle' })]).toEqual([[], []])
    expect(faults({ file: 'src/renderer/components/CommandBar.tsx', sketch: 'canvas' })).toEqual(['src/renderer/components/CommandBar.tsx draws no sketch canvas'])
  })
})

describe('the last step of Your first config', () => {
  // The words name the new tab, its card and the strip under the terminal, so the picture it rests on holds them all, at
  // a small size of the page's stage as much as at a large one.
  it('rests with everything it rings in one view, which is taken however small the stage is', () => {
    const walk = GUIDE_WALKS['first-config']
    const last = walk.steps[walk.steps.length - 1]
    expect(last.says).toMatch(/tab and card\. The strip/)
    const shows = last.shows ?? []
    expect(shows.length).toBeGreaterThan(2)
    expect(shows.filter((t) => t.view), 'a ring with a view of its own moves the picture off the others').toEqual([])
    const wide = walk.views![last.view[last.view.length - 1]]
    expect(wide.min, 'the last view named is the one taken where the whole window is too small').toBe(0)
    const ringed = shows.flatMap((t) => [t, ...(t.with ?? [])]).map(({ view: _view, with: _with, ...part }) => part)
    for (const part of ringed) expect(wide.parts).toContainEqual(part)
  })
})

describe('the first step of Session marks', () => {
  // "Every session has a card": the picture rings the whole list, so no card reads as having none.
  it('rings every card of the sample sessions, as one list', () => {
    const shows = GUIDE_WALKS['session-marks'].steps[0].shows ?? []
    expect(shows).toHaveLength(1)
    const ringed = shows.flatMap((t) => [t, ...(t.with ?? [])]).map((t) => t.session)
    expect([...ringed].sort()).toEqual(CONTENT.SESSIONS.map((c) => c.label).sort())
  })
})
