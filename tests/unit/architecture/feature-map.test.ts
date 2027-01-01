// The feature map's judge (2.1.3-beta.42, lane FMAP). src/shared/feature-map is
// the app as layer > feature > element, where an element is one thing a user
// can see or touch, sorted by how it is used (nine kinds). This test reads the
// code the map describes and holds six rules over it:
//
//  1. Shape: ids are unique, well formed and nested under their parent; kinds
//     come from the closed list; every feature has an element and a file; every
//     file exists.
//  2. Coverage (nothing ships without a place): every menu, setting, page,
//     shortcut, harness item and usage id is on exactly one node; every guide
//     card and knowledge section on at least one; every tip names a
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
//  6. Assistants: every feature says what each assistant the app registers
//     does with it (one line at most that is same or differs, any number of
//     gaps, each with an issue of its own), or why no assistant matters to it;
//     in words enough to say something, and with a screen's own words where it
//     quotes one.
//
// A name, a does, a hover, a where or a meaning that is still a <...> slot of the
// printed entry counts as blank: the entry the judge prints is refused until filled.
//
// The mutants at the end are the judge's own check: each is a map or a source
// a rule exists to refuse, and the rule must refuse it. To add an element, see
// docs/agent-conventions.md ("Feature map"): the judge prints the entry.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { KINDS, PLACES, type Anchor, type Kind, type MapElement, type MapFeature, type MapLayer } from '../../../src/shared/feature-map/types'
import {
  elementStub, everyElement, everyFeature, loadWorld, norm, patternTakes, patternsOverlap, readFile, rests, stubOf, testIdOf, unmappedSites,
  type ListName, type World,
} from './feature-map-world'
import { MENUS, MOUNTS } from './menu-inventory'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { parseSource, walk, type N, type Site } from './renderer-scan'

// --- what the rest of each list may be -------------------------------------------
// A ceiling is the count of what is not on the map yet. It is exact, and it only
// goes down: a lane that maps something lowers its ceiling in the same PR, and a
// lane that adds a menu, setting, page, shortcut, tip, guide entry or knowledge
// section without its node raises the rest above the ceiling and fails. None is
// raised.

const CEILINGS = {
  menus: 33,
  settings: 71,
  pages: 0,
  shortcuts: 4,
  harnessItems: 19,
  usageIds: 29,
  guideEntries: 0,
  // The Overview: one paragraph about the whole app, which is no one part's explanation.
  knowledgeSections: 1,
  tips: 128,
} satisfies Record<ListName, number>

/** Action names longer than three words that exist today, each with its element: a counted list that only shrinks. */
const LONG_NAMES: readonly string[] = []

/** Test ids of sites whose hover the app draws itself: the title is empty on purpose, so the browser shows no
 *  ancestor's title beside the app's own. A counted list, each with its element on the map. */
const OWN_HOVER: readonly string[] = ['card-run-count']

// --- rule 1: shape ------------------------------------------------------------------------

const SLUG = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
/** A slot the judge's own printed entry carries (<as seen>, <what it does>): the whole text is one <...>, and no one filled it. */
const SLOT = /^<[^>]*>$/
/** Nothing, only blanks, or an unfilled slot. */
const blank = (s: string | undefined): boolean => s === undefined || s.trim() === '' || SLOT.test(s.trim())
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
    if (blank(el.name)) out.push(`${el.id}: no name`)
    const ks = el.kinds as readonly string[]
    // What an action does is said; what any other element does, if it says, is not blank.
    if (ks.includes('action') && blank(el.does)) out.push(`${el.id}: an action that says nothing of what it does`)
    else if (el.does !== undefined && blank(el.does)) out.push(`${el.id}: a "does" with nothing in it`)
    for (const k of ks) if (!(KINDS as readonly string[]).includes(k)) out.push(`${el.id}: "${k}" is not one of the nine kinds`)
    if (new Set(ks).size !== ks.length) out.push(`${el.id}: a kind twice`)
    if (ks.length === 0 && !(el.items?.length)) out.push(`${el.id}: no kind, and no items to hold`)
    if (depth > 0 && el.items) out.push(`${el.id}: items go one level deep`)
    for (const item of el.items ?? []) element(item, el.id, depth + 1)
  }
  for (const [id, s] of Object.entries(w.vocabulary)) if (blank(s.word) || blank(s.means)) out.push(`state ${id}: says nothing of what it means`)
  for (const layer of w.map) {
    add(layer.id, null, layer.id)
    if (blank(layer.name)) out.push(`${layer.id}: no name`)
    if (blank(layer.where)) out.push(`${layer.id}: no words for where it is on screen`)
    if (layer.features.length === 0) out.push(`${layer.id}: no feature`)
    for (const f of layer.features) {
      add(f.id, layer.id, f.id.slice(layer.id.length + 1))
      if (blank(f.name)) out.push(`${f.id}: no name`)
      if (f.files.length === 0) out.push(`${f.id}: no file`)
      for (const file of f.files) if (w.texts[file] === null || w.texts[file] === undefined) out.push(`${f.id}: ${file} does not exist`)
      if (f.elements.length === 0) out.push(`${f.id}: no element`)
      for (const el of f.elements) element(el, f.id, 0)
    }
  }
  return out
}

// --- rule 2: coverage ------------------------------------------------------------------------

/** The ids of the items one menu's function writes, deduplicated; null where the menu's entries are written in its mount
 *  (a function the inventory names and the scan cannot find is its own problem, reported by coverage). */
function menuEntries(w: World, n: number): string[] | null {
  const def = MENUS.find((m) => m.n === n)
  if (!def || !def.fn) return null
  const [file, name] = def.fn.split('#')
  const fn = w.scan.get(file)?.functions.find((f) => f.name === name)
  return fn ? [...new Set(fn.entries)] : null
}

