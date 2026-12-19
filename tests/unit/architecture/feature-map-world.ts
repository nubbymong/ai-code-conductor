// What the feature map's judge reads (2.1.3-beta.41, lane FMAP): the map, the
// renderer scan, and every list of the app the map is held against (menus,
// settings, pages, shortcuts, harness items, usage ids, guide cards, tour steps,
// knowledge sections, tips), read from the code. The judge (feature-map.test.ts)
// holds rules over it; the page (tests/release/feature-map-page.ts) draws it.
// It reads text; nothing is started.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FEATURE_MAP, NOT_YET } from '../../../src/shared/feature-map'
import { STATES } from '../../../src/shared/feature-map/states'
import type { Anchor, MapElement, MapFeature, MapLayer } from '../../../src/shared/feature-map/types'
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
import { MENUS } from './menu-inventory'

/** The lists the map is held against, each by the name its ceiling has. */
export type ListName = 'menus' | 'settings' | 'pages' | 'shortcuts' | 'harnessItems' | 'usageIds' | 'guideCards' | 'tourSteps' | 'knowledgeSections' | 'tips'

/** Tables of words the map names as "<file>#<TABLE>". A table a layer names is added here. */
export const TABLES: Record<string, Record<string, string>> = {
  'src/renderer/components/sidebar/Badges.tsx#CARD_STATE_SAY': CARD_STATE_SAY,
  'src/renderer/lib/tab-toast-words.ts#LINK_WORDS': LINK_WORDS,
  'src/renderer/lib/tab-toast-words.ts#TOAST_WORDS': TOAST_WORDS,
}

// --- the world the rules read ------------------------------------------------------

export interface World {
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

export const readFile = (file: string): string | null => (existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), 'utf8') : null)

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
export function tourSteps(): Array<{ id: string; title: string }> {
  const out: Array<{ id: string; title: string }> = []
  walk(parseSource(readFile('src/renderer/components/GuidedTour.tsx')!, 'GuidedTour.tsx'), (n: N) => {
    if (n.type === 'VariableDeclarator' && n.id.name === 'STEPS' && n.init?.type === 'ArrayExpression') {
      for (const step of n.init.elements) {
        const prop = (name: string) => step.properties.find((p: N) => p.key.name === name)?.value.value as string
        out.push({ id: prop('id'), title: prop('title') })
      }
    }
  })
  return out
}

export function loadWorld(): World {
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
      tourSteps: tourSteps().map((s) => s.id),
      knowledge: Object.fromEntries(APP_KNOWLEDGE_SECTIONS.map((s) => [s.id, s.body])),
      tips: TIPS_LIBRARY.map((t) => ({ id: t.id, map: t.map })),
      providers: [...PROVIDER_IDS, 'terminal'],
      config: interfaceKeys('src/renderer/stores/configStore.ts', 'TerminalConfig'),
      ipc: Object.keys(IPC),
    },
  }
}

// --- reading the map ----------------------------------------------------------------

export interface Flat { layer: MapLayer; feature: MapFeature; el: MapElement; parent?: MapElement }
export function flat(layer: MapLayer, feature: MapFeature): Flat[] {
  const out: Flat[] = []
  for (const el of feature.elements) {
    out.push({ layer, feature, el })
    for (const item of el.items ?? []) out.push({ layer, feature, el: item, parent: el })
  }
  return out
}
export const everyElement = (w: World): Flat[] => w.map.flatMap((l) => l.features.flatMap((f) => flat(l, f)))
export const everyFeature = (w: World): Array<{ layer: MapLayer; feature: MapFeature }> => w.map.flatMap((layer) => layer.features.map((feature) => ({ layer, feature })))
export const testIdOf = (a: Anchor): string | undefined => ('testid' in a ? a.testid : undefined)
export const norm = (s: string): string => s.trim().toLowerCase()

/** Does a site's test id belong to a map pattern (a literal, or a prefix ending in *)? */
export function patternTakes(pattern: string, site: SiteAnchor): boolean {
  return pattern.endsWith('*') ? site.value.startsWith(pattern.slice(0, -1)) : !site.prefix && site.value === pattern
}
/** Do two map patterns claim a test id in common? */
export function patternsOverlap(a: string, b: string): boolean {
  const pa = a.endsWith('*') ? a.slice(0, -1) : null
  const pb = b.endsWith('*') ? b.slice(0, -1) : null
  if (pa !== null && pb !== null) return pa.startsWith(pb) || pb.startsWith(pa)
  if (pa !== null) return b.startsWith(pa)
  if (pb !== null) return a.startsWith(pb)
  return a === b
}

/** The sites no element takes, per file. A site is taken when it has a literal test id (every one it has) that an element of a feature that lists its file anchors on. */
export function unmappedSites(w: World): Map<string, Site[]> {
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

/** The element the judge prints for one test id of a site, as data: an id stub, the anchor, the kinds the scan derived, and a slot where a kind needs one (what an action does, states for a status or choice, the hover's words). Every slot is a <...> placeholder, which the judge refuses until a lane fills it. */
export interface Stub { id: string; name: string; anchor: { testid: string }; kinds: string[]; does?: string; states?: string[]; hover?: string }
export function stubOf(site: Site, anchor: SiteAnchor, featureId: string): Stub {
  const slug = anchor.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const own = slug === '' ? 'element' : /^[a-z]/.test(slug) ? slug : `e-${slug}`
  return {
    id: `${featureId}.${own}`,
    name: '<as seen>',
    anchor: { testid: `${anchor.value}${anchor.prefix ? '*' : ''}` },
    kinds: [...site.kinds],
    ...(site.kinds.includes('action') ? { does: '<what it does>' } : {}),
    ...(site.kinds.includes('status') || site.kinds.includes('choice') ? { states: ['<state>'] } : {}),
    ...(site.kinds.includes('hover') ? { hover: '<what it shows>' } : {}),
  }
}
/** The entry to paste for one test id of a site: stubOf, written as the map writes it. The lane fills the slots and the name. */
export function elementStub(site: Site, anchor: SiteAnchor, featureId: string): string {
  const e = stubOf(site, anchor, featureId)
  const does = e.does !== undefined ? `, does: '${e.does}'` : ''
  const states = e.states !== undefined ? `, states: [${e.states.map((s) => `'${s}'`).join(', ')}]` : ''
  const hover = e.hover !== undefined ? `, hover: '${e.hover}'` : ''
  return `{ id: '${e.id}', name: '${e.name}', anchor: { testid: '${e.anchor.testid}' }, kinds: [${e.kinds.map((k) => `'${k}'`).join(', ')}]${does}${states}${hover} }`
}

/** The rest of each list: what is not on a node yet. */
export function rests(w: World): Record<ListName, string[]> {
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
