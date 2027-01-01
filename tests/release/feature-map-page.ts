// The feature map's page (2.1.3-beta.42, lane FMAP): the whole map as ONE
// self-contained file, for the release sweep to show on the Agent Canvas so the
// owner can mark up the map itself. Layers > features > elements, each element
// with its kinds, states (word and meaning), what it does, where it shows, its
// file and line, and what explains it; filters by kind, harness, place and layer
// and a search; the reports (what nothing explains, one name with two effects,
// the vocabulary, what is not mapped yet). Each feature shows what each assistant
// does with it, one column for each, and every gap is listed at the top;
// `sidesText` says the same as plain text.
//
// Self-contained: no outside script, no stylesheet link, no font, no fetch. A
// file name links to the code only when a code URL is given
// (FEATURE_MAP_CODE_URL: the sweep passes the public repository's file URL at
// the release commit). Every row's data-ux-id is its map id, so a note the owner
// leaves on the canvas points at a map element. Run it with
// `npm run feature-map:page` (scripts/feature-map.mjs): through vitest, because
// the map imports the screens' own word tables.
import { KINDS, PLACES, type AssistantLine, type MapElement, type MapFeature, type MapLayer } from '../../src/shared/feature-map/types'
import { everyElement, loadWorld, readFile, rests, unmappedSites, patternTakes, testIdOf, type Flat } from '../unit/architecture/feature-map-world'
import { MENUS } from '../unit/architecture/menu-inventory'
import { TIPS_LIBRARY } from '../../src/renderer/tips-library'
import { GUIDE_NAMES, GUIDE_WALKS } from '../../src/shared/guide'
import { APP_KNOWLEDGE_SECTIONS } from '../../src/shared/app-knowledge'
import { PROVIDER_IDS } from '../../src/shared/providers/ids'
import { PROVIDER_NAMES } from '../../src/renderer/provider-names'

export interface PageInput {
  map: readonly MapLayer[]
  vocabulary: Readonly<Record<string, { word: string; means: string }>>
  tips: ReadonlyArray<{ id: string; title: string; map?: string }>
  knowledge: ReadonlyArray<{ id: string; title: string }>
  guide: ReadonlyArray<{ id: string; title: string }>
  /** The harnesses to filter by. */
  harnesses: readonly string[]
  /** The assistants the app registers, each a column. */
  assistants: ReadonlyArray<{ id: string; name: string }>
  /** Where an element is in the code, by its map id. */
  at?: Readonly<Record<string, { file: string; line: number }>>
  /** What is not on the map yet: the rest of each list, the sites left in the screens, and how many sites are on it. */
  notYet: { lists: Readonly<Record<string, number>>; sites: number; files: number; mappedSites: number }
  /** The public repository's file URL at the release commit; with it a file name links to its line. */
  codeUrl?: string
}

const PLACE_SAY: Record<string, string> = { 'local': 'this computer', 'local-helper': 'this computer, through the session helper', 'machine': 'another machine', 'container': 'a container' }

const esc = (s: unknown): string => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const link = (id: string, text: string): string => `<a href="#${esc(id)}">${esc(text)}</a>`

