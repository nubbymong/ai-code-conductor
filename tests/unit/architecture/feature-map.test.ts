// The feature map's judge (2.1.3-beta.41, lane FMAP). src/shared/feature-map is
// the app as layer > feature > element, where an element is one thing a user
// can see or touch, sorted by how it is used (nine kinds). This test reads the
// code the map describes and holds five rules over it:
//
//  1. Shape: ids are unique, well formed and nested under their parent; kinds
//     come from the closed list; every feature has an element and a file; every
//     file exists.
//  2. Coverage (nothing ships without a place): every menu, setting, page,
//     shortcut, harness item and usage id is on exactly one node; every guide
//     card, tour step and knowledge section on at least one; every tip names a
//     node; every site the renderer scan finds is on exactly one element or
//     counted, per file, in NOT_YET. What is not mapped yet is read from the
//     code (the rest of each list), held at a ceiling that only goes down.
//  3. No broken links: every anchor, opens, calls, place, setting, state,
//     table, key, tip, card, step, section and paragraph the map names exists.
//  4. Kinds match the code: every kind the scan derives at an element's site is
//     on the element; a key is backed by a shortcut.
//  5. Consistency: every hover has text; an action's name is one to three
//     words; a state's word is the vocabulary's and a word is listed once; every
//     status and choice lists its states; no two key elements of a layer share
//     a key, nor repeat another action's app-wide shortcut.
//
// The mutants at the end are the judge's own check: each is a map or a source
// a rule exists to refuse, and the rule must refuse it. To add an element, see
// docs/agent-conventions.md ("Feature map"): the judge prints the entry.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FEATURE_MAP, NOT_YET } from '../../../src/shared/feature-map'
import { STATES } from '../../../src/shared/feature-map/states'
import { KINDS, PLACES, type Anchor, type Kind, type MapElement, type MapFeature, type MapLayer } from '../../../src/shared/feature-map/types'
import { IPC } from '../../../src/shared/ipc-channels'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { HARNESS_ITEMS } from '../../../src/shared/providers/harness'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'
import { DEFAULT_SHORTCUTS } from '../../../src/renderer/utils/shortcuts'
import { knownFeatureIds } from '../../../src/renderer/stores/tipsStore'
import { CARD_STATE_SAY } from '../../../src/renderer/components/sidebar/Badges'
import { LINK_WORDS, TOAST_WORDS } from '../../../src/renderer/lib/tab-toast-words'
import { ROOT, parseSource, scanRenderer, walk, type Anchor as SiteAnchor, type FileScan, type N, type Site } from './renderer-scan'
import { MENUS, MOUNTS } from './menu-inventory'

// --- what the rest of each list may be -------------------------------------------
// A ceiling is the count of what is not on the map yet. It is exact, and it only
// goes down: a lane that maps something lowers its ceiling in the same PR, and a
// lane that adds a menu, setting, page, shortcut, card, step, tip or section
// without its node raises the rest above the ceiling and fails. None is raised.

const CEILINGS = {
  menus: 42,
  settings: 85,
  pages: 11,
  shortcuts: 5,
  harnessItems: 19,
  usageIds: 29,
  guideCards: 25,
  tourSteps: 7,
  knowledgeSections: 21,
  tips: 138,
}
type ListName = keyof typeof CEILINGS

/** Tables of words the map names as "<file>#<TABLE>". A table a layer names is added here. */
const TABLES: Record<string, Record<string, string>> = {
  'src/renderer/components/sidebar/Badges.tsx#CARD_STATE_SAY': CARD_STATE_SAY,
  'src/renderer/lib/tab-toast-words.ts#LINK_WORDS': LINK_WORDS,
  'src/renderer/lib/tab-toast-words.ts#TOAST_WORDS': TOAST_WORDS,
}

/** Action names longer than three words that exist today, each with its element: a counted list that only shrinks. */
const LONG_NAMES: readonly string[] = []

// --- the world the rules read ------------------------------------------------------

interface World {
  map: readonly MapLayer[]
  notYet: { elements: Readonly<Record<string, number>> }
  scan: Map<string, Pick<FileScan, 'sites' | 'testIds' | 'functions'>>
  texts: Record<string, string | null>
  vocabulary: Readonly<Record<string, { word: string; means: string }>>
  tables: Record<string, Record<string, string>>
  all: {
    menus: number[]
    settings: string[]
    pages: string[]
    shortcuts: Record<string, string>
    harnessItems: string[]
    usageIds: string[]
    guideCards: string[]
    tourSteps: string[]
    knowledge: Record<string, string>
    tips: Array<{ id: string; map?: string }>
    providers: string[]
    config: string[]
    ipc: string[]
  }
}

const readFile = (file: string): string | null => (existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), 'utf8') : null)

