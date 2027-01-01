// @vitest-environment jsdom
//
// The feature map's page (2.1.3-beta.42, lane FMAP). `npm run feature-map:page`
// draws the whole map as one self-contained file for the release sweep to put on
// the Agent Canvas: layers > features > elements, each filtered by how it is
// used, where it shows and what explains it. These tests draw a fake map (with
// hostile names) and the real one, and read the page the way a browser does.
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { KINDS, PLACES, type MapLayer } from '../../src/shared/feature-map/types'
import { renderFeatureMapPage, readPageInput, sidesText, type PageInput } from './feature-map-page'

const FAKE_MAP = [
  {
    id: 'demo',
    name: 'Demo <layer> & co',
    where: 'the top, "left"',
    features: [
      {
        id: 'demo.one',
        name: 'One <i>feature</i>',
        files: ['src/renderer/components/One.tsx'],
        knowledge: ['kn-a', { section: 'kn-b', starts: 'The second', covers: 'The second' }],
        guide: ['gd-a'],
        assistants: [
          { assistant: 'claude', kind: 'same', what: 'Does <b>it</b>.' },
          { assistant: 'codex', kind: 'differs', what: 'Does it another way.', says: { words: 'Another <way>', file: 'src/renderer/components/One.tsx' } },
        ],
        elements: [
          { id: 'demo.one.go', name: 'Go <b>now</b>', anchor: { testid: 'go' }, kinds: ['action', 'hover'], hover: '[data]', does: 'Goes <script>alert(1)</script>', opens: 'demo.one.menu', when: { harness: ['claude'], place: ['local'] }, states: ['open'] },
          { id: 'demo.one.menu', name: 'The menu', anchor: { menu: 1 }, kinds: [], items: [{ id: 'demo.one.menu.pick', name: 'Pick', anchor: { menu: 1, item: 'pick' }, kinds: ['action'] }] },
          { id: 'demo.one.dot', name: 'Dot', anchor: { testid: 'dot' }, kinds: ['status'], states: ['open', 'pinned'], when: { harness: ['opencode'], place: ['machine', 'container'] } },
          { id: 'demo.one.key', name: 'Next', anchor: { shortcut: 'nextSession' }, kinds: ['key'], keys: [] },
        ],
      },
      {
        id: 'demo.two',
        name: 'Two',
        files: ['src/renderer/components/Two.tsx'],
        knowledge: [],
        guide: [],
        assistants: [
          { assistant: 'claude', kind: 'gap', what: 'Misses <it>.', issue: 12 },
          { assistant: 'codex', kind: 'gap', what: 'Loses <that>.', issue: 14 },
          { assistant: 'codex', kind: 'differs', what: 'Goes without it.', says: null },
          { assistant: 'codex', kind: 'gap', what: 'Loses this too.', issue: 15 },
        ],
        elements: [{ id: 'demo.two.lonely', name: 'Lonely', anchor: { testid: 'lonely' }, kinds: ['input'] }],
      },
    ],
  },
  { id: 'other', name: 'Other', where: 'elsewhere', features: [{ id: 'other.f', name: 'F', files: ['src/x.ts'], knowledge: [], guide: [], assistants: { none: 'No <assistant> here.' }, elements: [{ id: 'other.f.e', name: 'E', anchor: { testid: 'e' }, kinds: ['drag', 'notice'] }] }] },
] as unknown as readonly MapLayer[]

const input = (over: Partial<PageInput> = {}): PageInput => ({
  map: FAKE_MAP,
  vocabulary: { open: { word: 'open', means: 'the tab in front' }, pinned: { word: 'pinned', means: 'kept <as> a tab' } },
  tips: [{ id: 'tip.one', title: 'Tip <one>', map: 'demo.one.go' }, { id: 'tip.two', title: 'Tip two', map: 'demo.one' }],
  knowledge: [{ id: 'kn-a', title: 'Knowledge A' }, { id: 'kn-b', title: 'Knowledge B' }],
  guide: [{ id: 'gd-a', title: 'Guide A' }],
  harnesses: ['claude', 'opencode', 'terminal'],
  assistants: [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }],
  at: { 'demo.one.go': { file: 'src/renderer/components/One.tsx', line: 12 } },
  notYet: { lists: { menus: 4, tips: 9 }, sites: 30, files: 6, mappedSites: 5 },
  ...over,
})

const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html')
const idsOf = (m: readonly MapLayer[]): string[] =>
  m.flatMap((l) => [l.id, ...l.features.flatMap((f) => [f.id, ...f.elements.flatMap((e) => [e.id, ...(e.items ?? []).map((i) => i.id)])])])