const STYLE = `
:root{--base:#eff1f5;--mantle:#e6e9ef;--crust:#dce0e8;--surface0:#ccd0da;--surface1:#bcc0cc;--overlay0:#9ca0b0;--text:#4c4f69;--subtext:#6c6f85;--blue:#1e66f5;--green:#40a02b;--yellow:#df8e1d;--red:#d20f39;--mauve:#8839ef}
@media (prefers-color-scheme:dark){:root{--base:#1e1e2e;--mantle:#181825;--crust:#11111b;--surface0:#313244;--surface1:#45475a;--overlay0:#6c7086;--text:#cdd6f4;--subtext:#a6adc8;--blue:#89b4fa;--green:#a6e3a1;--yellow:#f9e2af;--red:#f38ba8;--mauve:#cba6f7}}
body{margin:0;background:var(--base);color:var(--text);font:14px/1.45 system-ui,sans-serif}
header{position:sticky;top:0;background:var(--mantle);border-bottom:1px solid var(--surface0);padding:10px 20px;z-index:2}
header h1{margin:0 0 6px;font-size:16px}
.filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
select,input{background:var(--base);color:var(--text);border:1px solid var(--surface1);border-radius:6px;padding:3px 6px;font:inherit}
main{padding:12px 20px;max-width:1100px}
h2{margin:26px 0 2px;font-size:18px;color:var(--mauve)}h3{margin:16px 0 2px;font-size:15px;color:var(--blue)}
.where,.files,.sub{color:var(--subtext);font-size:12px;margin:2px 0}
ul{list-style:none;margin:6px 0;padding:0}
li.el{background:var(--mantle);border:1px solid var(--surface0);border-radius:8px;padding:6px 10px;margin:5px 0}
li.item{margin-left:26px}
.kind{display:inline-block;background:var(--surface0);border-radius:10px;padding:0 7px;margin-left:4px;font-size:11px}
.state{color:var(--yellow)}.code{color:var(--overlay0);font-size:12px}
a{color:var(--blue)}.bad{color:var(--red)}
table{border-collapse:collapse}td,th{border:1px solid var(--surface0);padding:2px 8px;text-align:left}
table.sides{width:100%;table-layout:fixed;margin:6px 0;font-size:13px}table.sides td,table.sides th,table.gaps td,table.gaps th{vertical-align:top}
table.sides .kind{margin:0 6px 0 0}table.sides .line+.line{margin-top:6px}.kind.gap{background:var(--red);color:var(--base)}.kind.differs{background:var(--yellow);color:var(--base)}
[hidden]{display:none!important}
`

const SCRIPT = `(function(){
  var rows=[].slice.call(document.querySelectorAll('[data-el]'));
  var f={kind:'',harness:'',place:'',layer:'',q:''};
  function has(list,v){return (' '+list+' ').indexOf(' '+v+' ')>=0}
  function apply(){
    var n=0;
    rows.forEach(function(r){
      var d=r.dataset,ok=true;
      if(f.kind&&!has(d.kinds,f.kind))ok=false;
      if(f.harness&&d.harness&&!has(d.harness,f.harness))ok=false;
      if(f.place&&d.place&&!has(d.place,f.place))ok=false;
      if(f.layer&&d.layer!==f.layer)ok=false;
      if(f.q&&d.text.indexOf(f.q)<0)ok=false;
      r.hidden=!ok;if(ok)n++;
    });
    document.getElementById('shown').textContent=String(n);
  }
  [].forEach.call(document.querySelectorAll('[data-filter]'),function(c){
    c.addEventListener('input',function(){f[c.dataset.filter]=c.dataset.filter==='q'?c.value.toLowerCase():c.value;apply();});
  });
  apply();
})();`

const elementsOf = (f: MapFeature): MapElement[] => f.elements.flatMap((e) => [e, ...(e.items ?? [])])

/** A feature's lines, in the order of the assistants; none for one with no assistant, or with nothing written. */
const linesOf = (f: MapFeature): readonly AssistantLine[] => (f.assistants && !('none' in f.assistants) ? f.assistants : [])
/** One assistant's lines of a feature: its same or differs line first, then its gaps. */
const ofAssistant = (f: MapFeature, id: string): AssistantLine[] => {
  const own = linesOf(f).filter((x) => x.assistant === id)
  return [...own.filter((x) => x.kind !== 'gap'), ...own.filter((x) => x.kind === 'gap')]
}
const issueSays = (issue: number): string => (issue > 0 ? `#${issue}` : 'no issue yet')

interface Gap { layer: string; feature: MapFeature; assistant: string; what: string; issue: number }
function gapsOf(map: readonly MapLayer[], assistants: PageInput['assistants']): Gap[] {
  return map.flatMap((l) => l.features.flatMap((f) => assistants.flatMap((a) => linesOf(f)
    .flatMap((line) => (line.assistant === a.id && line.kind === 'gap' ? [{ layer: l.id, feature: f, assistant: a.name, what: line.what, issue: line.issue }] : [])))))
}