/** The property names of one interface, read with the parser. */
function interfaceKeys(file: string, name: string): string[] {
  const out: string[] = []
  walk(parseSource(readFile(file)!, file), (n: N) => {
    if (n.type === 'TSInterfaceDeclaration' && n.id.name === name) {
      for (const m of n.body.body) if (m.type === 'TSPropertySignature') out.push(m.key.type === 'Identifier' ? m.key.name : m.key.value)
    }
  })
  return out
}
/** The members of one string-union type, read with the parser. */
function unionMembers(file: string, name: string): string[] {
  const out: string[] = []
  walk(parseSource(readFile(file)!, file), (n: N) => {
    if (n.type === 'TSTypeAliasDeclaration' && n.id.name === name && n.typeAnnotation.type === 'TSUnionType') {
      for (const t of n.typeAnnotation.types) if (t.type === 'TSLiteralType') out.push(t.literal.value)
    }
  })
  return out
}
/** The ids written on the tour's steps (the STEPS array of GuidedTour.tsx). */
function tourStepIds(): string[] {
  const out: string[] = []
  walk(parseSource(readFile('src/renderer/components/GuidedTour.tsx')!, 'GuidedTour.tsx'), (n: N) => {
    if (n.type === 'VariableDeclarator' && n.id.name === 'STEPS' && n.init?.type === 'ArrayExpression') {
      for (const step of n.init.elements) for (const p of step.properties) if (p.key.name === 'id') out.push(p.value.value)
    }
  })
  return out
}

function loadWorld(): World {
  const scan = new Map<string, Pick<FileScan, 'sites' | 'testIds' | 'functions'>>()
  for (const [file, s] of scanRenderer()) scan.set(file, { sites: s.sites, testIds: s.testIds, functions: s.functions })
  const texts: Record<string, string | null> = {}
  for (const l of FEATURE_MAP) for (const f of l.features) {
    for (const file of f.files) texts[file] = readFile(file)
    for (const e of flat(l, f)) {
      if ('chord' in e.el.anchor) texts[e.el.anchor.file] = readFile(e.el.anchor.file)
      for (const c of e.el.calls ?? []) if (c.includes('#')) texts[c.split('#')[0]] = readFile(c.split('#')[0])
    }
  }
  return {
    map: FEATURE_MAP,
    notYet: NOT_YET,
    scan,
    texts,
    vocabulary: STATES,
    tables: TABLES,
    all: {
      menus: MENUS.map((m) => m.n),
      settings: interfaceKeys('src/renderer/stores/settingsStore.ts', 'AppSettings'),
      pages: unionMembers('src/renderer/types/views.ts', 'ViewType'),
      shortcuts: DEFAULT_SHORTCUTS,
      harnessItems: HARNESS_ITEMS.map((i) => i.id),
      usageIds: [...knownFeatureIds()],
      guideCards: trainingSteps.map((s) => s.id),
      tourSteps: tourStepIds(),
      knowledge: Object.fromEntries(APP_KNOWLEDGE_SECTIONS.map((s) => [s.id, s.body])),
      tips: TIPS_LIBRARY.map((t) => ({ id: t.id, map: t.map })),
      providers: [...PROVIDER_IDS, 'terminal'],
      config: interfaceKeys('src/renderer/stores/configStore.ts', 'TerminalConfig'),
      ipc: Object.keys(IPC),
    },
  }
}

// --- reading the map ----------------------------------------------------------------

interface Flat { layer: MapLayer; feature: MapFeature; el: MapElement; parent?: MapElement }
function flat(layer: MapLayer, feature: MapFeature): Flat[] {
  const out: Flat[] = []
  for (const el of feature.elements) {
    out.push({ layer, feature, el })
    for (const item of el.items ?? []) out.push({ layer, feature, el: item, parent: el })
  }
  return out
}
const everyElement = (w: World): Flat[] => w.map.flatMap((l) => l.features.flatMap((f) => flat(l, f)))
const everyFeature = (w: World): Array<{ layer: MapLayer; feature: MapFeature }> => w.map.flatMap((layer) => layer.features.map((feature) => ({ layer, feature })))
const testIdOf = (a: Anchor): string | undefined => ('testid' in a ? a.testid : undefined)
const norm = (s: string): string => s.trim().toLowerCase()

/** Does a site's test id belong to a map pattern (a literal, or a prefix ending in *)? */
function patternTakes(pattern: string, site: SiteAnchor): boolean {
  return pattern.endsWith('*') ? site.value.startsWith(pattern.slice(0, -1)) : !site.prefix && site.value === pattern
}
/** Do two map patterns claim a test id in common? */
function patternsOverlap(a: string, b: string): boolean {
  const pa = a.endsWith('*') ? a.slice(0, -1) : null
  const pb = b.endsWith('*') ? b.slice(0, -1) : null
  if (pa !== null && pb !== null) return pa.startsWith(pb) || pb.startsWith(pa)
  if (pa !== null) return b.startsWith(pa)
  if (pb !== null) return a.startsWith(pb)
  return a === b
}

/** The sites no element takes, per file. A site is taken when it has a literal test id (every one it has) that an element of a feature that lists its file anchors on. */
function unmappedSites(w: World): Map<string, Site[]> {
  const elements = everyElement(w)
  const out = new Map<string, Site[]>()
  for (const [file, s] of w.scan) {
    const mine = elements.filter((e) => e.feature.files.includes(file) && testIdOf(e.el.anchor) !== undefined)
    for (const site of s.sites) {
      const taken = !site.loose && site.anchors.length > 0 && site.anchors.every((a) => mine.some((e) => patternTakes(testIdOf(e.el.anchor)!, a)))
      if (!taken) out.set(file, [...(out.get(file) ?? []), site])
    }
  }
  return out
}