/** Load the page into the test's document and run its script, as a browser would. */
function open(html: string): Document {
  const doc = parse(html)
  const script = doc.querySelector('script')?.textContent ?? ''
  document.body.innerHTML = doc.body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, '')
  new Function(script)()
  return document
}
const hiddenIds = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-el]')].filter((r) => r.hidden).map((r) => r.id)
const shownIds = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-el]')].filter((r) => !r.hidden).map((r) => r.id)
function choose(name: string, value: string): void {
  const sel = document.querySelector<HTMLSelectElement>(`[data-filter="${name}"]`)!
  sel.value = value
  sel.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('every node is drawn, and its data-ux-id is its map id', () => {
  const html = renderFeatureMapPage(input())
  const doc = parse(html)

  it('each layer, feature, element and item has a node whose data-ux-id and id are its map id', () => {
    for (const id of idsOf(FAKE_MAP)) {
      const node = doc.querySelector(`[data-ux-id="${id}"]`)
      expect(node, id).not.toBeNull()
      expect(node!.getAttribute('id'), id).toBe(id)
    }
    expect(doc.querySelectorAll('[data-ux-id]').length).toBe(idsOf(FAKE_MAP).length)
  })

  it('an element row says its name, kinds, states with their meanings, what it does, where it shows and its file and line', () => {
    const row = doc.getElementById('demo.one.go')!
    expect(row.getAttribute('data-kinds')).toBe('action hover')
    expect(row.textContent).toContain('open')
    expect(doc.getElementById('demo.one.dot')!.textContent).toContain('kept <as> a tab')
    expect(row.textContent).toContain('claude')
    expect(row.textContent).toContain('this computer')
    expect(row.textContent).toContain('One.tsx:12')
    expect(doc.getElementById('demo.two.lonely')!.textContent).toContain('everywhere')
  })

  it('a layer says how many elements it maps, and the page says what is not mapped yet', () => {
    expect(doc.querySelector('[data-ux-id="demo"]')!.textContent).toContain('6 elements')
    const notYet = doc.getElementById('not-yet')!
    expect(notYet.textContent).toContain('30 sites')
    expect(notYet.textContent).toContain('menus')
    expect(notYet.textContent).toContain('4')
  })

  it('the reports: elements nothing explains, by layer, and the vocabulary', () => {
    const unexplained = doc.getElementById('report-unexplained')!
    expect(unexplained.textContent).toContain('demo.two.lonely')
    expect(unexplained.textContent).not.toContain('demo.one.dot')
    expect(doc.getElementById('report-vocabulary')!.textContent).toContain('the tab in front')
  })
})

describe('names are escaped, and nothing is fetched', () => {
  it('a name, a layer, a hover text and a means with markup in it are text, never markup', () => {
    const html = renderFeatureMapPage(input())
    expect(html).not.toContain('<b>now</b>')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).not.toContain('Demo <layer>')
    expect(html).toContain('Go &lt;b&gt;now&lt;/b&gt;')
    expect(parse(html).getElementById('demo.one.go')!.textContent).toContain('Go <b>now</b>')
    expect(parse(html).querySelectorAll('script')).toHaveLength(1)
  })

  it('no outside URL, no outside script, no stylesheet link, unless FEATURE_MAP_CODE_URL is given', () => {
    const html = renderFeatureMapPage(input())
    expect(html).not.toMatch(/https?:\/\//)
    expect(html).not.toMatch(/<script[^>]*\ssrc=/)
    expect(html).not.toMatch(/<link\b/)
    expect(html).not.toMatch(/@import|url\(/)
  })

  it('with a code URL, a file name links to the code at its line, and nothing else is a URL', () => {
    const html = renderFeatureMapPage(input({ codeUrl: 'https://example.test/repo/blob/abc123/' }))
    const link = parse(html).querySelector<HTMLAnchorElement>('a[href$="#L12"]')!
    expect(link.getAttribute('href')).toBe('https://example.test/repo/blob/abc123/src/renderer/components/One.tsx#L12')
    expect([...html.matchAll(/https?:\/\/[^"'\s<]+/g)].every((m) => m[0].startsWith('https://example.test/repo/blob/abc123/'))).toBe(true)
  })
})

describe('every explainer link resolves inside the page', () => {
  const html = renderFeatureMapPage(input())

  it('a tip, a knowledge section, a guide entry and an opens each link to a node the page has', () => {
    const doc = parse(html)
    const links = [...doc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')].map((a) => a.getAttribute('href')!.slice(1))
    expect(links.length).toBeGreaterThan(6)
    for (const id of links) expect(doc.getElementById(id), `#${id}`).not.toBeNull()
    expect(links).toEqual(expect.arrayContaining(['tip-tip.one', 'tip-tip.two', 'knowledge-kn-a', 'knowledge-kn-b', 'guide-gd-a', 'demo.one.menu']))
  })

  it('an explainer is drawn with its title and its id', () => {
    const doc = parse(html)
    expect(doc.getElementById('tip-tip.one')!.textContent).toContain('Tip <one>')
    expect(doc.getElementById('tip-tip.one')!.textContent).toContain('tip.one')
    expect(doc.getElementById('knowledge-kn-b')!.textContent).toContain('Knowledge B')
  })
})

describe('what each assistant does', () => {
  const doc = parse(renderFeatureMapPage(input()))
  const cells = (d: Document, id: string): string[] => [...d.getElementById(id)!.querySelectorAll('table.sides td')].map((td) => td.textContent ?? '')

  it('a feature shows its lines beside each other, one column for each assistant, with the screen words or the issue', () => {
    expect([...doc.getElementById('demo.one')!.querySelectorAll('table.sides th')].map((th) => th.textContent)).toEqual(['Claude Code', 'Codex'])
    expect(cells(doc, 'demo.one')[0]).toBe('sameDoes <b>it</b>.')
    expect(cells(doc, 'demo.one')[1]).toContain('the screen says "Another <way>"')
    expect(cells(doc, 'demo.two')).toEqual(['gapMisses <it>.#12', 'differsGoes without it.the screen says nothing of itgapLoses <that>.#14gapLoses this too.#15'])
    expect([...doc.getElementById('demo.two')!.querySelectorAll('table.sides td')].map((td) => td.querySelectorAll('.line').length)).toEqual([1, 3])
    expect(doc.getElementById('other.f')!.textContent).toContain('No assistant matters: No <assistant> here.')
    expect(doc.getElementById('other.f')!.querySelector('table.sides')).toBeNull()
  })

  it('a further assistant gets a column of its own, and a feature with no line for it says so', () => {
    const three = parse(renderFeatureMapPage(input({ assistants: [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }, { id: 'further', name: 'Further' }] })))
    expect([...three.getElementById('demo.one')!.querySelectorAll('table.sides th')].map((th) => th.textContent)).toEqual(['Claude Code', 'Codex', 'Further'])
    expect(cells(three, 'demo.one')[2]).toBe('nothing is written')
  })

  it('the gaps are listed at the top, each with its feature, its assistant and its issue, every one of them', () => {
    expect(doc.querySelector('main')!.firstElementChild!.id).toBe('gaps')
    const rows = [...doc.querySelectorAll('#gaps tr')].slice(1).map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
    expect(rows).toEqual([['Two', 'Claude Code', 'Misses <it>.', '#12'], ['Two', 'Codex', 'Loses <that>.', '#14'], ['Two', 'Codex', 'Loses this too.', '#15']])
    expect(doc.querySelector('#gaps a')!.getAttribute('href')).toBe('#demo.two')
  })

  it('sides: feature, assistant, kind and words, one row for each line, an assistant\'s gaps after its own, and the counts at the end', () => {
    const text = sidesText(input()).split('\n')
    expect(text.map((l) => l.split(/ {2,}/))).toEqual([
      ['demo.one', 'Claude Code', 'same', 'Does <b>it</b>.'],
      ['demo.one', 'Codex', 'differs', 'Does it another way.'],
      ['demo.two', 'Claude Code', 'gap', 'Misses <it>. (#12)'],
      ['demo.two', 'Codex', 'differs', 'Goes without it.'],
      ['demo.two', 'Codex', 'gap', 'Loses <that>. (#14)'],
      ['demo.two', 'Codex', 'gap', 'Loses this too. (#15)'],
      ['other.f', '-', 'none', 'No <assistant> here.'],
      [''],
      ['same 1, differs 2, gap 3, none 1'],
      [''],
    ])
  })
})

describe('the filters', () => {
  beforeEach(() => { open(renderFeatureMapPage(input())) })

  it('there is a control for each kind, each harness, each place and each layer, and a search', () => {
    const options = (name: string) => [...document.querySelectorAll<HTMLOptionElement>(`[data-filter="${name}"] option`)].map((o) => o.value)
    expect(options('kind')).toEqual(['', ...KINDS])
    expect(options('harness')).toEqual(['', 'claude', 'opencode', 'terminal'])
    expect(options('place')).toEqual(['', ...PLACES])
    expect(options('layer')).toEqual(['', 'demo', 'other'])
    expect(document.querySelector('[data-filter="q"]')).not.toBeNull()
  })

  it('kind: an element shows when it carries the kind (a menu item counts as an element of its own)', () => {
    choose('kind', 'hover')
    expect(shownIds()).toEqual(['demo.one.go'])
    choose('kind', 'status')
    expect(shownIds()).toEqual(['demo.one.dot'])
    choose('kind', 'action')
    expect(shownIds()).toEqual(['demo.one.go', 'demo.one.menu.pick'])
    choose('kind', 'notice')
    expect(shownIds()).toEqual(['other.f.e'])
    choose('kind', '')
    expect(hiddenIds()).toEqual([])
  })

  it('harness: an element that shows everywhere stays; one for another harness goes', () => {
    choose('harness', 'opencode')
    expect(hiddenIds()).toEqual(['demo.one.go'])
    choose('harness', 'claude')
    expect(hiddenIds()).toEqual(['demo.one.dot'])
    choose('harness', 'terminal')
    expect(hiddenIds().sort()).toEqual(['demo.one.dot', 'demo.one.go'])
  })

  it('place: the same, by where the session runs', () => {
    choose('place', 'container')
    expect(hiddenIds()).toEqual(['demo.one.go'])
    choose('place', 'local')
    expect(hiddenIds()).toEqual(['demo.one.dot'])
  })

  it('layer, and a search of names, kinds and what an element does; the count says how many show', () => {
    choose('layer', 'other')
    expect(shownIds()).toEqual(['other.f.e'])
    choose('layer', '')
    choose('q', 'goes')
    expect(shownIds()).toEqual(['demo.one.go'])
    choose('q', '')
    expect(document.getElementById('shown')!.textContent).toBe(String(shownIds().length))
  })
})

describe('the real map', () => {
  const real = readPageInput()
  const html = renderFeatureMapPage(real)

  it('every layer, feature, element and item of the real map is on the page, once', () => {
    const doc = parse(html)
    for (const id of idsOf(real.map)) expect(doc.querySelectorAll(`[data-ux-id="${id}"]`), id).toHaveLength(1)
  })

  it('every explainer link on the real page resolves, and nothing is fetched', () => {
    const doc = parse(html)
    for (const a of doc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) expect(doc.getElementById(a.getAttribute('href')!.slice(1)), a.getAttribute('href')!).not.toBeNull()
    expect(html).not.toMatch(/https?:\/\//)
  })

  it('every element of the tab strip has its file and line', () => {
    const doc = parse(html)
    expect(doc.getElementById('tab-strip.session-tab.tab')!.textContent).toMatch(/TabBar\.tsx:\d+/)
    expect(doc.getElementById('tab-strip.tab-keys.next-tab')!.textContent).toMatch(/shortcuts\.ts:\d+/)
  })

  it('every gap of the real map is in the list at the top, and every feature has its lines or its reason', () => {
    const doc = parse(html)
    const features = real.map.flatMap((l) => l.features)
    const gaps = features.flatMap((f) => (f.assistants && !('none' in f.assistants) ? f.assistants.filter((x) => x.kind === 'gap') : []))
    expect(doc.querySelectorAll('#gaps tr')).toHaveLength(gaps.length + 1)
    for (const f of features) {
      const section = doc.getElementById(f.id)!
      expect(section.querySelectorAll('table.sides td').length === real.assistants.length || section.textContent!.includes('No assistant matters:'), f.id).toBe(true)
      expect(section.querySelectorAll('table.sides .line').length, f.id).toBe(f.assistants && !('none' in f.assistants) ? f.assistants.length : 0)
    }
    expect(sidesText(real)).not.toContain('nothing is written')
  })

  // `node scripts/feature-map.mjs sides` runs this file with FEATURE_MAP_SIDES set to
  // a file of its own, which it then prints.
  it.runIf(Boolean(process.env.FEATURE_MAP_SIDES))('writes the sides where FEATURE_MAP_SIDES says', () => {
    const out = process.env.FEATURE_MAP_SIDES!
    writeFileSync(out, sidesText(real))
    expect(process.env.FEATURE_MAP_SIDES).toBeTruthy()
  })

  // `npm run feature-map:page` runs this file with FEATURE_MAP_PAGE set to the
  // path to write (scripts/feature-map.mjs): vitest, because the map imports the
  // screens' own word tables.
  it.runIf(Boolean(process.env.FEATURE_MAP_PAGE))('writes the page where FEATURE_MAP_PAGE says', () => {
    const out = process.env.FEATURE_MAP_PAGE!
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, renderFeatureMapPage({ ...real, codeUrl: process.env.FEATURE_MAP_CODE_URL || undefined }))
    expect(process.env.FEATURE_MAP_PAGE).toBeTruthy()
  })
})