/** What each assistant does with each feature, as plain text: feature, assistant, kind, words; the counts at the end. */
export function sidesText(input: Pick<PageInput, 'map' | 'assistants'>): string {
  const rows: string[][] = []
  const count = { same: 0, differs: 0, gap: 0, none: 0 }
  for (const layer of input.map) {
    for (const f of layer.features) {
      const said = f.assistants
      if (said && 'none' in said) {
        count.none++
        rows.push([f.id, '-', 'none', said.none])
        continue
      }
      for (const a of input.assistants) {
        const lines = ofAssistant(f, a.id)
        if (lines.length === 0) rows.push([f.id, a.name, '-', 'nothing is written'])
        for (const line of lines) {
          count[line.kind]++
          rows.push([f.id, a.name, line.kind, line.kind === 'gap' ? `${line.what} (${issueSays(line.issue)})` : line.what])
        }
      }
    }
  }
  const wide = [0, 1, 2].map((i) => Math.max(0, ...rows.map((r) => r[i].length)))
  const table = rows.map((r) => r.map((cell, i) => (i < 3 ? cell.padEnd(wide[i]) : cell)).join('  ').trimEnd())
  return [...table, '', `same ${count.same}, differs ${count.differs}, gap ${count.gap}, none ${count.none}`, ''].join('\n')
}

