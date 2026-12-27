// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, what the views after an update are built from: the app's own parts as pictures (src/renderer/parts), and the one style file of the
 * views (src/renderer/setup/look/look.css). A part takes plain values, cannot be pressed and wears the app's own classes; the style file is scoped,
 * takes every colour from the app's tokens so both themes follow, names no serif font, and stands still for a person who asked for less motion.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
;(globalThis as any).window.electronPlatform = 'win32'
const bridge: string[] = []
;(globalThis as any).window.electronAPI = new Proxy({}, {
  get: (_t, k) => { bridge.push(String(k)); return new Proxy(function () {}, { get: () => () => () => {}, apply: () => Promise.resolve(undefined) }) },
})

const { default: IconRowPart } = await import('../../../src/renderer/parts/IconRowPart')
const { default: SideTopPart } = await import('../../../src/renderer/parts/SideTopPart')
const { default: TabStripPart } = await import('../../../src/renderer/parts/TabStripPart')
const { default: SessionHeadPart } = await import('../../../src/renderer/parts/SessionHeadPart')
const { default: AskCardPart } = await import('../../../src/renderer/parts/AskCardPart')
const { default: SwitchListPart } = await import('../../../src/renderer/parts/SwitchListPart')
const { default: RestoringPart } = await import('../../../src/renderer/parts/RestoringPart')
const { default: MachineCardPart } = await import('../../../src/renderer/parts/MachineCardPart')
const { default: TitleBarPart } = await import('../../../src/renderer/parts/TitleBarPart')
const { default: SavedRowPart } = await import('../../../src/renderer/parts/SavedRowPart')
const { default: SessionCardPart } = await import('../../../src/renderer/parts/SessionCardPart')
const { default: StatusLinePart } = await import('../../../src/renderer/parts/StatusLinePart')
const { navItems, PRIMARY_VIEWS, RAIL_BUTTON_EXPANDED } = await import('../../../src/renderer/components/sidebar/SidebarNav')
const { PAGE_TAB_META } = await import('../../../src/renderer/page-tab-meta')
const { accountsCountText, sessionsCountText } = await import('../../../src/renderer/components/machines/words')
const { APP_NAME } = await import('../../../src/shared/app-name')
const D = await import('../../../src/renderer/setup/look/demo')
const { AppPicture } = await import('../../../src/renderer/setup/look/AppPicture')
import registry from '../../../resources/model-registry.json'

const ROOT = path.resolve(__dirname, '../../..')
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const APP_CSS = read('src/renderer/styles.css')
const LOOK_DIR = 'src/renderer/setup/look'
const LOOK_FILES = fs.readdirSync(path.join(ROOT, LOOK_DIR)).filter((f) => /\.tsx?$/.test(f))
const LOOK_CSS = read(`${LOOK_DIR}/look.css`)

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  bridge.length = 0
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})
const show = (el: React.ReactElement): HTMLElement => { act(() => { root.render(el) }); return container.firstElementChild as HTMLElement }
const $ = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)

const PARTS: Array<{ name: string; el: () => React.ReactElement; classes: string[] }> = [
  { name: 'IconRowPart', el: () => <IconRowPart lit="machines" />, classes: ['rail-active'] },
  { name: 'SideTopPart', el: () => <SideTopPart saved={10} running={6} shown="running" />, classes: ['side-top', 't-switch', 't-seg', 't-bar', 't-btn', 't-new-wrap'] },
  { name: 'TabStripPart', el: () => <TabStripPart tabs={[{ id: 'a', name: 'Checkout flow', color: '#c071e0' }, { id: 'm', name: 'Machines', page: 'machines' }]} open="a" />, classes: ['tab-strip', 'tab-row', 'tab', 'tab-dot', 'tab-nm'] },
  { name: 'SessionHeadPart', el: () => <SessionHeadPart name="Checkout flow" color="#c071e0" where="local" machine="STUDIO-PC" />, classes: ['head-groups'] },
  { name: 'AskCardPart', el: () => <AskCardPart />, classes: ['dock', 'ask', 'ask-mark', 'ask-t'] },
  { name: 'SwitchListPart', el: () => <SwitchListPart free={D.SWITCH_FREE} used={D.SWITCH_USED} />, classes: ['sw', 'sw-gh', 'sw-row', 'sw-name'] },
  { name: 'RestoringPart', el: () => <RestoringPart chips={[{ name: 'Checkout flow', machine: 'STUDIO-PC', color: '#c071e0', provider: D.MAIN as never }]} />, classes: ['rs-cover', 'rs-tray', 'sc-chip'] },
  { name: 'MachineCardPart', el: () => <MachineCardPart name="build-server" kind="linux" tone="ok" word="Reachable" facts={['Rocky Linux 9', 'x86-64']} sessions={['Search index', 'Deploy scripts']} accounts={1} />, classes: [] },
  { name: 'TitleBarPart', el: () => <TitleBarPart />, classes: [] },
  { name: 'SavedRowPart', el: () => <SavedRowPart name="Staging API" color="#74b2f5" harness={D.OTHER as never} label="A saved config: Staging API" />, classes: ['q2-row', 'sv-dot', 'q2-name'] },
]