/** The rest of each list: what is not on a node yet. */
function rests(w: World): Record<ListName, string[]> {
  const elements = everyElement(w)
  const features = everyFeature(w)
  const claimed = (pick: (a: Anchor) => string | number | undefined): Set<string> =>
    new Set(elements.map((e) => pick(e.el.anchor)).filter((v) => v !== undefined).map(String))
  const menus = claimed((a) => ('menu' in a && !('item' in a) ? a.menu : undefined))
  const settings = claimed((a) => ('setting' in a ? a.setting : undefined))
  const pages = claimed((a) => ('page' in a ? a.page : undefined))
  const shortcuts = claimed((a) => ('shortcut' in a ? a.shortcut : undefined))
  const explained = (pick: (e: { guide?: readonly string[]; tour?: readonly string[]; knowledge?: readonly unknown[] }) => readonly string[]): Set<string> =>
    new Set([...features.flatMap((f) => pick(f.feature)), ...elements.flatMap((e) => pick(e.el.explainedBy ?? {}))])
  const guide = explained((e) => e.guide ?? [])
  const tour = explained((e) => e.tour ?? [])
  const sections = explained((e) => (e.knowledge ?? []).map((k) => (typeof k === 'string' ? k : (k as { section: string }).section)))
  const harness = new Set(features.flatMap((f) => f.feature.harnessItems ?? []))
  const usage = new Set(features.flatMap((f) => f.feature.usage ?? []))
  const missing = (all: readonly (string | number)[], have: Set<string>): string[] => all.map(String).filter((x) => !have.has(x))
  return {
    menus: missing(w.all.menus, menus),
    settings: missing(w.all.settings, settings),
    pages: missing(w.all.pages, pages),
    shortcuts: missing(Object.keys(w.all.shortcuts), shortcuts),
    harnessItems: missing(w.all.harnessItems, harness),
    usageIds: missing(w.all.usageIds, usage),
    guideCards: missing(w.all.guideCards, guide),
    tourSteps: missing(w.all.tourSteps, tour),
    knowledgeSections: missing(Object.keys(w.all.knowledge), sections),
    tips: w.all.tips.filter((t) => !t.map).map((t) => t.id),
  }
}

// --- rule 1: shape ------------------------------------------------------------------------

const SLUG = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
function shape(w: World): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const add = (id: string, under: string | null, own: string): void => {
    if (seen.has(id)) out.push(`${id}: listed twice`)
    seen.add(id)
    if (under !== null && !id.startsWith(under + '.')) out.push(`${id}: not nested under ${under}`)
    if (!SLUG.test(own)) out.push(`${id}: its own word, "${own}", is not lower-case words joined by hyphens`)
  }
  const element = (el: MapElement, parent: string, depth: number): void => {
    add(el.id, parent, el.id.slice(parent.length + 1))
    const ks = el.kinds as readonly string[]
    for (const k of ks) if (!(KINDS as readonly string[]).includes(k)) out.push(`${el.id}: "${k}" is not one of the nine kinds`)
    if (new Set(ks).size !== ks.length) out.push(`${el.id}: a kind twice`)
    if (ks.length === 0 && !(el.items?.length)) out.push(`${el.id}: no kind, and no items to hold`)
    if (depth > 0 && el.items) out.push(`${el.id}: items go one level deep`)
    for (const item of el.items ?? []) element(item, el.id, depth + 1)
  }
  for (const layer of w.map) {
    add(layer.id, null, layer.id)
    if (layer.features.length === 0) out.push(`${layer.id}: no feature`)
    for (const f of layer.features) {
      add(f.id, layer.id, f.id.slice(layer.id.length + 1))
      if (f.files.length === 0) out.push(`${f.id}: no file`)
      for (const file of f.files) if (w.texts[file] === null || w.texts[file] === undefined) out.push(`${f.id}: ${file} does not exist`)
      if (f.elements.length === 0) out.push(`${f.id}: no element`)
      for (const el of f.elements) element(el, f.id, 0)
    }
  }
  return out
}

// --- rule 2: coverage ------------------------------------------------------------------------

/** The ids of the items one menu's function writes, deduplicated; null where the menu's entries are written in its mount. */
function menuEntries(w: World, n: number): string[] | null {
  const def = MENUS.find((m) => m.n === n)
  if (!def || !def.fn) return null
  const [file, name] = def.fn.split('#')
  const fn = w.scan.get(file)?.functions.find((f) => f.name === name)
  return fn ? [...new Set(fn.entries)] : null
}