export function renderFeatureMapPage(input: PageInput): string {
  const { map, vocabulary: vocab } = input
  const base = input.codeUrl ? input.codeUrl.replace(/\/+$/, '') : null
  const tipsFor = (...ids: string[]) => input.tips.filter((t) => t.map && ids.includes(t.map))
  const titleOf = (list: ReadonlyArray<{ id: string; title: string }>, id: string): string => list.find((x) => x.id === id)?.title ?? id
  const codeRef = (file: string, line?: number): string => {
    const text = line ? `${file}:${line}` : file
    return base ? `<a class="code" href="${esc(`${base}/${file}${line ? `#L${line}` : ''}`)}">${esc(text)}</a>` : `<span class="code">${esc(text)}</span>`
  }
  const knowledgeIds = (f: { knowledge?: readonly (string | { section: string })[] }): string[] => (f.knowledge ?? []).map((k) => (typeof k === 'string' ? k : k.section))

  /** What explains an element: its own links and its feature's, and the tips that name it, its feature or its parent. */
  function explainers(layerFeature: MapFeature, el: MapElement, parent?: MapElement) {
    const own = el.explainedBy ?? {}
    return {
      tips: tipsFor(el.id, layerFeature.id, ...(parent ? [parent.id] : [])),
      knowledge: [...new Set([...knowledgeIds(own), ...knowledgeIds(layerFeature)])],
      guide: [...new Set([...(own.guide ?? []), ...layerFeature.guide ?? []])],
    }
  }

  const unexplained: Array<{ layer: string; id: string }> = []
  const byName = new Map<string, Array<{ id: string; does: string }>>()

  function row(layer: MapLayer, f: MapFeature, el: MapElement, parent?: MapElement): string {
    const ex = explainers(f, el, parent)
    if (!ex.tips.length && !ex.knowledge.length && !ex.guide.length) unexplained.push({ layer: layer.id, id: el.id })
    if (!el.name.startsWith('[')) byName.set(el.name.toLowerCase(), [...(byName.get(el.name.toLowerCase()) ?? []), { id: el.id, does: el.does ?? '' }])
    const where = el.when
    const shows = [
      ...(where?.harness?.length ? [`harness: ${where.harness.join(', ')}`] : []),
      ...(where?.place?.length ? [`place: ${where.place.map((p) => PLACE_SAY[p] ?? p).join(', ')}`] : []),
      ...(where?.setting?.length ? [`setting: ${where.setting.join(', ')}`] : []),
      ...(where?.config?.length ? [`config: ${where.config.join(', ')}`] : []),
    ]
    const at = input.at?.[el.id]
    const text = [el.name, el.id, el.does ?? '', el.hover ?? '', el.kinds.join(' ')].join(' ').toLowerCase()
    const parts: string[] = []
    parts.push(`<div><strong>${esc(el.name)}</strong>${el.kinds.map((k) => `<span class="kind">${esc(k)}</span>`).join('')}</div>`)
    if (el.does) parts.push(`<div>${esc(el.does)}</div>`)
    if (el.hover) parts.push(`<div class="sub">hover: ${esc(el.hover)}</div>`)
    if (el.states?.length) parts.push(`<div class="sub">states: ${el.states.map((s) => `<span class="state" title="${esc(vocab[s]?.means ?? '')}">${esc(vocab[s]?.word ?? s)}</span>${vocab[s] ? ` (${esc(vocab[s].means)})` : ''}`).join('; ')}</div>`)
    if (el.opens) parts.push(`<div class="sub">opens ${link(el.opens, el.opens)}</div>`)
    if (el.keys?.length) parts.push(`<div class="sub">keys: ${el.keys.map((k) => link(k, k)).join(', ')}</div>`)
    parts.push(`<div class="sub">shows: ${shows.length ? esc(shows.join('; ')) : 'everywhere'}${at ? ` &middot; ${codeRef(at.file, at.line)}` : ''}</div>`)
    const why = [
      ...ex.tips.map((t) => link(`tip-${t.id}`, `tip: ${t.title}`)),
      ...ex.knowledge.map((k) => link(`knowledge-${k}`, `guide text: ${titleOf(input.knowledge, k)}`)),
      ...ex.guide.map((g) => link(`guide-${g}`, `guide entry: ${titleOf(input.guide, g)}`)),
    ]
    if (why.length) parts.push(`<div class="sub">explained by ${why.join(' &middot; ')}</div>`)
    return `<li id="${esc(el.id)}" data-ux-id="${esc(el.id)}" data-el data-layer="${esc(layer.id)}" data-kinds="${esc(el.kinds.join(' '))}" data-harness="${esc((where?.harness ?? []).join(' '))}" data-place="${esc((where?.place ?? []).join(' '))}" data-text="${esc(text)}" class="el${parent ? ' item' : ''}">${parts.join('')}</li>`
  }

  /** One line of a cell. */
  const drawn = (line: AssistantLine): string => {
    const more = line.kind === 'gap'
      ? `<div class="sub${line.issue > 0 ? '' : ' bad'}">${esc(issueSays(line.issue))}</div>`
      : line.kind === 'differs'
        ? `<div class="sub">${line.says ? `the screen says &quot;${esc(line.says.words)}&quot; ${codeRef(line.says.file)}` : 'the screen says nothing of it'}</div>`
        : ''
    return `<div class="line"><span class="kind ${esc(line.kind)}">${esc(line.kind)}</span>${esc(line.what)}${more}</div>`
  }
  /** One assistant's cell of a feature: every line it has there. */
  const cell = (lines: readonly AssistantLine[]): string =>
    `<td>${lines.length === 0 ? '<span class="bad">nothing is written</span>' : lines.map(drawn).join('')}</td>`
  const sides = (f: MapFeature): string => {
    const said = f.assistants
    if (!said) return ''
    if ('none' in said) return `<p class="sub">No assistant matters: ${esc(said.none)}</p>`
    return `<table class="sides"><tr>${input.assistants.map((a) => `<th>${esc(a.name)}</th>`).join('')}</tr><tr>${input.assistants.map((a) => cell(ofAssistant(f, a.id))).join('')}</tr></table>`
  }

  const gapList = gapsOf(map, input.assistants)
  const gaps = `<section id="gaps"><h2>Gaps</h2><p class="where">${gapList.length} in all: what is missing or wrong with one assistant</p>${gapList.length ? `<table class="gaps"><tr><th>Feature</th><th>Assistant</th><th>Gap</th><th>Issue</th></tr>${gapList.map((g) => `<tr><td>${link(g.feature.id, g.feature.name)}</td><td>${esc(g.assistant)}</td><td>${esc(g.what)}</td><td${g.issue > 0 ? '' : ' class="bad"'}>${esc(issueSays(g.issue))}</td></tr>`).join('')}</table>` : ''}</section>`

  const layerHtml = map.map((layer) => {
    const count = layer.features.reduce((n, f) => n + elementsOf(f).length, 0)
    const features = layer.features.map((f) => {
      const ex = [
        ...knowledgeIds(f).map((k) => link(`knowledge-${k}`, titleOf(input.knowledge, k))),
        ...f.guide.map((g) => link(`guide-${g}`, titleOf(input.guide, g))),
        ...tipsFor(f.id).map((t) => link(`tip-${t.id}`, t.title)),
      ]
      const rows = f.elements.map((e) => [row(layer, f, e), ...(e.items ?? []).map((i) => row(layer, f, i, e))].join('')).join('')
      return `<section id="${esc(f.id)}" data-ux-id="${esc(f.id)}" class="feature"><h3>${esc(f.name)}</h3><p class="files">${f.files.map((p) => codeRef(p)).join(' &middot; ')}</p>${ex.length ? `<p class="sub">explained by ${ex.join(' &middot; ')}</p>` : ''}${sides(f)}<ul>${rows}</ul></section>`
    }).join('')
    return `<section id="${esc(layer.id)}" data-ux-id="${esc(layer.id)}" class="layer"><h2>${esc(layer.name)}</h2><p class="where">${esc(layer.where)} &middot; ${layer.features.length} features, ${count} elements</p>${features}</section>`
  }).join('')

  const sameName = [...byName.entries()].filter(([, v]) => v.length > 1 && new Set(v.map((x) => x.does)).size > 1)
  const reports = `<section id="reports"><h2>Reports</h2>
<h3>Nothing explains it</h3><div id="report-unexplained">${map.map((l) => {
    const ids = unexplained.filter((u) => u.layer === l.id).map((u) => u.id)
    return `<p><strong>${esc(l.name)}</strong>: ${ids.length ? ids.map((id) => link(id, id)).join(', ') : 'none'}</p>`
  }).join('')}</div>
<h3>One name, two effects</h3><div id="report-same-name">${sameName.length ? sameName.map(([n, v]) => `<p>${esc(n)}: ${v.map((x) => link(x.id, x.id)).join(', ')}</p>`).join('') : '<p>none</p>'}</div>
<h3>Vocabulary</h3><table id="report-vocabulary"><tr><th>State</th><th>Word</th><th>Means</th></tr>${Object.entries(vocab).map(([id, s]) => `<tr><td>${esc(id)}</td><td>${esc(s.word)}</td><td>${esc(s.means)}</td></tr>`).join('')}</table></section>`

  const nots = input.notYet
  const notYet = `<section id="not-yet"><h2>Not on the map yet</h2><p>${nots.mappedSites} sites are on the map; ${nots.sites} sites in ${nots.files} screen files are not.</p><table><tr><th>List</th><th>Not yet</th></tr>${Object.entries(nots.lists).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table></section>`

  const index = `<section id="explainers"><h2>What explains the map</h2>
<h3>Tips</h3><ul>${input.tips.map((t) => `<li id="tip-${esc(t.id)}">${esc(t.title)} <span class="sub">${esc(t.id)}${t.map ? ` &middot; ${link(t.map, t.map)}` : ' &middot; not on a node yet'}</span></li>`).join('')}</ul>
<h3>Feature Guide text</h3><ul>${input.knowledge.map((k) => `<li id="knowledge-${esc(k.id)}">${esc(k.title)} <span class="sub">${esc(k.id)}</span></li>`).join('')}</ul>
<h3>Guide entries</h3><ul>${input.guide.map((g) => `<li id="guide-${esc(g.id)}">${esc(g.title)} <span class="sub">${esc(g.id)}</span></li>`).join('')}</ul></section>`

  const options = (name: string, label: string, values: readonly string[], say: (v: string) => string = (v) => v): string =>
    `<label>${label} <select data-filter="${name}"><option value="">all</option>${values.map((v) => `<option value="${esc(v)}">${esc(say(v))}</option>`).join('')}</select></label>`
  const total = map.reduce((n, l) => n + l.features.reduce((m, f) => m + elementsOf(f).length, 0), 0)

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Feature map</title><style>${STYLE}</style></head><body>
<header><h1>Feature map <span class="sub">${total} elements, <span id="shown">${total}</span> shown</span></h1><div class="filters">
${options('kind', 'Kind', KINDS)}${options('harness', 'Harness', input.harnesses)}${options('place', 'Place', PLACES, (p) => PLACE_SAY[p] ?? p)}${options('layer', 'Layer', map.map((l) => l.id), (id) => map.find((l) => l.id === id)!.name)}
<label>Search <input data-filter="q" type="search"></label></div></header>
<main>${gaps}${layerHtml}${reports}${notYet}${index}</main>
<script>${SCRIPT}</script></body></html>`
}

// --- the real map's input ---------------------------------------------------------------------------

/** Where an element is in the code: its test id or entry function or shortcut, by file and line. */
function locate(w: ReturnType<typeof loadWorld>, e: Flat): { file: string; line: number } | undefined {
  const a = e.el.anchor
  const lineOf = (file: string, needle: string): number | undefined => {
    const i = (readFile(file) ?? '').split(/\r?\n/).findIndex((l) => l.includes(needle))
    return i < 0 ? undefined : i + 1
  }
  const search = (needles: string[], files: readonly string[]) => {
    for (const file of files) for (const n of needles) { const line = lineOf(file, n); if (line) return { file, line } }
    return undefined
  }
  const tid = testIdOf(a)
  if (tid !== undefined) {
    const site = e.feature.files.flatMap((file) => (w.scan.get(file)?.sites ?? []).filter((s) => s.anchors.some((x) => patternTakes(tid, x))).map((s) => ({ file, line: s.line }))).at(0)
    return site ?? search([tid.replace(/\*$/, '')], e.feature.files)
  }
  if ('shortcut' in a) return search([`${a.shortcut}:`], ['src/renderer/utils/shortcuts.ts'])
  if ('chord' in a) return search([a.chord], [a.file])
  if ('menu' in a) {
    const fn = MENUS.find((m) => m.n === a.menu)?.fn
    if (!fn) return undefined
    const [file, name] = fn.split('#')
    return search([`function ${name}`, `const ${name}`], [file])
  }
  return undefined
}

/** The real map, with the titles and lines the page draws. */
export function readPageInput(): PageInput {
  const w = loadWorld()
  const at: Record<string, { file: string; line: number }> = {}
  for (const e of everyElement(w)) { const where = locate(w, e); if (where) at[e.el.id] = where }
  const rest = rests(w)
  const left = unmappedSites(w)
  const total = [...w.scan.values()].reduce((n, s) => n + s.sites.length, 0)
  const sitesLeft = [...left.values()].reduce((n, s) => n + s.length, 0)
  return {
    map: w.map,
    vocabulary: w.vocabulary,
    tips: TIPS_LIBRARY.map((t) => ({ id: t.id, title: t.variants.primary.title, map: t.map })),
    knowledge: APP_KNOWLEDGE_SECTIONS.map((s) => ({ id: s.id, title: s.title })),
    guide: GUIDE_NAMES.map((name) => ({ id: name, title: GUIDE_WALKS[name].name })),
    harnesses: w.all.providers,
    assistants: PROVIDER_IDS.map((id) => ({ id, name: PROVIDER_NAMES[id] })),
    at,
    notYet: { lists: Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.length])), sites: sitesLeft, files: left.size, mappedSites: total - sitesLeft },
  }
}