describe('the parts are pictures of the app, from plain values', () => {
  for (const p of PARTS) {
    it(`${p.name}: cannot be pressed or reached by the keys, is one thing for a screen reader, and reaches for nothing`, () => {
      const el = show(p.el())
      const reach = Array.from(el.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')).filter((x) => !x.closest('[inert]'))
      expect(reach.map((x) => x.outerHTML.slice(0, 80))).toEqual([])
      const hidden = el.getAttribute('aria-hidden') === 'true'
      const image = el.getAttribute('role') === 'img' && (el.getAttribute('aria-label') ?? '') !== ''
      expect(hidden || image).toBe(true)
      expect(bridge).toEqual([])
    })

    if (p.classes.length) {
      it(`${p.name}: wears the app's own classes, which the app's style file styles`, () => {
        const el = show(p.el())
        for (const c of p.classes) {
          expect(el.classList.contains(c) || el.querySelector(`.${c}`) !== null, `draws .${c}`).toBe(true)
          expect(new RegExp(`\\.${c}(?![\\w-])`).test(APP_CSS), `styles.css styles .${c}`).toBe(true)
        }
      })
    }
  }

  it('the icon row is the sidebar\'s own: its items, its order and its sizes, with the open page lit', () => {
    const el = show(<IconRowPart lit="machines" />)
    const views = Array.from(el.querySelectorAll<HTMLElement>('[data-view]')).map((x) => x.dataset.view)
    const first = navItems.filter((i) => PRIMARY_VIEWS.includes(i.view)).map((i) => i.view)
    const rest = navItems.filter((i) => !PRIMARY_VIEWS.includes(i.view)).map((i) => i.view)
    expect(views).toEqual([...first, ...rest, 'help'])
    expect(Array.from(el.querySelectorAll('[data-lit]')).map((x) => (x as HTMLElement).dataset.view)).toEqual(['machines'])
    for (const cls of RAIL_BUTTON_EXPANDED.split(/\s+/).filter(Boolean)) expect(el.querySelector('[data-view]')!.classList.contains(cls), cls).toBe(true)
  })

  it('the top of the sidebar shows the two counts and which list is shown', () => {
    const el = show(<SideTopPart saved={10} running={6} shown="running" />)
    expect(el.querySelector('[data-count="saved"]')!.textContent).toBe('10')
    expect(el.querySelector('[data-count="running"]')!.textContent).toBe('6')
    expect(el.querySelector('[data-seg="running"]')!.getAttribute('aria-selected')).toBe('true')
    expect(el.querySelector('[data-seg="saved"]')!.getAttribute('aria-selected')).toBe('false')
  })

  it('a tab is a session\'s, with its colour, or a page\'s, with the page\'s own name; one is open', () => {
    const el = show(<TabStripPart tabs={[{ id: 'a', name: 'Checkout flow', color: '#c071e0' }, { id: 'm', name: 'ignored', page: 'machines' }, { id: 'b', name: 'API tests' }]} open="m" />)
    const tabs = Array.from(el.querySelectorAll<HTMLElement>('[data-tab]'))
    expect(tabs.map((t) => t.querySelector('.tab-nm')!.textContent)).toEqual(['Checkout flow', PAGE_TAB_META.machines.label, 'API tests'])
    expect(tabs.map((t) => t.getAttribute('data-open'))).toEqual([null, 'true', null])
    expect(tabs[0].style.getPropertyValue('--sc')).not.toBe('')
    expect(tabs[1].querySelector('.tab-dot')).toBeNull()
  })

  it('a session\'s header names where it runs: Local with this computer\'s name, or SSH with the machine\'s', () => {
    let el = show(<SessionHeadPart name="Checkout flow" color="#c071e0" where="local" machine="STUDIO-PC" />)
    expect($('session-head-part-name')!.textContent).toBe('Checkout flow')
    expect(el.textContent).toContain('Local')
    expect($('session-head-part-machine')!.textContent).toContain('STUDIO-PC')
    expect(el.querySelector('.font-mono')).toBeNull()
    el = show(<SessionHeadPart name="Search index" color="#9a8cf0" where="ssh" machine="build-server" folder="~/search" />)
    expect(el.textContent).toContain('SSH')
    expect($('session-head-part-machine')!.textContent).toContain('build-server')
    expect(el.querySelector('.font-mono')!.textContent).toBe('~/search')
    el = show(<SessionHeadPart name="Checkout flow" color="#c071e0" where="local" />)
    expect($('session-head-part-machine')!.textContent).toContain('This computer')
  })

  it('the Switch account list has the accounts not in use, then the one in use, ticked', () => {
    const el = show(<SwitchListPart free={D.SWITCH_FREE} used={D.SWITCH_USED} />)
    const rows = Array.from(el.querySelectorAll<HTMLElement>('.sw-row'))
    expect(rows.map((r) => r.dataset.row)).toEqual([...D.SWITCH_FREE, ...D.SWITCH_USED].map((r) => r.name))
    expect(rows.map((r) => r.getAttribute('aria-current'))).toEqual([null, null, 'true'])
    expect(rows.map((r) => r.dataset.action)).toEqual(['switch', 'switch', 'current'])
    // The word stands in its own place, past the name's, as drawn.
    expect(rows[2].querySelector('.sw-name .sw-role')).toBeNull()
    expect(rows[2].querySelector('.sw-name + .sw-role')!.textContent).toBe('Primary')
    expect(el.querySelectorAll('.sw-gh').length).toBe(2)
  })

  it.each([['win32', 'windows'], ['darwin', 'macos'], ['linux', 'linux']])('the picture of the Machines page marks this computer as its system: %s', (platform, kind) => {
    const el = show(<AppPicture on="machines" say="x" platform={platform} mac={platform === 'darwin'} />)
    const here = el.querySelector<HTMLElement>('[data-testid="machine-card-part"]')!
    expect(here.querySelector('[data-testid="machine-mark"]')!.getAttribute('data-kind')).toBe(kind)
  })

  // The button of a system the app has no helper for is raised from its card, as drawn, not an outline on it.
  it.each(['.lk-root .lk-act.lk-plain {', '.lk-root .lk-need .lk-go.lk-plain {'])('%s has a raised fill', (rule) => {
    const at = LOOK_CSS.indexOf('\n' + rule)
    expect(at).toBeGreaterThan(-1)
    const body = LOOK_CSS.slice(at, LOOK_CSS.indexOf('}', at))
    expect(body).toContain('background: color-mix(in srgb, var(--text-primary) 7%, transparent)')
  })

  it('the page is placed with what stands before a press: only what a press opens is left out, and the command box cuts no line', () => {
    const rest = LOOK_CSS.split('\n').filter((l) => l.includes('[data-rest]')).join('\n')
    expect(rest).not.toContain('.lk-ac-more')
    expect(rest).toContain('.lk-ac-lines')
    expect(rest).toContain('.lk-mc .lk-sub-note')
    expect(rest).not.toContain('.lk-nd[data-rest] .lk-sub-note')
    // Whole lines of 15px inside 6px of padding and 1px of edge on each side.
    expect(LOOK_CSS).toContain('.lk-root .lk-ac-out { margin: 0; max-height: calc(8 * 15px + 14px);')
  })

  it('the Restoring cover shows every session ticked', () => {
    const chips = D.CARDS.slice(0, 4).map((c) => ({ name: c.name, machine: c.machine, color: c.color, provider: c.harness as never }))
    const el = show(<RestoringPart chips={chips} />)
    const drawn = Array.from(el.querySelectorAll<HTMLElement>('.sc-chip'))
    expect(drawn.length).toBe(4)
    expect(drawn.every((c) => c.dataset.st === 'ready' && c.hasAttribute('data-tick'))).toBe(true)
    expect(chips.every((c) => el.textContent!.includes(c.name))).toBe(true)
    // The cover's own waiting part, at its end: the word and the number of sessions that are back.
    const part = $('restoring-part-wait')!
    expect(part.getAttribute('data-wait-form')).toBe('cover')
    expect(part.getAttribute('data-s')).toBe('done')
    expect(part.querySelector('.wt-light')).not.toBeNull()
    expect(part.querySelector('output')?.textContent).toBe('Restoring')
    expect(part.textContent).toContain('4')
  })

  it('a machine\'s card shows its name, its state, its system, how many sessions run there and how many accounts it has', () => {
    const el = show(<MachineCardPart name="build-server" kind="linux" tone="ok" word="Reachable" facts={['Rocky Linux 9', 'x86-64']} sessions={['Search index', 'Deploy scripts']} accounts={1}><i data-testid="under">x</i></MachineCardPart>)
    expect($('machine-card-part-name')!.textContent).toBe('build-server')
    expect(el.textContent).toContain('Reachable')
    expect(el.textContent).toContain('Rocky Linux 9')
    expect(el.textContent).toContain(sessionsCountText(2))
    expect($('machine-card-part-accounts')!.textContent).toBe(accountsCountText(1))
    expect($('under')).not.toBeNull()
    const bare = show(<MachineCardPart name="data-box" kind="linux" tone="ok" word="Reachable" facts={[]} sessions={[]} />)
    expect($('machine-card-part-accounts')).toBeNull()
    expect(bare.textContent).toContain('data-box')
  })

  it('the title bar has the app\'s name, and a Mac\'s three lights in place of the window buttons', () => {
    let el = show(<TitleBarPart />)
    expect(el.textContent).toContain(APP_NAME)
    expect($('title-bar-part-lights')).toBeNull()
    el = show(<TitleBarPart mac />)
    expect($('title-bar-part-lights')!.querySelectorAll('i').length).toBe(3)
    expect(el.textContent).toContain(APP_NAME)
  })

  it('a saved config\'s row is one image with a name, in its own colour and with its assistant\'s mark', () => {
    const el = show(<SavedRowPart name="Staging API" color="#74b2f5" harness={D.OTHER as never} label="A saved config: Staging API" />)
    expect(el.getAttribute('role')).toBe('img')
    expect(el.getAttribute('aria-label')).toBe('A saved config: Staging API')
    expect(el.style.getPropertyValue('--own')).toBe('#74b2f5')
    expect(el.dataset.harness).toBe(D.OTHER)
    expect(el.querySelector('.q2-name')!.textContent).toBe('Staging API')
  })

  it('a session card can be the open one, and can be ticked; neither by default', () => {
    const card = (extra: object) => show(<SessionCardPart name="Search index" state="working" conn="helper" machine="build-server" harness={D.MAIN as never} color="#9a8cf0" label="Search index" {...extra} />)
    let el = card({})
    expect(el.hasAttribute('aria-current')).toBe(false)
    expect(el.hasAttribute('data-tick')).toBe(false)
    el = card({ current: true, ticked: true })
    expect(el.getAttribute('aria-current')).toBe('true')
    expect(el.hasAttribute('data-tick')).toBe(true)
  })

  it('a terminal\'s card has no line for a context bar, as the sidebar\'s card has none', () => {
    const card = (harness: string) => show(<SessionCardPart name="Search index" state="idle" conn="helper" machine="build-server" harness={harness} color="#9a8cf0" label="Search index" contextPercent={40} />)
    expect(card(D.MAIN).querySelector('.cd-bar')).not.toBeNull()
    expect(card('shell').querySelector('.cd-bar')).toBeNull()
  })

  it('a status line with no figure draws no empty place for one', () => {
    const line = (figure: string) => show(<StatusLinePart label="" account={D.ACCOUNT} figure={figure} contextPercent={38} meters={[{ label: '5h', percent: 12 }]} controls={[]} />)
    expect(Array.from(line('380k / 1.0m').querySelectorAll('.tabular-nums')).some((x) => x.textContent === '380k / 1.0m')).toBe(true)
    expect(Array.from(line('').querySelectorAll('span')).filter((x) => x.className === 'tabular-nums shrink-0' && x.textContent === '')).toEqual([])
  })
})

describe('what the picture names', () => {
  it('the account, the computer and the machine are the drawing\'s examples', () => {
    expect(D.ACCOUNT.name).toBe('jane@example.com')
    expect(D.COMPUTER).toBe('STUDIO-PC')
    expect(D.MACHINE).toBe('build-server')
    expect([...D.SWITCH_FREE, ...D.SWITCH_USED].every((r) => r.name.endsWith('@example.com'))).toBe(true)
  })

  it('the model names and the effort words are read from the app\'s own list', () => {
    const labels = (registry.models as Array<{ id: string; label?: string }>).map((m) => m.label ?? m.id)
    expect(D.MAIN).not.toBe(D.OTHER)
    expect(labels).toContain(D.MODEL[D.MAIN])
    expect(labels).toContain(D.MODEL[D.OTHER])
    expect((registry.effortLevels as Array<{ label: string }>).map((e) => e.label)).toContain(D.EFFORT.high)
  })

  it('every session of the picture has its own name and colour', () => {
    expect(new Set(D.CARDS.map((c) => c.name)).size).toBe(D.CARDS.length)
    expect(new Set(D.CARDS.map((c) => c.id)).size).toBe(D.CARDS.length)
    expect(D.CARDS.every((c) => /^#[0-9a-f]{6}$/i.test(c.color))).toBe(true)
  })
})

describe('the views are views only', () => {
  const sources = LOOK_FILES.map((f) => ({ f, src: read(`${LOOK_DIR}/${f}`) }))
  const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('there are views to read', () => {
    expect(LOOK_FILES).toEqual(expect.arrayContaining(['WhatsNewLook.tsx', 'FinishLook.tsx', 'MachineWindowLook.tsx', 'NotSetUpLook.tsx', 'AppPicture.tsx', 'LookFrame.tsx']))
  })

  it('no view imports a store or names the bridge', () => {
    for (const { f, src } of sources) {
      expect(/from\s+['"][^'"]*\/stores\//.test(code(src)), `${f} imports a store`).toBe(false)
      expect(/electronAPI|ipcRenderer|window\.electron/.test(code(src)), `${f} names the bridge`).toBe(false)
    }
  })

  it('the hooks of the app a view calls read no state of it: the theme\'s, and the one that keeps Tab inside', () => {
    const allowed = new Set([
      'useState', 'useEffect', 'useLayoutEffect', 'useRef', 'useMemo', 'useCallback', 'useId',
      // useContainFocus is the keyboard half of a surface that covers the window (onboarding/contain-focus.ts): the DOM only.
      'useResolvedTheme', 'useContainFocus', 'useLockup', 'useGrowth', 'useMachineAnswer',
    ])
    const own = new Set(['useLockup', 'useGrowth', 'useMachineAnswer'])
    for (const { f, src } of sources) {
      const called = [...code(src).matchAll(/\buse[A-Z]\w*(?=\s*[(<])/g)].map((m) => m[0])
      expect(called.filter((h) => !allowed.has(h)), f).toEqual([])
    }
    // The three hooks of the views' own are defined here, not taken from the app.
    const all = sources.map((s) => code(s.src)).join('\n')
    for (const h of own) expect(new RegExp(`export function ${h}\\(`).test(all), h).toBe(true)
  })

  it('a view never looks at which assistant it draws: no assistant is named in a view or its styles', () => {
    const names = [D.MAIN, D.OTHER].map((id) => new RegExp(`['"\`]${id}['"\`]`, 'i'))
    for (const { f, src } of sources) for (const re of names) expect(re.test(code(src)), `${f} names an assistant`).toBe(false)
  })

  it('a view exports by name', () => {
    for (const { f, src } of sources) expect(/^export default /m.test(src), f).toBe(false)
  })

  it('one style file, taken in by the views that stand alone and by the frame', () => {
    expect(fs.readdirSync(path.join(ROOT, LOOK_DIR)).filter((f) => f.endsWith('.css'))).toEqual(['look.css'])
    for (const f of ['LookFrame.tsx', 'MachineWindowLook.tsx', 'NotSetUpLook.tsx']) expect(read(`${LOOK_DIR}/${f}`)).toContain("import './look.css'")
  })
})

describe('the style file of the views', () => {
  const bare = LOOK_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
  /** Every rule as [selector, declarations], the ones inside an at-rule included. */
  const rules = [...bare.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2].trim()] as const).filter(([sel]) => sel !== '')

  it('is read, and has rules', () => {
    expect(rules.length).toBeGreaterThan(200)
  })

  it('every rule is inside the views: nothing here can restyle the app', () => {
    const loose = rules.flatMap(([sel]) => sel.split(/,(?![^(]*\))/).map((s) => s.trim())).filter((s) => !/^(\.lk-root\b|:where\(\.lk-root\)|\[data-theme="light"\] \.lk-root\b)/.test(s))
    expect(loose).toEqual([])
  })

  it('names no serif font', () => {
    expect(/(^|[^-\w])serif\b/i.test(bare.replace(/sans-serif/gi, ''))).toBe(false)
    expect(/Georgia|Times|Garamond|Palatino/i.test(bare)).toBe(false)
  })

  it('takes every colour of a text and a ground from the app\'s tokens, so the light theme follows', () => {
    expect(bare.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([])
    const plain = rules.flatMap(([sel, body]) => [...body.matchAll(/(?:^|;)\s*(color|background|background-color|border-color|fill|stroke)\s*:\s*([^;]+)/g)]
      .filter((m) => /rgba?\(\s*\d/.test(m[2]) && !sel.includes('.lk-pic-dim') && !/gradient\(/.test(m[2]))
      .map((m) => `${sel} { ${m[1]}: ${m[2]} }`))
    expect(plain).toEqual([])
  })

  it('says again for the light theme what the drawing wrote in plain dark', () => {
    const light = rules.filter(([sel]) => sel.startsWith('[data-theme="light"]'))
    expect(light.length).toBeGreaterThan(5)
    expect(light.some(([sel]) => sel.includes('.lk-pic-dim'))).toBe(true)
  })

  it('stands still for a person who asked for less motion: every part that moves is named there', () => {
    const block = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\}\s*$/.exec(bare)
    expect(block).not.toBeNull()
    const still = block![1]
    expect(/transition:\s*none\s*!important/.test(still)).toBe(true)
    const outside = bare.slice(0, bare.indexOf('@media (prefers-reduced-motion'))
    const moving = [...outside.matchAll(/([^{}@]+)\{([^{}]*)\}/g)]
      .filter((m) => /(?:^|;)\s*transition\s*:(?!\s*none)/.test(m[2]))
      .flatMap((m) => m[1].split(',').map((s) => s.trim()))
      .filter((s) => !s.includes('[data-up]'))
    expect(moving.length).toBeGreaterThan(3)
    for (const sel of moving) expect(still.includes(sel), `${sel} moves and is not stilled`).toBe(true)
    expect(/(?:^|;|\{)\s*animation\s*:(?!\s*none)/.test(outside)).toBe(false)
    expect(outside.includes('@keyframes')).toBe(false)
  })

  it('grows between the drawn sizes by one number, and has no step at a width', () => {
    expect(bare).toContain('var(--lk-k)')
    expect(/@media[^{]*(min|max)-(width|height)/.test(bare)).toBe(false)
  })
})