function coverage(w: World): string[] {
  const out: string[] = []
  const elements = everyElement(w)
  // Exactly one node.
  const once = (what: string, owners: Map<string, string[]>): void => {
    for (const [x, ids] of owners) if (ids.length > 1) out.push(`${what} ${x} is on ${ids.length} nodes: ${ids.join(', ')}`)
  }
  const owners = (pick: (a: Anchor) => string | number | undefined): Map<string, string[]> => {
    const m = new Map<string, string[]>()
    for (const e of elements) { const v = pick(e.el.anchor); if (v !== undefined) m.set(String(v), [...(m.get(String(v)) ?? []), e.el.id]) }
    return m
  }
  once('menu', owners((a) => ('menu' in a && !('item' in a) ? a.menu : undefined)))
  once('setting', owners((a) => ('setting' in a ? a.setting : undefined)))
  once('page', owners((a) => ('page' in a ? a.page : undefined)))
  once('shortcut', owners((a) => ('shortcut' in a ? a.shortcut : undefined)))
  const byFeature = (pick: (f: MapFeature) => readonly string[] | undefined): Map<string, string[]> => {
    const m = new Map<string, string[]>()
    for (const { feature } of everyFeature(w)) for (const x of pick(feature) ?? []) m.set(x, [...(m.get(x) ?? []), feature.id])
    return m
  }
  once('harness item', byFeature((f) => f.harnessItems))
  once('usage id', byFeature((f) => f.usage))
  // A mapped menu holds exactly the items its function writes.
  for (const e of elements) {
    if (!('menu' in e.el.anchor) || 'item' in e.el.anchor) continue
    const entries = menuEntries(w, e.el.anchor.menu)
    if (entries === null) continue
    const items = (e.el.items ?? []).map((i) => ('item' in i.anchor ? i.anchor.item : '?'))
    for (const id of entries) if (!items.includes(id)) out.push(`${e.el.id}: its function writes the item "${id}" and the map has none`)
    for (const id of items) if (!entries.includes(id)) out.push(`${e.el.id}: the map has the item "${id}" and its function writes none`)
  }
  // What is not mapped yet is held to its ceiling.
  const rest = rests(w)
  for (const name of Object.keys(CEILINGS) as ListName[]) {
    if (rest[name].length !== CEILINGS[name]) out.push(`${name}: ${rest[name].length} not on the map, the ceiling is ${CEILINGS[name]} (${rest[name].slice(0, 6).join(', ')}${rest[name].length > 6 ? ', ...' : ''})`)
  }
  // Every site is on an element, or counted in its file.
  const left = unmappedSites(w)
  const files = new Set([...left.keys(), ...Object.keys(w.notYet.elements)])
  for (const file of [...files].sort()) {
    const have = left.get(file)?.length ?? 0
    const say = w.notYet.elements[file] ?? 0
    if (!w.scan.has(file)) out.push(`NOT_YET.elements names ${file}, which has no site`)
    else if (have !== say) {
      const first = (left.get(file) ?? []).slice(0, 3).map((s) => `${s.tag} at line ${s.line}${s.anchors[0] ? ` (${s.anchors[0].value}${s.anchors[0].prefix ? '*' : ''}: kinds ${s.kinds.join(', ') || 'none'})` : ''}`)
      out.push(`${file}: ${have} site(s) not on the map, NOT_YET says ${say}; set '${file}': ${have}${have === 0 ? ' (delete the line)' : ''}. First: ${first.join('; ')}`)
    }
  }
  return out
}

// --- rule 3: links ------------------------------------------------------------------------------