/** What to do about the sites of a file the map does not hold: where the element goes, the entry to paste for each site that has a test id, the lines of those that have none. */
function riseHelp(w: World, file: string, sites: readonly Site[]): string {
  const owners = everyFeature(w).filter((f) => f.feature.files.includes(file)).map((f) => f.feature.id)
  const into = owners.length > 0 ? `Add it to ${owners.join(' or ')}.` : `No feature lists ${file}: add a feature (and its layer, if it has none) that lists it, and put the element there.`
  const withId = sites.filter((s) => !s.loose && s.anchors.length > 0)
  const without = sites.filter((s) => s.loose || s.anchors.length === 0)
  const lines: string[] = []
  const stubs = withId.flatMap((s) => s.anchors.map((a) => `line ${s.line}: ${elementStub(s, a, owners[0] ?? '<layer>.<feature>')}`))
  // Every site is named, none cut: the one that is new may be the last in the file, and a list that stops early leaves it out.
  if (stubs.length > 0) lines.push(`Entries to paste (fill the name and each <slot>: an action says what it does, a status or choice lists its states, a hover says what it shows): ${stubs.join(' ; ')}.`)
  if (without.length > 0) lines.push(`${without.length} with no literal test id (give each a data-testid, an attribute and nothing on screen, then map it): ${without.map((s) => `${s.line}:${s.tag}`).join(' ')}.`)
  return [into, ...lines].join(' ')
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
  // Every menu the inventory names a function for has that function in the scan, mapped or not: a renamed or moved
  // function must not switch its menu's items off silently (fn: null, a menu written in its mount, is the one exception).
  for (const def of MENUS) {
    if (def.fn === null) continue
    const [file, name] = def.fn.split('#')
    if (!w.scan.get(file)?.functions.some((f) => f.name === name)) out.push(`menu ${def.n} (${def.name}): the inventory names ${def.fn}, and the scan finds no such function`)
  }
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
  // Every site is on an element, or counted in its file. A count only goes down:
  // when one rises, the new element is mapped, and the judge prints the entry.
  const left = unmappedSites(w)
  for (const [file, n] of Object.entries(w.notYet.elements)) if (n <= 0) out.push(`NOT_YET lists ${file} at ${n}: delete the line`)
  const files = new Set([...left.keys(), ...Object.keys(w.notYet.elements)])
  for (const file of [...files].sort()) {
    const sites = left.get(file) ?? []
    const have = sites.length
    const say = w.notYet.elements[file] ?? 0
    if (!w.scan.has(file)) out.push(`NOT_YET.elements names ${file}, which has no site`)
    else if (have < say && say > 0) out.push(`${file}: ${have} site(s) not on the map, NOT_YET says ${say}, there are ${have}; lower it: set '${file}': ${have}${have === 0 ? ' (or delete the line)' : ''}`)
    else if (have > say) out.push(`${file}: ${have} site(s) not on the map, NOT_YET says ${say}; the count never rises, so map the new element and leave the number. ${riseHelp(w, file, sites)}`)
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
      if (blank(a.chord)) out.push(`${at}: a chord with no keys`)
      else if (!f.files.includes(a.file)) out.push(`${at}: chord file ${a.file} is not one of its feature's files`)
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
        if (key !== null && table && !(key in table)) out.push(`${at}: ${el.says.table} has no key ${key}`)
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

/** Whitespace squeezed to one space, so a line break in the text does not hide a phrase. */
const squeeze = (s: string): string => s.replace(/\s+/g, ' ').trim()
function explainersProblems(w: World, at: string, e: { guide?: readonly string[]; knowledge?: readonly (string | { section: string; starts: string; covers: string })[] }, out: string[]): void {
  for (const g of e.guide ?? []) if (!w.all.guideEntries.includes(g)) out.push(`${at}: guide entry ${g} does not exist`)
  for (const k of e.knowledge ?? []) {
    const section = typeof k === 'string' ? k : k.section
    const body = w.all.knowledge[section]
    if (body === undefined) out.push(`${at}: knowledge section ${section} does not exist`)
    else if (typeof k !== 'string' && blank(k.starts)) out.push(`${at}: a paragraph link of ${section} with no opening words`)
    else if (typeof k !== 'string') {
      const paragraph = body.split(/\n\s*\n/).find((p) => p.trimStart().startsWith(k.starts))
      if (paragraph === undefined) out.push(`${at}: no paragraph of ${section} begins "${k.starts}"`)
      else if (k.covers.trim() === '' || !squeeze(paragraph).includes(squeeze(k.covers))) out.push(`${at}: the paragraph of ${section} that begins "${k.starts}" does not say "${k.covers}"`)
    }
  }
}

// --- rule 4: kinds match the code -------------------------------------------------------------

/** The kinds a site's own code shows (a handler, a title, a role): an element that declares one needs a site that does. */
const SHOWN_BY_SITE: readonly string[] = ['action', 'choice', 'input', 'hover', 'context']
function kinds(w: World): string[] {
  const out: string[] = []
  for (const { feature: f, el } of everyElement(w)) {
    // A menu entry is held by the menu rules: it is drawn by the part that draws every menu, so its own row's id is no site.
    const tid = 'item' in el.anchor ? undefined : testIdOf(el.anchor)
    if (tid !== undefined) {
      const derived = new Set<Kind>()
      let sited = false
      for (const file of f.files) for (const site of w.scan.get(file)?.sites ?? []) if (site.anchors.some((a) => patternTakes(tid, a))) { sited = true; site.kinds.forEach((k) => derived.add(k)) }
      // An id a file only hands on (testId) is drawn by a shared part, in that part's file: what the control does
      // cannot be read where it is named, so the element says it. A title written beside the id is read there: it is
      // the control's hover.
      const beside = sited ? [] : f.files.flatMap((file) => (w.scan.get(file)?.handed ?? []).filter((t) => (tid.endsWith('*') ? t.value.startsWith(tid.slice(0, -1)) : !t.prefix && t.value === tid)))
      const handed = beside.length > 0
      if (beside.some((t) => t.titled) && !(el.kinds as readonly string[]).includes('hover')) out.push(`${el.id}: its call site writes a title beside ${tid} and the element does not carry hover`)
      for (const k of derived) if (!(el.kinds as readonly string[]).includes(k)) out.push(`${el.id}: its site shows the kind ${k} and the element does not carry it`)
      // And the other way: a kind a site can show is declared only where a site shows it. Key and notice are declared and
      // backed otherwise; a status, or a drag, may be one the site cannot show (a mark drawn by a part, a window's edge).
      if (!handed) for (const k of el.kinds) if (SHOWN_BY_SITE.includes(k) && !derived.has(k)) out.push(`${el.id}: the element says ${k} and no site of ${tid} shows it`)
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
    if (k.includes('hover') && blank(el.hover)) out.push(`${el.id}: a hover that says nothing of what it shows`)
    if (k.includes('action')) {
      const words = el.name.replace(/(…|\.\.\.)$/, '').trim().split(/\s+/).filter((x) => x !== '')
      if (!el.name.startsWith('[') && (words.length < 1 || words.length > 3) && !LONG_NAMES.includes(el.id)) out.push(`${el.id}: the action "${el.name}" is ${words.length} words, not one to three`)
    }
    if ((k.includes('status') || k.includes('choice')) && !(el.states?.length)) out.push(`${el.id}: a ${k.includes('status') ? 'status' : 'choice'} that lists no states`)
    for (const [state, key] of Object.entries(el.says?.keys ?? {})) {
      if (key === null) continue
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
      if ('shortcut' in a) for (const [action, bound] of Object.entries(w.all.shortcuts)) if (action !== a.shortcut && norm(bound) === norm(key)) out.push(`${el.id}: its key ${key} is also the shortcut ${action}`)
    }
  }
  // No literal title is empty (a hover that is there and says nothing): the scan marks it on its site.
  for (const [file, s] of w.scan) {
    for (const site of s.sites) if (site.emptyTitle && !site.anchors.some((a) => OWN_HOVER.includes(a.value))) out.push(`${file}: an empty title at line ${site.line}`)
  }
  return out
}

// --- rule 6: what each assistant does ---------------------------------------------------------

/** The most words a line says, by its kind. */
const LINE_WORDS: Readonly<Record<string, number>> = { same: 25, differs: 40, gap: 40 }
/** The fewest words that say something: of a line, and of the reason no assistant matters. */
const LEAST_WORDS = 4
/** The most words of that reason. */
const REASON_WORDS = 40
const wordCount = (s: string): number => s.split(/\s+/).filter((x) => x !== '').length
const inWords = (n: number): string => (n === 1 ? '1 word' : `${n} words`)

/** A source whose words a line may quote: one of a screen or of the shared text it draws, never the map's own
 *  words and never a test's. */
const quotable = (file: string): boolean => /^src\/(renderer|shared)\/[^\\]+\.tsx?$/.test(file) && !file.includes('..')
  && !file.startsWith('src/shared/feature-map/') && !/\/(__tests__|tests)\/|\.(test|spec)\.tsx?$/.test(file)
const PATH_LIKE = /^\S*[/\\]\S*$/
/** The JSX attributes whose value is never on a screen: what a test, a style or React finds an element by. */
const NEVER_SHOWN: ReadonlySet<string> = new Set(['testId', 'data-testid', 'data-ux-id', 'className', 'id', 'key'])

/** The text a source can put on a screen: its string literals, its template text and its JSX text, each on its own.
 *  Read with the parser, so no comment of any shape is among them; the path an import names is not either, and
 *  neither is the value of an attribute in NEVER_SHOWN. */
const shownOf = new Map<string, string>()
function shownText(source: string, file: string): string {
  let text = shownOf.get(source)
  if (text === undefined) {
    const parts: string[] = []
    const unshown = new Set<N>()
    walk(parseSource(source, file), (n: N) => {
      if (n.source) unshown.add(n.source)
      if (n.type === 'CallExpression' && (n.callee.type === 'Import' || n.callee.name === 'require')) for (const a of n.arguments) unshown.add(a)
      if (n.type === 'JSXAttribute' && n.value && NEVER_SHOWN.has(n.name.name)) walk(n.value, (inner: N) => { unshown.add(inner) })
      if (unshown.has(n)) return
      if (n.type === 'StringLiteral') parts.push(n.value)
      else if (n.type === 'TemplateElement') parts.push(n.value.cooked ?? n.value.raw)
      else if (n.type === 'JSXText') parts.push(n.value)
    })
    text = parts.map(squeeze).join('\n')
    shownOf.set(source, text)
  }
  return text
}

/** Why a line's quoted words show nothing of the screen, or null where they do. */
function saysProblem(w: World, says: { words: string; file: string }): string | null {
  const words = squeeze(says.words)
  if (PATH_LIKE.test(words)) return `says quotes "${words}", which is a path and no screen text: quote what the screen shows, or says: null`
  if (wordCount(words) < 2 && (words.match(/[a-z]/gi) ?? []).length < 8) return `says quotes "${words}", too little to show anything: quote two words or eight letters, or says: null`
  if (!quotable(says.file)) return `says names ${says.file}, which is no screen's source: quote a .ts or .tsx file under src/renderer or src/shared, outside the map and the tests`
  const source = w.texts[says.file] ?? readFile(says.file)
  if (source === null) return `says names ${says.file}, which does not exist`
  if (!shownText(source, says.file).includes(words)) return `${says.file} does not hold the words "${says.words}": quote what the screen shows, or says: null`
  return null
}

/** The world, with the assistants the app registers where a mutant gives its own. */
type Registering = World & { registered?: readonly string[] }

function assistants(w: World): string[] {
  const out: string[] = []
  const registered: readonly string[] = (w as Registering).registered ?? PROVIDER_IDS
  for (const { feature: f } of everyFeature(w)) {
    const at = f.id
    const said = f.assistants
    if (!said) {
      out.push(`${at}: nothing says what the assistants do with it: give it assistants, one line for each of ${registered.join(' and ')}, or { none: '<why no assistant matters>' }`)
      continue
    }
    if ('none' in said) {
      if (blank(said.none)) out.push(`${at}: assistants is none with no reason: say why no assistant matters to it`)
      else if (wordCount(said.none) < LEAST_WORDS) out.push(`${at}: assistants is none with a reason of ${inWords(wordCount(said.none))}, under the ${LEAST_WORDS} a reason needs: say why no assistant matters to it`)
      else if (wordCount(said.none) > REASON_WORDS) out.push(`${at}: assistants is none with a reason of ${wordCount(said.none)} words, over the ${REASON_WORDS} a reason may be: shorten it`)
      continue
    }
    for (const id of registered) {
      const own = said.filter((l) => l.assistant === id)
      if (own.length === 0) out.push(`${at}: no line for ${id}: add { assistant: '${id}', kind: 'same', 'differs' or 'gap', what: '<what it does with it>' }`)
      const plain = own.filter((l) => l.kind !== 'gap').length
      if (plain > 1) out.push(`${at}: ${id} has ${plain} same or differs lines: keep one, and say a further fault in a gap line`)
      const issues = own.flatMap((l) => (l.kind === 'gap' ? [l.issue] : []))
      for (const n of new Set(issues.filter((x, i) => issues.indexOf(x) !== i))) out.push(`${at}: ${id} has two gap lines with issue ${n}: say it in one`)
    }
    /** The lines read so far, by their words: only two "same" lines of two assistants read alike. */
    const alike = new Map<string, { assistant: string; kind: string }>()
    for (const line of said) {
      const who = line.assistant
      if (!blank(line.what)) {
        const words = squeeze(line.what).toLowerCase()
        const other = alike.get(words)
        if (other && !(other.kind === 'same' && line.kind === 'same' && other.assistant !== who)) out.push(`${at}: a ${other.assistant} line and a ${who} line say the same words: only two "same" lines may read alike, so say what is different`)
        else alike.set(words, line)
      }
      if (!registered.includes(who)) out.push(`${at}: a line for "${who}", which the app does not register: take it out`)
      const most = LINE_WORDS[line.kind]
      if (most === undefined) out.push(`${at}: the ${who} line is "${line.kind}", which is not same, differs or gap`)
      if (blank(line.what)) out.push(`${at}: the ${who} line says nothing: say what it does with it`)
      else if (wordCount(line.what) < LEAST_WORDS) out.push(`${at}: the ${who} line is ${inWords(wordCount(line.what))}, under the ${LEAST_WORDS} a line needs: say what it does`)
      else if (most !== undefined && wordCount(line.what) > most) out.push(`${at}: the ${who} line is ${wordCount(line.what)} words, over the ${most} of a "${line.kind}" line: shorten it`)
      if (line.kind === 'differs' && line.says !== null) {
        if (!line.says || blank(line.says.words)) out.push(`${at}: the ${who} line: say the words the screen shows and the file that holds them, or says: null`)
        else {
          const problem = saysProblem(w, line.says)
          if (problem !== null) out.push(`${at}: the ${who} line: ${problem}`)
        }
      }
      if (line.kind === 'gap' && !(Number.isInteger(line.issue) && line.issue > 0)) out.push(`${at}: the ${who} gap has issue ${line.issue}: file the public issue that says it and put its number here`)
    }
    if (said.length > 0 && said.every((l) => l.kind === 'gap')) out.push(`${at}: every line is a gap: a feature that no assistant has is not a feature; one line at least is same or differs`)
  }
  return out
}

const RULES = { shape, coverage, links, kinds, consistency, assistants }

// --- the judge, on the real map ------------------------------------------------------------------

const world = loadWorld()
/** The real world as it was read, before any mutant ran: a mutant that reaches it shows as a difference. */
const pristine = structuredClone(world)
const clone = (w: World): World => structuredClone(w)
/** The first element with this id, to change in a clone: the map's own types are readonly. */
function find(w: World, id: string): any {
  const hit = everyElement(w).find((e) => e.el.id === id)
  if (!hit) throw new Error(`no element ${id}`)
  return hit.el as any
}
const feature = (w: World, id: string): any => everyFeature(w).find((f) => f.feature.id === id)!.feature as any

describe('what the app imports from the map', () => {
  // layers.ts and writers.ts are the two files the app's code may import; the rest is the judge's and the page's.
  it('is two files and no other', () => {
    const src = join(__dirname, '..', '..', '..', 'src')
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))
    const imports = files(src)
      .map((file) => [relative(src, file).split(sep).join('/'), readFileSync(file, 'utf8')] as const)
      .filter(([at]) => !at.startsWith('shared/feature-map/'))
      .flatMap(([at, text]) => [...text.matchAll(/(?:from|import\()\s*'[^']*feature-map(?:\/([^'/]*))?'/g)].map((m) => ({ at, file: m[1] ?? 'index' })))
    expect(imports.filter((i) => i.file !== 'layers' && i.file !== 'writers')).toEqual([])
    expect(imports.filter((i) => i.file === 'writers').map((i) => i.at)).toEqual(['main/debug-logger.ts'])
  })
})

describe('the feature map holds on the real map', () => {
  it('the judge reads the app (a broken read cannot pass empty)', () => {
    expect(world.scan.size).toBeGreaterThan(250)
    expect(world.all.settings.length).toBeGreaterThan(60)
    expect(world.all.pages).toContain('sessions')
    expect(world.all.guideEntries.length).toBeGreaterThanOrEqual(32)
    expect(world.all.tips.length).toBeGreaterThan(100)
    expect(world.all.usageIds.length).toBeGreaterThan(20)
    expect(world.all.menus.length).toBeGreaterThanOrEqual(45)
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

  it('rule 6: every feature says what each registered assistant does with it, in few words, with the screen\'s own words where it differs and an issue where it has a gap', () => {
    expect(assistants(world)).toEqual([])
  })

  it('the session tab and More tabs are explained by the sidebar paragraph that says what the strip does, not the toast or the pages paragraph', () => {
    const sidebar = { section: 'sessions', starts: 'The sidebar. Saved and Running are one switch' }
    for (const id of ['tab-strip.session-tab', 'tab-strip.more-tabs']) {
      const links = feature(world, id).knowledge as Array<{ section: string; starts: string }>
      expect(links.map((k) => `${k.section}: ${k.starts}`), id).toEqual([`${sidebar.section}: ${sidebar.starts}`])
    }
    // The toast paragraph explains the needs-you mark's notices, and that mark only.
    expect(find(world, 'tab-strip.session-tab.needs-you-mark').explainedBy.knowledge.map((k: any) => k.starts)).toEqual(["A tab's notices rise as a toast"])
  })

  it('a help topic is linked from the part it explains, in words that name the part', () => {
    /** The words a part's link to a topic says it covers: a feature's own link, or an element's. */
    const covers = (id: string, section: string): string => {
      const whole = everyFeature(world).some((f) => f.feature.id === id)
      const links: any[] = (whole ? feature(world, id).knowledge : find(world, id).explainedBy?.knowledge) ?? []
      return links.find((k) => k.section === section)?.covers ?? ''
    }
    expect(covers('sidebar.lists.session-menu.watchdog', 'session-watchdog')).toContain('Watchdog')
    expect(covers('status-strip.limits', 'statusline')).toContain('weekly rate limits')
    expect(covers('app.name', 'names')).toContain('It was called')
    expect(covers('accounts.page', 'codex')).toContain('Accounts page')
    expect(covers('app.minute', 'troubleshooting')).toContain('App log')
    expect(covers('command-row.snap', 'draw')).toContain('Snap screenshot')
    expect(covers('setup.frame', 'first-run')).toContain('Back')
    // The Overview says what the whole app is: it explains no one part.
    expect(JSON.stringify(feature(world, 'sidebar.lists').knowledge)).not.toContain('overview')
  })

  it('the session tab lists the states its code draws: in front, and stepped back while asleep or ended, in the card table\'s words', () => {
    const tab = find(world, 'tab-strip.session-tab.tab')
    expect(tab.states).toEqual(['open', 'sleeping', 'ended'])
    expect(tab.says).toEqual({ table: 'src/renderer/components/sidebar/Badges.tsx#CARD_STATE_SAY', keys: { open: null, sleeping: 'sleeping', ended: 'ended' } })
    expect(world.vocabulary.sleeping.word).toBe(world.tables['src/renderer/components/sidebar/Badges.tsx#CARD_STATE_SAY'].sleeping)
    expect(world.vocabulary.ended.word).toBe(world.tables['src/renderer/components/sidebar/Badges.tsx#CARD_STATE_SAY'].ended)
  })

  it('every tip that explains the tab strip is on the strip: the tab\'s name is the session tab\'s', () => {
    const byId = new Map(world.all.tips.map((t) => [t.id, t.map]))
    expect(byId.get('tip.session-name')).toBe('tab-strip.session-tab')
    expect(byId.get('tip.pages-as-tabs')).toBe('tab-strip.page-tab')
  })

  it('what the map is made of is the nine kinds and four places', () => {
    expect(KINDS).toHaveLength(9)
    expect(PLACES).toHaveLength(4)
  })
})

// --- the mutants ---------------------------------------------------------------------------------

/** says: every piece must be in what the rule prints; notSays: none may be. */
type Mutant = { name: string; rule: keyof typeof RULES; mutate: (w: World) => void; says: string | readonly string[]; notSays?: readonly string[] }
/** A screen file the real renderer does not have, with n loose sites, and NOT_YET saying how many. */
const FIXTURE = 'src/renderer/components/FixtureScreen.tsx'
const counted = (w: World, sites: number, says: number): void => {
  w.scan.set(FIXTURE, { sites: Array.from({ length: sites }, (_, i) => site(FIXTURE, 10 + i)), testIds: [], handed: [], functions: [] })
  w.notYet = { elements: { ...w.notYet.elements, [FIXTURE]: says } }
}
/** The same screen file, with n sites that each have a test id of their own (fixture-id-0 ...), and NOT_YET saying how many. */
const countedWithIds = (w: World, sites: number, says: number): void => {
  w.scan.set(FIXTURE, { sites: Array.from({ length: sites }, (_, i) => site(FIXTURE, 10 + i, { anchors: [{ value: `fixture-id-${i}`, prefix: false }], loose: false })), testIds: [], handed: [], functions: [] })
  w.notYet = { elements: { ...w.notYet.elements, [FIXTURE]: says } }
}
const site = (file: string, line: number, extra: Partial<Site> = {}): Site => ({ file, line, tag: 'button', part: false, anchors: [], loose: true, kinds: ['action'], emptyTitle: false, ...extra })

/** The entry the judge prints for a new site of the session tab, pasted into the map as it stands: nothing filled in. */
const pasted = (w: World, kinds: Site['kinds']): void => {
  const s = site('src/renderer/components/TabBar.tsx', 9010, { anchors: [{ value: 'tab-new-thing', prefix: false }], loose: false, kinds })
  feature(w, 'tab-strip.session-tab').elements.push(stubOf(s, s.anchors[0], 'tab-strip.session-tab'))
}

/** A feature's line of one assistant (of one kind, where given): by what it is, so a line added beside it moves no mutant. */
const lineOf = (w: World, id: string, assistant: string, kind?: string): any => feature(w, id).assistants.find((l: any) => l.assistant === assistant && (kind === undefined || l.kind === kind))

/** settings.terminal's Codex line quoting `words` from a screen file that holds `source` instead of what it holds. */
const quoting = (w: World, words: string, source: string): void => {
  const says = lineOf(w, 'settings.terminal', 'codex').says
  says.words = words
  w.texts[says.file] = source
}

const MUTANTS: Mutant[] = [
  { name: 'a feature naming a setting that does not exist', rule: 'links', says: 'is not an AppSettings key', mutate: (w) => { find(w, 'tab-strip.session-tab.extra-args-mark').when = { setting: ['noSuchSetting'] } } },
  { name: 'a tip naming a map node that does not exist', rule: 'links', says: 'its map node tab-strip.nothing does not exist', mutate: (w) => { w.all.tips.push({ id: 'tip.mutant', map: 'tab-strip.nothing' }) } },
  { name: 'a mapped part taken off the map (a menu one more than its ceiling)', rule: 'coverage', says: 'menus: 34 not on the map, the ceiling is 33', mutate: (w) => { find(w, 'tab-strip.session-tab.menu').anchor = { testid: 'tab-menu' } } },
  { name: 'a feature linked to a paragraph that never says what it draws (More tabs on the pages paragraph)', rule: 'links', says: 'tab-strip.more-tabs: the paragraph of pages that begins "A page from the left rail opens in the page tab" does not say "counts the tabs out of sight"', mutate: (w) => { feature(w, 'tab-strip.more-tabs').knowledge = [{ section: 'pages', starts: 'A page from the left rail opens in the page tab', covers: 'counts the tabs out of sight' }] } },
  { name: 'a paragraph whose words no longer say what its link covers', rule: 'links', says: 'tab-strip.session-tab: the paragraph of sessions that begins "The sidebar. Saved and Running are one switch" does not say "a tab that needs you lights', mutate: (w) => { w.all.knowledge.sessions = w.all.knowledge.sessions.replace('a tab that needs you lights in its own colour', 'a tab that needs you is marked') } },
  { name: 'a paragraph link that covers no words (an empty phrase is in every paragraph)', rule: 'links', says: 'tab-strip.more-tabs: the paragraph of sessions that begins "The sidebar. Saved and Running are one switch" does not say ""', mutate: (w) => { feature(w, 'tab-strip.more-tabs').knowledge[0].covers = '' } },
  { name: 'a paragraph link with no opening words (it would match any paragraph)', rule: 'links', says: 'tab-strip.more-tabs: a paragraph link of sessions with no opening words', mutate: (w) => { feature(w, 'tab-strip.more-tabs').knowledge[0].starts = '' } },
  { name: 'a chord with no keys', rule: 'links', says: 'tab-strip.tab-keys.jump-to-tab: a chord with no keys', mutate: (w) => { find(w, 'tab-strip.tab-keys.jump-to-tab').anchor.chord = '' } },
  { name: 'a paragraph link whose opening words are no longer in its section', rule: 'links', says: 'no paragraph of pages begins "A page from the left rail opens in the page tab"', mutate: (w) => { w.all.knowledge.pages = 'A page opens somewhere else.' } },
  { name: 'a menu number on two features', rule: 'coverage', says: 'menu 10 is on 2 nodes', mutate: (w) => { find(w, 'tab-strip.more-tabs.menu').anchor = { menu: 10, testid: 'tab-over-menu' } } },
  { name: 'a title on a site whose element has no hover kind', rule: 'kinds', says: 'its site shows the kind hover', mutate: (w) => { find(w, 'tab-strip.session-tab.tab').kinds = ['action', 'context'] } },
  { name: 'a right-click taken off the session tab while its element still says context', rule: 'kinds', says: 'tab-strip.session-tab.tab: the element says context and no site of session-tab shows it', mutate: (w) => { for (const s of w.scan.get('src/renderer/components/TabBar.tsx')!.sites) if (s.anchors.some((a) => a.value === 'session-tab')) s.kinds = s.kinds.filter((k) => k !== 'context') } },
  { name: 'a title taken off the close button while its element still says hover', rule: 'kinds', says: 'tab-strip.session-tab.close: the element says hover and no site of session-tab-close shows it', mutate: (w) => { for (const s of w.scan.get('src/renderer/components/TabBar.tsx')!.sites) if (s.anchors.some((a) => a.value === 'session-tab-close')) s.kinds = s.kinds.filter((k) => k !== 'hover') } },
  { name: 'an action on an element whose site is only a status mark', rule: 'kinds', says: 'tab-strip.session-tab.alert-mark: the element says action and no site of tab-alert-mark shows it', mutate: (w) => { find(w, 'tab-strip.session-tab.alert-mark').kinds = ['status', 'hover', 'action'] } },
  { name: 'a context menu on a site whose element has no context kind', rule: 'kinds', says: 'its site shows the kind context', mutate: (w) => { find(w, 'tab-strip.page-tab.tab').kinds = ['action', 'hover'] } },
  { name: 'a status element with no states', rule: 'consistency', says: 'a status that lists no states', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').states = [] } },
  { name: 'an element that says choice and no site of its test id shows one', rule: 'kinds', says: 'tab-strip.session-tab.lamp: the element says choice and no site of tab-lamp shows it', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').kinds = ['status', 'choice'] } },
  { name: 'an element that says input and no site of its test id shows one', rule: 'kinds', says: 'tab-strip.session-tab.lamp: the element says input and no site of tab-lamp shows it', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').kinds = ['status', 'input'] } },
  { name: 'a hover element that says nothing of what it shows', rule: 'consistency', says: 'a hover that says nothing', mutate: (w) => { find(w, 'tab-strip.session-tab.close').hover = ' ' } },
  { name: 'a word table whose word differs from its vocabulary word', rule: 'consistency', says: 'the vocabulary\'s word is "needs you"', mutate: (w) => { w.tables['src/renderer/lib/tab-toast-words.ts#TOAST_WORDS'] = { ...w.tables['src/renderer/lib/tab-toast-words.ts#TOAST_WORDS'], needsYou: 'Waiting for you' } } },
  { name: 'a vocabulary word listed twice', rule: 'consistency', says: 'the vocabulary lists the word "error"', mutate: (w) => { (w.vocabulary as any)['failed'] = { word: 'Error', means: 'the same word again' } } },
  { name: 'an action named in four words', rule: 'consistency', says: 'is 4 words, not one to three', mutate: (w) => { find(w, 'tab-strip.page-tab.menu.pin').name = 'Keep it as tab' } },
  { name: 'two key elements with one key in a layer', rule: 'consistency', says: 'share the key', mutate: (w) => { find(w, 'tab-strip.tab-keys.jump-to-tab').anchor = { chord: 'Ctrl+W', file: 'src/renderer/hooks/useKeyboardShortcuts.ts' } } },
  { name: 'another action given the key a mapped shortcut holds', rule: 'consistency', says: 'tab-strip.tab-keys.next-tab: its key Ctrl+Tab is also the shortcut toggleSidebar', mutate: (w) => { w.all.shortcuts = { ...w.all.shortcuts, toggleSidebar: 'Ctrl+Tab' } } },
  { name: 'a shortcut anchor and another mapped shortcut on one key', rule: 'consistency', says: 'tab-strip.tab-keys.next-tab: its key Ctrl+Shift+Tab is also the shortcut prevSession', mutate: (w) => { w.all.shortcuts = { ...w.all.shortcuts, nextSession: 'Ctrl+Shift+Tab' } } },
  { name: 'a chord that is another action\'s shortcut', rule: 'consistency', says: 'is also the shortcut', mutate: (w) => { find(w, 'tab-strip.tab-keys.jump-to-tab').anchor = { chord: 'Ctrl+Tab', file: 'src/renderer/hooks/useKeyboardShortcuts.ts' } } },
  { name: 'a file whose count of unmapped sites rises (a site with no test id appears)', rule: 'coverage', says: 'src/renderer/components/TabBar.tsx: 1 site(s) not on the map, NOT_YET says 0', mutate: (w) => { w.scan.get('src/renderer/components/TabBar.tsx')!.sites.push({ file: 'src/renderer/components/TabBar.tsx', line: 1, tag: 'button', part: false, anchors: [], loose: true, kinds: ['action'], emptyTitle: false }) } },
  { name: 'an element taken off the map while its site stays on screen', rule: 'coverage', says: 'src/renderer/components/TabBar.tsx: 1 site(s) not on the map, NOT_YET says 0', mutate: (w) => { feature(w, 'tab-strip.session-tab').elements = feature(w, 'tab-strip.session-tab').elements.filter((e: any) => e.id !== 'tab-strip.session-tab.close') } },
  { name: 'a site whose title is an empty literal', rule: 'consistency', says: 'src/renderer/components/TabBar.tsx: an empty title', mutate: (w) => { w.scan.get('src/renderer/components/TabBar.tsx')!.sites[0].emptyTitle = true } },
  {
    name: 'a new button with a test id in a fully mapped file: the count never rises, and the element to paste is printed',
    rule: 'coverage',
    says: ['src/renderer/components/TabBar.tsx: 1 site(s) not on the map, NOT_YET says 0', 'the count never rises', "tab-strip.session-tab", "anchor: { testid: 'tab-new-thing' }", "kinds: ['action', 'hover'], does: '<what it does>', hover: '<what it shows>' }", 'an action says what it does'],
    notSays: ["set 'src/renderer/components/TabBar.tsx': 1"],
    mutate: (w) => { w.scan.get('src/renderer/components/TabBar.tsx')!.sites.push(site('src/renderer/components/TabBar.tsx', 9001, { anchors: [{ value: 'tab-new-thing', prefix: false }], loose: false, kinds: ['action', 'hover'] })) },
  },
  {
    name: 'a new status mark with a test id prefix: the stub names the states to list',
    rule: 'coverage',
    says: ["anchor: { testid: 'tab-new-mark-*' }", "kinds: ['status']", 'states: [', 'tab-strip.more-tabs'],
    notSays: ["does: '"],
    mutate: (w) => { w.scan.get('src/renderer/components/TabBar.tsx')!.sites.push(site('src/renderer/components/TabBar.tsx', 9002, { tag: 'span', anchors: [{ value: 'tab-new-mark-', prefix: true }], loose: false, kinds: ['status'] })) },
  },
  {
    name: 'the entry the judge prints for a new button, pasted unedited: its name and what it does are slots, not words',
    rule: 'shape',
    says: ['tab-strip.session-tab.tab-new-thing: no name', 'tab-strip.session-tab.tab-new-thing: an action that says nothing of what it does'],
    mutate: (w) => pasted(w, ['action', 'hover']),
  },
  {
    name: 'the entry the judge prints for a new button, pasted unedited: its hover is a slot, not words',
    rule: 'consistency',
    says: 'tab-strip.session-tab.tab-new-thing: a hover that says nothing of what it shows',
    mutate: (w) => pasted(w, ['action', 'hover']),
  },
  { name: 'the entry the judge prints for a new status, pasted unedited: its state is a slot, not one of the vocabulary', rule: 'links', says: 'tab-strip.session-tab.tab-new-thing: state <state> is not in the vocabulary', mutate: (w) => pasted(w, ['status']) },
  { name: 'a layer whose words for where it is on screen are a slot', rule: 'shape', says: 'tab-strip: no words for where it is on screen', mutate: (w) => { (w.map[0] as any).where = '<where it is on screen>' } },
  { name: 'a state of the vocabulary whose meaning is a slot', rule: 'shape', says: 'state open: says nothing of what it means', mutate: (w) => { (w.vocabulary as any).open = { word: 'open', means: '<what it means>' } } },
  {
    name: 'a new button with no test id in a file still counted: the count never rises, every site of the file is listed, and a test id is asked for',
    rule: 'coverage',
    says: [`${FIXTURE}: 4 site(s) not on the map, NOT_YET says 3`, 'the count never rises', '9003:button', 'data-testid'],
    notSays: [`set '${FIXTURE}': 4`],
    mutate: (w) => { counted(w, 3, 3); w.scan.get(FIXTURE)!.sites.push(site(FIXTURE, 9003)) },
  },
  {
    name: 'a new button with a test id after twelve others in a counted file: every entry is printed, the new one last, and none is left as "and N more"',
    rule: 'coverage',
    says: [`${FIXTURE}: 13 site(s) not on the map, NOT_YET says 12`, "anchor: { testid: 'fixture-id-0' }", "anchor: { testid: 'fixture-id-11' }", "anchor: { testid: 'fixture-new-last' }"],
    notSays: [' more'],
    mutate: (w) => { countedWithIds(w, 12, 12); w.scan.get(FIXTURE)!.sites.push(site(FIXTURE, 9004, { anchors: [{ value: 'fixture-new-last', prefix: false }], loose: false })) },
  },
  {
    name: 'a new button with no test id after forty-five others in a counted file: every line is listed, the new one last, and the list is not cut',
    rule: 'coverage',
    says: [`${FIXTURE}: 46 site(s) not on the map, NOT_YET says 45`, '10:button', '54:button', '9005:button'],
    notSays: ['...', ' more'],
    mutate: (w) => { counted(w, 45, 45); w.scan.get(FIXTURE)!.sites.push(site(FIXTURE, 9005)) },
  },
  {
    name: 'a count that falls: it is lowered to what the scan finds',
    rule: 'coverage',
    says: [`NOT_YET says 3, there are 2; lower it: set '${FIXTURE}': 2`],
    mutate: (w) => { counted(w, 2, 3) },
  },
  {
    name: 'a NOT_YET row of 0',
    rule: 'coverage',
    says: ['NOT_YET lists src/renderer/components/TabBar.tsx at 0: delete the line'],
    mutate: (w) => { w.notYet = { elements: { ...w.notYet.elements, 'src/renderer/components/TabBar.tsx': 0 } } },
  },
  { name: 'a NOT_YET count for a file that has no site', rule: 'coverage', says: 'which has no site', mutate: (w) => { w.notYet = { elements: { ...w.notYet.elements, 'src/renderer/components/NoSuchScreen.tsx': 2 } } } },
  { name: 'an anchor test id that no source carries', rule: 'links', says: 'no source carries the test id no-such-test-id', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').anchor = { testid: 'no-such-test-id' } } },
  { name: 'an anchor test id that is written in another feature\'s file', rule: 'links', says: 'which is not one of its feature\'s files', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').anchor = { testid: 'services-panel-menu' } } },
  { name: 'an opens that names no node', rule: 'links', says: 'which is no node', mutate: (w) => { find(w, 'tab-strip.session-tab.tab').opens = 'tab-strip.session-tab.nothing' } },
  { name: 'a place outside its list', rule: 'links', says: 'is not in the list', mutate: (w) => { find(w, 'tab-strip.session-tab.extra-args-mark').when = { place: ['the-moon'] } } },
  { name: 'a test id prefix that matches two elements', rule: 'links', says: 'both claim the test id', mutate: (w) => { find(w, 'tab-strip.more-tabs.count').anchor = { testid: 'tab-over*' } } },
  { name: 'a state of an element that its table says nothing of', rule: 'links', says: 'tab-strip.more-tabs.count: its table says no word for error', mutate: (w) => { delete find(w, 'tab-strip.more-tabs.count').says.keys.error } },
  { name: 'a word of the card table that differs from the vocabulary for asleep', rule: 'consistency', says: 'says "napping" for sleeping, the vocabulary\'s word is "sleeping"', mutate: (w) => { w.tables['src/renderer/components/sidebar/Badges.tsx#CARD_STATE_SAY'] = { ...w.tables['src/renderer/components/sidebar/Badges.tsx#CARD_STATE_SAY'], sleeping: 'napping' } } },
  { name: 'a state that is not in the vocabulary', rule: 'links', says: 'is not in the vocabulary', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').states = ['glowing'] } },
  { name: 'a call to an IPC key that does not exist', rule: 'links', says: 'which is no IPC key', mutate: (w) => { find(w, 'tab-strip.session-tab.close').calls = ['NO_SUCH_CHANNEL'] } },
  { name: 'a key element that names no shortcut', rule: 'kinds', says: 'a key with no shortcut behind it', mutate: (w) => { find(w, 'tab-strip.session-tab.rename').kinds = ['input', 'key']; find(w, 'tab-strip.session-tab.rename').keys = [] } },
  { name: 'a menu with an item its function does not write', rule: 'coverage', says: 'the map has the item "pin-everything" and its function writes none', mutate: (w) => { find(w, 'tab-strip.page-tab.menu').items.push({ id: 'tab-strip.page-tab.menu.pin-everything', name: 'Pin all', anchor: { menu: 43, item: 'pin-everything' }, kinds: ['action'] }) } },
  { name: 'a menu function renamed while the inventory still names it (its items are no longer read)', rule: 'coverage', says: 'menu 10 (Tab): the inventory names src/renderer/components/TabBar.tsx#tabMenu, and the scan finds no such function', mutate: (w) => { w.scan.get('src/renderer/components/TabBar.tsx')!.functions.find((f) => f.name === 'tabMenu')!.name = 'tabMenuItems' } },
  { name: 'a menu function that is in another file than the inventory says', rule: 'coverage', says: 'menu 11 (More tabs): the inventory names src/renderer/components/TabBar.tsx#overTabsMenu, and the scan finds no such function', mutate: (w) => { w.scan.get('src/renderer/components/TabBar.tsx')!.functions = w.scan.get('src/renderer/components/TabBar.tsx')!.functions.filter((f) => f.name !== 'overTabsMenu') } },
  { name: 'a menu that misses an item its function writes', rule: 'coverage', says: 'its function writes the item "close" and the map has none', mutate: (w) => { find(w, 'tab-strip.page-tab.menu').items.pop() } },
  { name: 'a layer with no name', rule: 'shape', says: 'tab-strip: no name', mutate: (w) => { (w.map[0] as any).name = ' ' } },
  { name: 'a layer that says nothing of where it is on screen', rule: 'shape', says: 'tab-strip: no words for where it is on screen', mutate: (w) => { (w.map[0] as any).where = '' } },
  { name: 'a feature with no name', rule: 'shape', says: 'tab-strip.session-tab: no name', mutate: (w) => { feature(w, 'tab-strip.session-tab').name = '' } },
  { name: 'an element with no name', rule: 'shape', says: 'tab-strip.session-tab.lamp: no name', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').name = '' } },
  { name: 'an action that says nothing of what it does', rule: 'shape', says: 'tab-strip.page-tab.close: an action that says nothing of what it does', mutate: (w) => { delete find(w, 'tab-strip.page-tab.close').does } },
  { name: 'a menu item that says nothing of what it does', rule: 'shape', says: 'tab-strip.page-tab.menu.pin: an action that says nothing of what it does', mutate: (w) => { find(w, 'tab-strip.page-tab.menu.pin').does = ' ' } },
  { name: 'a status whose does says nothing (a does that is there is not blank, whatever the kind)', rule: 'shape', says: 'tab-strip.session-tab.lamp: a "does" with nothing in it', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').does = ' ' } },
  { name: 'a state of the vocabulary that says nothing of what it means', rule: 'shape', says: 'state open: says nothing of what it means', mutate: (w) => { (w.vocabulary as any).open = { word: 'open', means: '' } } },
  { name: 'an action named with no word', rule: 'consistency', says: 'tab-strip.page-tab.close: the action "" is 0 words, not one to three', mutate: (w) => { find(w, 'tab-strip.page-tab.close').name = '' } },
  { name: 'a duplicate id', rule: 'shape', says: 'listed twice', mutate: (w) => { find(w, 'tab-strip.page-tab.close').id = 'tab-strip.page-tab.tab' } },
  { name: 'an element with no kind and no items', rule: 'shape', says: 'no kind, and no items to hold', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').kinds = [] } },
  { name: 'a kind outside the nine', rule: 'shape', says: 'is not one of the nine kinds', mutate: (w) => { find(w, 'tab-strip.session-tab.lamp').kinds = ['glow'] } },
  { name: 'a feature with a file that does not exist', rule: 'shape', says: 'does not exist', mutate: (w) => { feature(w, 'tab-strip.more-tabs').files.push('src/renderer/components/NoSuchFile.tsx'); w.texts['src/renderer/components/NoSuchFile.tsx'] = null } },
  { name: 'an id not nested under its feature', rule: 'shape', says: 'not nested under', mutate: (w) => { find(w, 'tab-strip.more-tabs.count').id = 'tab-strip.session-tab.count' } },
  // Rule 6: what each assistant does.
  { name: 'a feature that says nothing of the assistants', rule: 'assistants', says: 'tab-strip.session-tab: nothing says what the assistants do with it', mutate: (w) => { delete feature(w, 'tab-strip.session-tab').assistants } },
  { name: 'a feature with no line for an assistant the app registers', rule: 'assistants', says: 'tab-strip.session-tab: no line for codex', mutate: (w) => { const f = feature(w, 'tab-strip.session-tab'); f.assistants = f.assistants.filter((l: any) => l.assistant !== 'codex') } },
  { name: 'a further assistant the app registers, with no lines yet', rule: 'assistants', says: ['tab-strip.session-tab: no line for made-up', 'settings.terminal: no line for made-up'], notSays: ['tab-strip.page-tab'], mutate: (w) => { (w as Registering).registered = [...PROVIDER_IDS, 'made-up'] } },
  { name: 'a line for an assistant the app does not register', rule: 'assistants', says: 'tab-strip.session-tab: a line for "made-up", which the app does not register', mutate: (w) => { feature(w, 'tab-strip.session-tab').assistants.push({ assistant: 'made-up', kind: 'same', what: 'It does the same.' }) } },
  { name: 'two lines of one assistant that are not gaps', rule: 'assistants', says: 'tab-strip.session-tab: claude has 2 same or differs lines', mutate: (w) => { feature(w, 'tab-strip.session-tab').assistants.push({ assistant: 'claude', kind: 'differs', what: 'Something else of its own.', says: null }) } },
  { name: 'two gap lines of one assistant with one issue', rule: 'assistants', says: 'tab-strip.more-tabs: claude has two gap lines with issue 886', mutate: (w) => { feature(w, 'tab-strip.more-tabs').assistants.push({ ...lineOf(w, 'tab-strip.more-tabs', 'claude', 'gap'), what: 'The same fault said again.' }) } },
  { name: 'no assistant matters, and no reason', rule: 'assistants', says: 'tab-strip.page-tab: assistants is none with no reason', mutate: (w) => { feature(w, 'tab-strip.page-tab').assistants = { none: ' ' } } },
  { name: 'a line of a kind outside the three', rule: 'assistants', says: 'tab-strip.session-tab: the claude line is "partly", which is not same, differs or gap', mutate: (w) => { lineOf(w, 'tab-strip.session-tab', 'claude').kind = 'partly' } },
  { name: 'a line that says nothing', rule: 'assistants', says: 'tab-strip.session-tab: the claude line says nothing', mutate: (w) => { lineOf(w, 'tab-strip.session-tab', 'claude').what = ' ' } },
  { name: 'a "same" line over 25 words', rule: 'assistants', says: 'tab-strip.session-tab: the claude line is 26 words, over the 25 of a "same" line', mutate: (w) => { lineOf(w, 'tab-strip.session-tab', 'claude', 'same').what = 'word '.repeat(26) } },
  { name: 'a "differs" line over 40 words', rule: 'assistants', says: 'settings.terminal: the codex line is 41 words, over the 40 of a "differs" line', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex', 'differs').what = 'word '.repeat(41) } },
  { name: 'a "gap" line over 40 words', rule: 'assistants', says: 'tab-strip.more-tabs: the claude line is 41 words, over the 40 of a "gap" line', mutate: (w) => { lineOf(w, 'tab-strip.more-tabs', 'claude', 'gap').what = 'word '.repeat(41) } },
  { name: 'screen words that the file does not hold', rule: 'assistants', says: 'does not hold the words "words that no screen shows"', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex').says.words = 'words that no screen shows' } },
  { name: 'screen words that stand only in a comment of the file', rule: 'assistants', says: 'does not hold the words "Codex has no launch flag for Plan mode"', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex').says.words = 'Codex has no launch flag for Plan mode' } },
  { name: 'screen words in a file that does not exist', rule: 'assistants', says: 'settings.terminal: the codex line: says names src/renderer/components/NoSuchFile.tsx, which does not exist', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex').says.file = 'src/renderer/components/NoSuchFile.tsx' } },
  { name: 'a "differs" line that neither quotes the screen nor says it says nothing', rule: 'assistants', says: 'settings.terminal: the codex line: say the words the screen shows', mutate: (w) => { delete lineOf(w, 'settings.terminal', 'codex').says } },
  { name: 'a gap with no issue', rule: 'assistants', says: 'tab-strip.more-tabs: the claude gap has issue 0', mutate: (w) => { lineOf(w, 'tab-strip.more-tabs', 'claude', 'gap').issue = 0 } },
  { name: 'a gap whose issue is no whole number', rule: 'assistants', says: 'tab-strip.more-tabs: the claude gap has issue 1.5', mutate: (w) => { lineOf(w, 'tab-strip.more-tabs', 'claude', 'gap').issue = 1.5 } },
  { name: 'a feature that every assistant has a gap in', rule: 'assistants', says: 'tab-strip.session-tab: every line is a gap', mutate: (w) => { for (const line of feature(w, 'tab-strip.session-tab').assistants) { line.kind = 'gap'; line.issue = 1 } } },
  { name: 'assistants that are null', rule: 'assistants', says: 'tab-strip.session-tab: nothing says what the assistants do with it', mutate: (w) => { feature(w, 'tab-strip.session-tab').assistants = null } },
  { name: 'no assistant matters, for a reason of one word', rule: 'assistants', says: 'tab-strip.page-tab: assistants is none with a reason of 1 word, under the 4', mutate: (w) => { feature(w, 'tab-strip.page-tab').assistants = { none: 'n/a' } } },
  { name: 'no assistant matters, for a reason of 41 words', rule: 'assistants', says: 'tab-strip.page-tab: assistants is none with a reason of 41 words, over the 40', mutate: (w) => { feature(w, 'tab-strip.page-tab').assistants = { none: 'word '.repeat(41) } } },
  { name: 'a line of one word', rule: 'assistants', says: 'tab-strip.session-tab: the claude line is 1 word, under the 4', mutate: (w) => { lineOf(w, 'tab-strip.session-tab', 'claude').what = 'Same.' } },
  { name: 'the same words for a "same" line and a "differs" line', rule: 'assistants', says: 'settings.terminal: a claude line and a codex line say the same words', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex', 'differs').what = lineOf(w, 'settings.terminal', 'claude', 'same').what } },
  { name: 'the same words for a line and a gap of one assistant', rule: 'assistants', says: 'tab-strip.more-tabs: a claude line and a claude line say the same words', mutate: (w) => { lineOf(w, 'tab-strip.more-tabs', 'claude', 'gap').what = lineOf(w, 'tab-strip.more-tabs', 'claude', 'same').what } },
  { name: 'screen words of one short word', rule: 'assistants', says: 'says quotes "Plan", too little to show anything', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex').says.words = 'Plan' } },
  { name: 'screen words that are a test id of the file', rule: 'assistants', says: 'does not hold the words "strip-mode-note"', mutate: (w) => { const says = lineOf(w, 'settings.terminal', 'codex').says; says.words = 'strip-mode-note'; says.file = 'src/renderer/components/strip/ModeControl.tsx' } },
  { name: 'screen words that are a path', rule: 'assistants', says: 'says quotes "../components/SettingsPage", which is a path', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex').says.words = '../components/SettingsPage' } },
  { name: 'screen words that are the name an import names', rule: 'assistants', says: 'does not hold the words "a-module-of-some-name"', mutate: (w) => { quoting(w, 'a-module-of-some-name', "import x from 'a-module-of-some-name'\nexport const y = x\n") } },
  { name: 'screen words that stand only in a comment at the end of a line', rule: 'assistants', says: 'does not hold the words "words only a comment holds"', mutate: (w) => { quoting(w, 'words only a comment holds', "export const a = 'x' // words only a comment holds\n") } },
  { name: 'screen words that stand only in a block comment with no stars', rule: 'assistants', says: 'does not hold the words "words only a comment holds"', mutate: (w) => { quoting(w, 'words only a comment holds', "/*\n words only a comment holds\n*/\nexport const a = 1\n") } },
  { name: 'screen words quoted from the map itself', rule: 'assistants', says: 'says names src/shared/feature-map/strip.ts, which is no screen\'s source', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex').says.file = 'src/shared/feature-map/strip.ts' } },
  { name: 'screen words quoted from a test', rule: 'assistants', says: 'says names tests/unit/architecture/feature-map.test.ts, which is no screen\'s source', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex').says.file = 'tests/unit/architecture/feature-map.test.ts' } },
  { name: 'screen words from a path that leaves the source folders', rule: 'assistants', says: 'which is no screen\'s source', mutate: (w) => { lineOf(w, 'settings.terminal', 'codex').says.file = 'src/renderer/../../tests/unit/architecture/feature-map.test.ts' } },
]

describe('what the judge cannot read at a call site', () => {
  const TAB = 'src/renderer/components/TabBar.tsx'
  /** An element on the session tab, with its file's scan holding the id as given. */
  const added = (w: World, anchor: Anchor, kinds: readonly Kind[], handed: boolean, titled = false): string[] => {
    const id = 'testid' in anchor ? anchor.testid! : ''
    const scan = w.scan.get(TAB)!
    scan.testIds.push({ value: id, prefix: false })
    if (handed) scan.handed.push({ value: id, prefix: false, titled })
    feature(w, 'tab-strip.session-tab').elements.push({ id: 'tab-strip.session-tab.given', name: 'Given', anchor, kinds, does: 'Does it' })
    return kinds_(w).filter((line) => line.startsWith('tab-strip.session-tab.given'))
  }
  const kinds_ = (w: World): string[] => RULES.kinds(w)

  it('an id a file hands on to a shared part (testId) is drawn there, so what it does is the element\'s to say', () => {
    expect(added(clone(world), { testid: 'tab-given' }, ['action'], true)).toEqual([])
  })

  it('a title written beside the handed id is a hover the element must say', () => {
    expect(added(clone(world), { testid: 'tab-given' }, ['action'], true, true)).toEqual(['tab-strip.session-tab.given: its call site writes a title beside tab-given and the element does not carry hover'])
    expect(added(clone(world), { testid: 'tab-given' }, ['action', 'hover'], true, true)).toEqual([])
  })

  it('an id the file writes itself still needs a site that shows what the element says', () => {
    expect(added(clone(world), { testid: 'tab-given' }, ['action'], false)).toEqual(['tab-strip.session-tab.given: the element says action and no site of tab-given shows it'])
  })

  it('a menu entry is held by its menu: the id it writes on its row asks for no site', () => {
    const w = clone(world)
    w.scan.get(TAB)!.testIds.push({ value: 'tab-menu-rename', prefix: false })
    find(w, 'tab-strip.session-tab.menu.rename').anchor = { menu: 10, item: 'rename', testid: 'tab-menu-rename' }
    expect(RULES.kinds(w)).toEqual([])
    expect(RULES.links(w)).toEqual([])
  })
})

describe('what rule 6 takes', () => {
  it('a same or differs line and any number of gap lines, each with an issue of its own', () => {
    const w = clone(world)
    const lines = feature(w, 'tab-strip.session-tab').assistants
    lines.push({ assistant: 'claude', kind: 'gap', what: 'A first thing is missing.', issue: 1 }, { assistant: 'claude', kind: 'gap', what: 'A second thing is missing.', issue: 2 })
    expect(assistants(w).filter((line) => line.startsWith('tab-strip.session-tab'))).toEqual([])
  })

  it('two "same" lines may name the thing in the same words', () => {
    const w = clone(world)
    for (const line of feature(w, 'tab-strip.session-tab').assistants) if (line.kind === 'same') line.what = 'The tab shows its state.'
    expect(assistants(w).filter((line) => line.startsWith('tab-strip.session-tab'))).toEqual([])
  })

  it('screen words written in a string, a template or the text between tags are found, each by itself', () => {
    const source = "const a = 'one of two words'\nconst b = `held by a template ${a}`\nexport const C = () => <p>\n  said between\n  the tags\n</p>\n"
    for (const words of ['one of two words', 'held by a template', 'said between the tags']) expect(shownText(source, 'src/renderer/components/C.tsx').includes(words), words).toBe(true)
    expect(shownText(source, 'src/renderer/components/C.tsx').includes('two words held by')).toBe(false)
  })

  it('the value of an attribute that is never on a screen holds no screen words; a title and the text between tags do', () => {
    const source = 'export const C = ({ on }: { on: boolean }) => <p testId="a handed test id" data-testid={`a templated test id ${on}`} data-ux-id="a map node id" className={on ? "one style name" : "another style name"} id="an element id here" key={"a list key here"} title="a title that shows">words between tags</p>\n'
    const shown = shownText(source, 'src/renderer/components/C.tsx')
    for (const words of ['a handed test id', 'a templated test id', 'a map node id', 'one style name', 'another style name', 'an element id here', 'a list key here']) expect(shown.includes(words), words).toBe(false)
    for (const words of ['a title that shows', 'words between tags']) expect(shown.includes(words), words).toBe(true)
  })

  it('an assistant that lacks the whole feature has its gap alone', () => {
    const w = clone(world)
    const f = feature(w, 'tab-strip.session-tab')
    f.assistants = [...f.assistants.filter((l: any) => l.assistant !== 'codex'), { assistant: 'codex', kind: 'gap', what: 'The whole of it is missing.', issue: 1 }]
    expect(assistants(w).filter((line) => line.startsWith('tab-strip.session-tab'))).toEqual([])
  })
})

describe('the judge refuses its own mutants (each a map or a source a rule exists to refuse)', () => {
  it.each(MUTANTS.map((m) => [m.name, m] as const))('%s', (_name, m) => {
    const w = clone(world)
    m.mutate(w)
    const found = RULES[m.rule](w)
    const said = found.join('\n')
    for (const piece of [m.says].flat()) expect(said.includes(piece), `${m.rule} should say "${piece}"; it said: ${JSON.stringify(found.slice(0, 4))}`).toBe(true)
    for (const piece of m.notSays ?? []) expect(said.includes(piece), `${m.rule} should not say "${piece}"; it said: ${JSON.stringify(found.slice(0, 4))}`).toBe(false)
  })

  it('the real map is untouched by the mutants (each worked on a clone): every rule still holds on it, and it is what it was', () => {
    for (const [name, rule] of Object.entries(RULES)) expect(rule(world), `rule ${name} on the real world after the mutants`).toEqual([])
    expect(world).toEqual(pristine)
  })
})