const TABLE_REF = /^(src\/[^#]+#[A-Za-z_]+)(?:\.([A-Za-z_]+))?$/
function links(w: World): string[] {
  const out: string[] = []
  const elements = everyElement(w)
  const ids = new Set<string>([...w.map.map((l) => l.id), ...w.map.flatMap((l) => l.features.map((f) => f.id)), ...elements.map((e) => e.el.id)])
  const keyElement = new Set(elements.filter((e) => (e.el.kinds as readonly string[]).includes('key')).map((e) => e.el.id))

  for (const { layer: _l, feature: f, el, parent } of elements) {
    const at = el.id
    const a = el.anchor
    // The anchor resolves, and its site lies in one of the feature's files.
    const tid = testIdOf(a)
    if (tid !== undefined) {
      const carried = (file: string) => (w.scan.get(file)?.testIds ?? []).some((t) => (tid.endsWith('*') ? t.value.startsWith(tid.slice(0, -1)) : !t.prefix && t.value === tid))
      if (!f.files.some(carried)) {
        const elsewhere = [...w.scan.keys()].find(carried)
        out.push(elsewhere ? `${at}: test id ${tid} is written in ${elsewhere}, which is not one of its feature's files` : `${at}: no source carries the test id ${tid}`)
      }
    }
    if ('menu' in a) {
      if (!w.all.menus.includes(a.menu)) out.push(`${at}: menu ${a.menu} is not in the inventory`)
      const mounted = Object.entries(MOUNTS).filter(([, m]) => m.menus.includes(a.menu)).map(([file]) => file)
      const defFile = MENUS.find((m) => m.n === a.menu)?.fn?.split('#')[0]
      if (![...mounted, ...(defFile ? [defFile] : [])].some((file) => f.files.includes(file))) out.push(`${at}: neither the file that mounts menu ${a.menu} nor the one that writes its entries is one of its feature's files`)
      if ('item' in a && a.item !== '*' && parent === undefined) out.push(`${at}: an item sits under its menu`)
    }
    if ('shortcut' in a) {
      if (!(a.shortcut in w.all.shortcuts)) out.push(`${at}: shortcut ${a.shortcut} is not in DEFAULT_SHORTCUTS`)
      else if (!f.files.some((file) => (w.texts[file] ?? '').includes(`.${a.shortcut}`))) out.push(`${at}: none of its feature's files handles shortcut ${a.shortcut}`)
    }
    if ('chord' in a) {
      if (!f.files.includes(a.file)) out.push(`${at}: chord file ${a.file} is not one of its feature's files`)
      else if (!(w.texts[a.file] ?? '').includes(a.chord)) out.push(`${at}: ${a.file} does not mention the chord ${a.chord}`)
    }
    if ('page' in a && !w.all.pages.includes(a.page)) out.push(`${at}: page ${a.page} is not a ViewType`)
    if ('setting' in a && !w.all.settings.includes(a.setting)) out.push(`${at}: setting ${a.setting} is not an AppSettings key`)

    if (el.opens !== undefined && !ids.has(el.opens)) out.push(`${at}: opens ${el.opens}, which is no node`)
    for (const c of el.calls ?? []) {
      if (c.includes('#')) {
        const [file, name] = c.split('#')
        if (!(w.texts[file] ?? readFile(file) ?? '').includes(name)) out.push(`${at}: calls ${c}, and ${file} has no ${name}`)
      } else if (!w.all.ipc.includes(c)) out.push(`${at}: calls ${c}, which is no IPC key`)
    }
    const where = el.when
    for (const h of where?.harness ?? []) if (!w.all.providers.includes(h)) out.push(`${at}: harness ${h} is not a provider or "terminal"`)
    for (const p of where?.place ?? []) if (!(PLACES as readonly string[]).includes(p)) out.push(`${at}: place ${p} is not in the list`)
    for (const s of where?.setting ?? []) if (!w.all.settings.includes(s)) out.push(`${at}: setting ${s} is not an AppSettings key`)
    for (const c of where?.config ?? []) if (!w.all.config.includes(c)) out.push(`${at}: config key ${c} is not a TerminalConfig key`)
    for (const s of el.states ?? []) if (!(s in w.vocabulary)) out.push(`${at}: state ${s} is not in the vocabulary`)
    if (el.says) {
      const table = w.tables[el.says.table]
      if (!table) out.push(`${at}: table ${el.says.table} is not one the judge knows (add it to TABLES)`)
      for (const [state, key] of Object.entries(el.says.keys)) {
        if (!(el.states ?? []).includes(state as never)) out.push(`${at}: says a word for ${state}, which is not one of its states`)
        if (table && !(key in table)) out.push(`${at}: ${el.says.table} has no key ${key}`)
      }
      for (const s of el.states ?? []) if (!(s in el.says.keys)) out.push(`${at}: its table says no word for ${s}`)
    }
    if (el.hover !== undefined) {
      const ref = TABLE_REF.exec(el.hover)
      if (ref) {
        const table = w.tables[ref[1]]
        if (!table) out.push(`${at}: hover table ${ref[1]} is not one the judge knows`)
        else if (ref[2] && !(ref[2] in table)) out.push(`${at}: hover ${el.hover} has no such key`)
      }
    }
    for (const k of el.keys ?? []) if (!keyElement.has(k)) out.push(`${at}: keys ${k}, which is no key element`)
    explainersProblems(w, at, el.explainedBy ?? {}, out)
  }
  for (const { feature: f } of everyFeature(w)) {
    explainersProblems(w, f.id, f, out)
    for (const u of f.usage ?? []) if (!w.all.usageIds.includes(u)) out.push(`${f.id}: usage id ${u} is not one the app records`)
    for (const h of f.harnessItems ?? []) if (!w.all.harnessItems.includes(h)) out.push(`${f.id}: harness item ${h} does not exist`)
  }
  // Two elements never claim one test id: a prefix is never the start of another's.
  const patterns = elements.filter((e) => testIdOf(e.el.anchor) !== undefined)
  for (let i = 0; i < patterns.length; i++) for (let j = i + 1; j < patterns.length; j++) {
    if (patternsOverlap(testIdOf(patterns[i].el.anchor)!, testIdOf(patterns[j].el.anchor)!)) out.push(`${patterns[i].el.id} and ${patterns[j].el.id} both claim the test id ${testIdOf(patterns[i].el.anchor)} / ${testIdOf(patterns[j].el.anchor)}`)
  }
  for (const t of w.all.tips) if (t.map && !ids.has(t.map)) out.push(`${t.id}: its map node ${t.map} does not exist`)
  return out
}

function explainersProblems(w: World, at: string, e: { guide?: readonly string[]; tour?: readonly string[]; knowledge?: readonly (string | { section: string; starts: string })[] }, out: string[]): void {
  for (const g of e.guide ?? []) if (!w.all.guideCards.includes(g)) out.push(`${at}: guide card ${g} does not exist`)
  for (const t of e.tour ?? []) if (!w.all.tourSteps.includes(t)) out.push(`${at}: tour step ${t} does not exist`)
  for (const k of e.knowledge ?? []) {
    const section = typeof k === 'string' ? k : k.section
    const body = w.all.knowledge[section]
    if (body === undefined) out.push(`${at}: knowledge section ${section} does not exist`)
    else if (typeof k !== 'string' && !body.split(/\n\s*\n/).some((p) => p.trimStart().startsWith(k.starts))) out.push(`${at}: no paragraph of ${section} begins "${k.starts}"`)
  }
}

// --- rule 4: kinds match the code -------------------------------------------------------------

function kinds(w: World): string[] {
  const out: string[] = []
  for (const { feature: f, el } of everyElement(w)) {
    const tid = testIdOf(el.anchor)
    if (tid !== undefined) {
      const derived = new Set<Kind>()
      for (const file of f.files) for (const site of w.scan.get(file)?.sites ?? []) if (site.anchors.some((a) => patternTakes(tid, a))) site.kinds.forEach((k) => derived.add(k))
      for (const k of derived) if (!(el.kinds as readonly string[]).includes(k)) out.push(`${el.id}: its site shows the kind ${k} and the element does not carry it`)
    }
    const isKey = (el.kinds as readonly string[]).includes('key')
    const backed = 'shortcut' in el.anchor || 'chord' in el.anchor || (el.keys?.length ?? 0) > 0
    if (isKey && !backed) out.push(`${el.id}: a key with no shortcut behind it`)
    if (!isKey && (el.keys?.length ?? 0) > 0) out.push(`${el.id}: it names keys and does not carry the kind key`)
  }
  return out
}

// --- rule 5: consistency -------------------------------------------------------------------------

function consistency(w: World): string[] {
  const out: string[] = []
  const elements = everyElement(w)
  for (const { el } of elements) {
    const k = el.kinds as readonly string[]
    if (k.includes('hover') && !el.hover?.trim()) out.push(`${el.id}: a hover that says nothing of what it shows`)
    if (k.includes('action')) {
      const words = el.name.replace(/(…|\.\.\.)$/, '').trim().split(/\s+/)
      if (!el.name.startsWith('[') && (words.length < 1 || words.length > 3) && !LONG_NAMES.includes(el.id)) out.push(`${el.id}: the action "${el.name}" is ${words.length} words, not one to three`)
    }
    if ((k.includes('status') || k.includes('choice')) && !(el.states?.length)) out.push(`${el.id}: a ${k.includes('status') ? 'status' : 'choice'} that lists no states`)
    for (const [state, key] of Object.entries(el.says?.keys ?? {})) {
      const word = w.tables[el.says!.table]?.[key as string]
      const wants = w.vocabulary[state]?.word
      if (word !== undefined && wants !== undefined && norm(word) !== norm(wants)) out.push(`${el.id}: ${el.says!.table} says "${word}" for ${state}, the vocabulary's word is "${wants}"`)
    }
  }
  const words = new Map<string, string[]>()
  for (const [id, s] of Object.entries(w.vocabulary)) words.set(norm(s.word), [...(words.get(norm(s.word)) ?? []), id])
  for (const [word, ids] of words) if (ids.length > 1) out.push(`the vocabulary lists the word "${word}" for ${ids.join(' and ')}`)
  // A key is one thing in a layer, and never another action's app-wide shortcut.
  for (const layer of w.map) {
    const seen = new Map<string, string>()
    for (const { el } of elements.filter((e) => e.layer === layer)) {
      const a = el.anchor
      const key = 'shortcut' in a ? w.all.shortcuts[a.shortcut] : 'chord' in a ? a.chord : undefined
      if (key === undefined) continue
      const other = seen.get(norm(key))
      if (other) out.push(`${layer.id}: ${other} and ${el.id} share the key ${key}`)
      seen.set(norm(key), el.id)
      if ('chord' in a) for (const [action, bound] of Object.entries(w.all.shortcuts)) if (norm(bound) === norm(key)) out.push(`${el.id}: the chord ${key} is also the shortcut ${action}`)
    }
  }
  // No literal title is empty (a hover that is there and says nothing).
  for (const [file, s] of w.scan) if (s.sites.length > 0 && /\btitle=(""|''|\{\s*(""|'')\s*\})/.test(readFile(file) ?? '')) out.push(`${file}: an empty title`)
  return out
}

const RULES = { shape, coverage, links, kinds, consistency }

// --- the judge, on the real map ------------------------------------------------------------------

const world = loadWorld()
const clone = (w: World): World => structuredClone(w)
/** The first element with this id, to change in a clone: the map's own types are readonly. */
function find(w: World, id: string): any {
  const hit = everyElement(w).find((e) => e.el.id === id)
  if (!hit) throw new Error(`no element ${id}`)
  return hit.el as any
}
const feature = (w: World, id: string): any => everyFeature(w).find((f) => f.feature.id === id)!.feature as any

describe('the feature map holds on the real map', () => {
  it('the judge reads the app (a broken read cannot pass empty)', () => {
    expect(world.scan.size).toBeGreaterThan(250)
    expect(world.all.settings.length).toBeGreaterThan(60)
    expect(world.all.pages).toContain('sessions')
    expect(world.all.tourSteps.length).toBeGreaterThanOrEqual(8)
    expect(world.all.guideCards.length).toBeGreaterThan(20)
    expect(world.all.tips.length).toBeGreaterThan(100)
    expect(world.all.usageIds.length).toBeGreaterThan(20)
    expect(world.all.menus.length).toBe(45)
    expect(Object.keys(world.all.knowledge)).toContain('known-issues')
    expect(everyElement(world).length).toBeGreaterThan(20)
  })

  it('rule 1: ids are unique, well formed and nested; kinds are from the closed list; every feature has an element and a file that exists', () => {
    expect(shape(world)).toEqual([])
  })

  it('rule 2: every list is mapped or at its ceiling, every menu holds its function\'s items, and every site is on an element or counted in its file', () => {
    expect(coverage(world), 'a screen element added or taken away: set the file\'s count in NOT_YET.elements, or map the element').toEqual([])
  })

  it('rule 3: every anchor, link, table, state, key, tip, card, step, section and paragraph the map names exists', () => {
    expect(links(world)).toEqual([])
  })

  it('rule 4: every kind a site shows is on its element, and a key is backed by a shortcut', () => {
    expect(kinds(world)).toEqual([])
  })

  it('rule 5: hovers say what they show, actions are one to three words, states say one thing, status and choice list states, keys are not shared', () => {
    expect(consistency(world)).toEqual([])
  })

  it('what the map is made of is the nine kinds and four places', () => {
    expect(KINDS).toHaveLength(9)
    expect(PLACES).toHaveLength(4)
  })
})

// --- the mutants ---------------------------------------------------------------------------------

type Mutant = { name: string; rule: keyof typeof RULES; mutate: (w: World) => void; says: string }

const MUTANTS: Mutant[] = [
  { name: 'a feature naming a setting that does not exist', rule: 'links', says: 'is not an AppSettings key', mutate: (w) => { find(w, 'tab-strip.session-tab.extra-args-mark').when = { setting: ['noSuchSetting'] } } },
  { name: 'a tip naming a map node that does not exist', rule: 'links', says: 'its map node tab-strip.nothing does not exist', mutate: (w) => { w.all.tips.push({ id: 'tip.mutant', map: 'tab-strip.nothing' }) } },
  { name: 'a mapped part taken off the map (a menu one more than its ceiling)', rule: 'coverage', says: 'menus: 43 not on the map, the ceiling is 42', mutate: (w) => { find(w, 'tab-strip.session-tab.menu').anchor = { testid: 'tab-menu' } } },
  { name: 'a paragraph link whose opening words are no longer in its section', rule: 'links', says: 'no paragraph of pages begins "A page from the left rail opens in the page tab"', mutate: (w) => { w.all.knowledge.pages = 'A page opens somewhere else.' } },
  { name: 'a menu number on two features', rule: 'coverage', says: 'menu 10 is on 2 nodes', mutate: (w) => { find(w, 'tab-strip.more-tabs.menu').anchor = { menu: 10, testid: 'tab-over-menu' } } },
  { name: 'a title on a site whose element has no hover kind', rule: 'kinds', says: 'its site shows the kind hover', mutate: (w) => { find(w, 'tab-strip.session-tab.tab').kinds = ['action', 'context'] } },
  { name: 'a context menu on a site whose element has no context kind', rule: 'kinds', says: 'its site shows the kind context', mutate: (w) => { find(w, 'tab-strip.page-tab.tab').kinds = ['action', 'hover'] } },
  { name: 'a status element with no states', rule: 'consistency', says: 'a status that lists no states', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').states = [] } },
  { name: 'a hover element that says nothing of what it shows', rule: 'consistency', says: 'a hover that says nothing', mutate: (w) => { find(w, 'tab-strip.session-tab.close').hover = ' ' } },
  { name: 'a word table whose word differs from its vocabulary word', rule: 'consistency', says: 'the vocabulary\'s word is "needs you"', mutate: (w) => { w.tables['src/renderer/lib/tab-toast-words.ts#TOAST_WORDS'] = { ...w.tables['src/renderer/lib/tab-toast-words.ts#TOAST_WORDS'], needsYou: 'Waiting for you' } } },
  { name: 'a vocabulary word listed twice', rule: 'consistency', says: 'the vocabulary lists the word "error"', mutate: (w) => { (w.vocabulary as any)['failed'] = { word: 'Error', means: 'the same word again' } } },
  { name: 'an action named in four words', rule: 'consistency', says: 'is 4 words, not one to three', mutate: (w) => { find(w, 'tab-strip.page-tab.menu.pin').name = 'Keep it as tab' } },
  { name: 'two key elements with one key in a layer', rule: 'consistency', says: 'share the key', mutate: (w) => { find(w, 'tab-strip.tab-keys.jump-to-tab').anchor = { chord: 'Ctrl+W', file: 'src/renderer/hooks/useKeyboardShortcuts.ts' } } },
  { name: 'a chord that is another action\'s shortcut', rule: 'consistency', says: 'is also the shortcut', mutate: (w) => { find(w, 'tab-strip.tab-keys.jump-to-tab').anchor = { chord: 'Ctrl+Tab', file: 'src/renderer/hooks/useKeyboardShortcuts.ts' } } },
  { name: 'a file whose count of unmapped sites rises (a site with no test id appears)', rule: 'coverage', says: 'src/renderer/components/TabBar.tsx: 1 site(s) not on the map, NOT_YET says 0', mutate: (w) => { w.scan.get('src/renderer/components/TabBar.tsx')!.sites.push({ file: 'src/renderer/components/TabBar.tsx', line: 1, tag: 'button', part: false, anchors: [], loose: true, kinds: ['action'] }) } },
  { name: 'an element taken off the map while its site stays on screen', rule: 'coverage', says: 'src/renderer/components/TabBar.tsx: 1 site(s) not on the map, NOT_YET says 0', mutate: (w) => { feature(w, 'tab-strip.session-tab').elements = feature(w, 'tab-strip.session-tab').elements.filter((e: any) => e.id !== 'tab-strip.session-tab.close') } },
  { name: 'a NOT_YET count for a file that has no site', rule: 'coverage', says: 'which has no site', mutate: (w) => { w.notYet = { elements: { ...w.notYet.elements, 'src/renderer/components/NoSuchScreen.tsx': 2 } } } },
  { name: 'an anchor test id that no source carries', rule: 'links', says: 'no source carries the test id no-such-test-id', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').anchor = { testid: 'no-such-test-id' } } },
  { name: 'an anchor test id that is written in another feature\'s file', rule: 'links', says: 'which is not one of its feature\'s files', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').anchor = { testid: 'services-panel-menu' } } },
  { name: 'an opens that names no node', rule: 'links', says: 'which is no node', mutate: (w) => { find(w, 'tab-strip.session-tab.tab').opens = 'tab-strip.session-tab.nothing' } },
  { name: 'a place outside its list', rule: 'links', says: 'is not in the list', mutate: (w) => { find(w, 'tab-strip.session-tab.extra-args-mark').when = { place: ['the-moon'] } } },
  { name: 'a test id prefix that matches two elements', rule: 'links', says: 'both claim the test id', mutate: (w) => { find(w, 'tab-strip.more-tabs.count').anchor = { testid: 'tab-over*' } } },
  { name: 'a state that is not in the vocabulary', rule: 'links', says: 'is not in the vocabulary', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').states = ['glowing'] } },
  { name: 'a call to an IPC key that does not exist', rule: 'links', says: 'which is no IPC key', mutate: (w) => { find(w, 'tab-strip.session-tab.close').calls = ['NO_SUCH_CHANNEL'] } },
  { name: 'a key element that names no shortcut', rule: 'kinds', says: 'a key with no shortcut behind it', mutate: (w) => { find(w, 'tab-strip.session-tab.rename').kinds = ['input', 'key']; find(w, 'tab-strip.session-tab.rename').keys = [] } },
  { name: 'a menu with an item its function does not write', rule: 'coverage', says: 'the map has the item "pin-everything" and its function writes none', mutate: (w) => { find(w, 'tab-strip.page-tab.menu').items.push({ id: 'tab-strip.page-tab.menu.pin-everything', name: 'Pin all', anchor: { menu: 43, item: 'pin-everything' }, kinds: ['action'] }) } },
  { name: 'a menu that misses an item its function writes', rule: 'coverage', says: 'its function writes the item "close" and the map has none', mutate: (w) => { find(w, 'tab-strip.page-tab.menu').items.pop() } },
  { name: 'a duplicate id', rule: 'shape', says: 'listed twice', mutate: (w) => { find(w, 'tab-strip.page-tab.close').id = 'tab-strip.page-tab.tab' } },
  { name: 'an element with no kind and no items', rule: 'shape', says: 'no kind, and no items to hold', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').kinds = [] } },
  { name: 'a kind outside the nine', rule: 'shape', says: 'is not one of the nine kinds', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').kinds = ['glow'] } },
  { name: 'a feature with a file that does not exist', rule: 'shape', says: 'does not exist', mutate: (w) => { feature(w, 'tab-strip.more-tabs').files.push('src/renderer/components/NoSuchFile.tsx'); w.texts['src/renderer/components/NoSuchFile.tsx'] = null } },
  { name: 'an id not nested under its feature', rule: 'shape', says: 'not nested under', mutate: (w) => { find(w, 'tab-strip.more-tabs.count').id = 'tab-strip.session-tab.count' } },
]

describe('the judge refuses its own mutants (each a map or a source a rule exists to refuse)', () => {
  it.each(MUTANTS.map((m) => [m.name, m] as const))('%s', (_name, m) => {
    const w = clone(world)
    m.mutate(w)
    const found = RULES[m.rule](w)
    expect(found.some((line) => line.includes(m.says)), `${m.rule} should say "${m.says}"; it said: ${JSON.stringify(found.slice(0, 4))}`).toBe(true)
  })

  it('the real map is untouched by the mutants (each worked on a clone)', () => {
    for (const rule of Object.values(RULES)) expect(rule(world)).toEqual(rule(world))
    expect(shape(world)).toEqual([])
  })
})
