// @vitest-environment jsdom
/**
 * The Orchestration preview page (2.1.3-beta.39). The page under the view id
 * 'cloud-agents' keeps its file and its place on the rail and is, from this
 * beta, the owner's clickable preview of an orchestrated project. It draws an
 * empty box in the stage colour while the pane loads (no text, no spinner), then
 * the pane; the pane's header holds Earlier agents, when the user saved any, and
 * Close, which asks the app to go back to the sessions. The pane is loaded with
 * React.lazy from its named export, so three, the pane and its stylesheet are in
 * one chunk the app fetches when this page is first shown; the page is still the
 * sole default export of its file.
 *
 * One glyph, the preview's flow glyph, is drawn once, in page-tab-meta.tsx, and
 * used by the rail, the tab and the pane's header.
 */
import React from 'react'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { FLOW_PATH, PAGE_TAB_META } from '../../../src/renderer/page-tab-meta'
import { allByRole } from './orchestration-preview/dom'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: CloudAgentsPage } = await import('../../../src/renderer/components/CloudAgentsPage')

const ROOT = resolve(__dirname, '../../..')
const RENDERER = join(ROOT, 'src/renderer')
const api = (window as any).electronAPI.cloudAgent as Record<string, { mockImplementation: (f: (...a: unknown[]) => unknown) => void; mockClear?: () => void }>
const SAVED = [
  { id: 'ca-1', name: 'Nightly tidy', prompt: 'Tidy the imports', status: 'stopped', at: 2, hasOutput: true },
  { id: 'ca-2', name: 'Docs', prompt: 'Write the docs', status: 'completed', at: 4, hasOutput: false },
]

let container: HTMLDivElement
let root: Root
let closed: ReturnType<typeof vi.fn>
const q = (selector: string) => container.querySelector<HTMLElement>(selector)
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
/** Waits for the lazy chunk: a module import settles on a later turn than a microtask. */
const loaded = async () => {
  for (let i = 0; i < 100 && !q('.nc'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
  await flush()
}
const draw = async (props: { onClose?: () => void } = { onClose: closed }) => {
  await act(async () => { root.render(<CloudAgentsPage {...props} />) })
  await loaded()
}

beforeEach(() => {
  closed = vi.fn()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  api.list.mockImplementation(() => Promise.resolve([]))
})

describe('the page while its pane loads, and after', () => {
  // First in the file on purpose: the lazy pane is fetched once per module, so only the first draw
  // can show the box that stands in for it.
  it('draws an empty box in the stage colour first (no text, no spinner), then the pane in its place', async () => {
    act(() => { root.render(<CloudAgentsPage onClose={closed} />) })
    const box = q('[data-testid="orchestration-preview-fallback"]')!
    expect(box).not.toBeNull()
    expect(q('.nc')).toBeNull()
    expect(box.textContent).toBe('')
    expect(box.children).toHaveLength(0)
    expect(box.style.background).toBe('var(--surface-stage)')
    await loaded()
    expect(q('[data-testid="orchestration-preview-fallback"]')).toBeNull()
    expect(q('.nc h1')!.textContent).toBe('Advanced Orchestration Preview')
  })

  it('keeps the page\'s own test id and a flex column root that gives the pane its height', async () => {
    await draw()
    const page = q('[data-testid="cloud-agents-page"]')!
    expect(page.className).toMatch(/\bflex-1\b/)
    expect(page.className).toMatch(/\bmin-h-0\b/)
    expect(page.className).toMatch(/\bflex-col\b/)
    expect(page.querySelector('.nc')).not.toBeNull()
  })

  it('says nothing of the retirement: the line left the page', async () => {
    await draw()
    expect(q('[data-testid="cloud-agents-retired"]')).toBeNull()
    expect(container.textContent).not.toMatch(/being replaced in 2\.2/i)
  })

  it('asks main for the saved list once, and for nothing else', async () => {
    for (const f of Object.values(api)) f.mockClear?.()
    await draw()
    const asked = Object.entries(api).filter(([, f]) => ((f as { mock?: { calls: unknown[] } }).mock?.calls.length ?? 0) > 0).map(([name]) => name)
    expect(asked).toEqual(['list'])
  })
})

describe('the pane\'s header holds Earlier agents and Close', () => {
  it('has no Earlier agents for a user who saved none, and a Close', async () => {
    api.list.mockImplementation(() => Promise.resolve([]))
    await draw()
    expect(document.body.querySelector('[data-testid="earlier-agents-open"]')).toBeNull()
    expect(q('.nc-bar [aria-label="Close"]')).not.toBeNull()
  })

  it('has Earlier agents with its count, before Close, when the user saved agents', async () => {
    api.list.mockImplementation(() => Promise.resolve(SAVED))
    await draw()
    const bar = q('.nc-bar')!
    const open = bar.querySelector<HTMLElement>('[data-testid="earlier-agents-open"]')!
    expect(open).not.toBeNull()
    expect(bar.querySelector('[data-testid="earlier-agents-count"]')!.textContent).toBe('2')
    const close = bar.querySelector<HTMLElement>('[aria-label="Close"]')!
    const order = [...bar.querySelectorAll('[data-testid="earlier-agents-open"], [aria-label="Close"]')]
    expect(order).toEqual([open, close])
    expect(open.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('Close asks the app to go back to the sessions, once, and says so on hover', async () => {
    await draw()
    const close = q('.nc-bar [aria-label="Close"]')!
    expect(close.getAttribute('title')).toBe('Close (back to sessions)')
    expect(close.tagName).toBe('BUTTON')
    await act(async () => { close.click() })
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('has no Close when nothing is handed to close it, as PageFrame has none', async () => {
    await draw({})
    expect(q('.nc-bar [aria-label="Close"]')).toBeNull()
  })

  it('opens the Earlier agents dialog over the page, drawn outside the pane, whose box would clip and restyle it', async () => {
    api.list.mockImplementation(() => Promise.resolve(SAVED))
    await draw()
    await act(async () => { q('[data-testid="earlier-agents-open"]')!.click() })
    await flush()
    const overlay = document.body.querySelector<HTMLElement>('[data-testid="earlier-agents-overlay"]')!
    expect(overlay).not.toBeNull()
    expect(overlay.closest('.nc')).toBeNull()
    expect(container.contains(overlay)).toBe(false)
    expect(overlay.parentElement).toBe(document.body)
    expect(document.body.querySelector('[data-testid="earlier-agents-dialog"] h2')!.textContent).toBe('Earlier agents')
  })
})

describe('Escape belongs to what is on top', () => {
  const key = (el: Element, k: string) => act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })

  it('closes the Earlier agents dialog first when a card is selected behind it: the detail stays, focus goes back to the entry', async () => {
    api.list.mockImplementation(() => Promise.resolve(SAVED))
    await draw()
    await act(async () => { allByRole(container, 'button', { name: /^Person · Maya/ })[0].click() })
    expect(allByRole(container, 'button', { name: /^Close details/ })).toHaveLength(1)
    const opener = q('[data-testid="earlier-agents-open"]')!
    opener.focus()
    await act(async () => { opener.click() })
    await flush()
    const dialog = document.body.querySelector('[data-testid="earlier-agents-dialog"]')
    expect(dialog).not.toBeNull()
    // The key as a person sends it: from the control that has focus inside the dialog.
    expect(dialog!.contains(document.activeElement)).toBe(true)
    await key(document.activeElement!, 'Escape')
    expect(document.body.querySelector('[data-testid="earlier-agents-dialog"]')).toBeNull()
    expect(allByRole(container, 'button', { name: /^Close details/ })).toHaveLength(1)
    expect(document.activeElement).toBe(opener)
  })

  it('still closes the detail with Escape when nothing is on top of the pane', async () => {
    await draw()
    await act(async () => { allByRole(container, 'button', { name: /^Person · Maya/ })[0].click() })
    expect(allByRole(container, 'button', { name: /^Close details/ })).toHaveLength(1)
    await key(document.activeElement!, 'Escape')
    expect(allByRole(container, 'button', { name: /^Close details/ })).toHaveLength(0)
  })
})

describe('what the page imports', () => {
  const source = (rel: string) => readFileSync(join(RENDERER, rel), 'utf8')
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.(tsx?)$/.test(e.name) ? [join(dir, e.name)] : []))
  const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

  it('CloudAgentsPage.tsx is the sole default export of its file and exports nothing else', () => {
    const text = code(source('components/CloudAgentsPage.tsx'))
    expect(text.match(/\bexport\s+default\b/g)).toHaveLength(1)
    expect(text.match(/\bexport\b/g)).toHaveLength(1)
  })

  it('imports the pane only through lazy(), from its named export', () => {
    const text = code(source('components/CloudAgentsPage.tsx'))
    expect(text).not.toMatch(/^\s*import\b[^;\n]*from\s*['"][^'"]*orchestration-preview/m)
    expect(text).toMatch(/lazy\(\s*\(\)\s*=>\s*import\(\s*['"]\.\/orchestration-preview\/OrchestrationPreview['"]\s*\)/)
    expect(text).toMatch(/\.OrchestrationPreview\b/)
    expect(text).toMatch(/<Suspense\b/)
  })

  it('no file outside the folder imports the pane, three or the stylesheet statically', () => {
    const folder = join(RENDERER, 'components/orchestration-preview')
    const outside = files(RENDERER).filter((f) => !f.startsWith(folder))
    const staticImport = /(?:^|\n)\s*(?:import|export)\b[^;\n]*from\s*['"][^'"]*orchestration-preview[^'"]*['"]|(?:^|\n)\s*import\s*['"][^'"]*orchestration-preview[^'"]*['"]/
    expect(outside.filter((f) => staticImport.test(code(readFileSync(f, 'utf8')))).map((f) => relative(ROOT, f))).toEqual([])
    const dynamic = outside.filter((f) => /\bimport\(\s*['"][^'"]*orchestration-preview/.test(code(readFileSync(f, 'utf8')))).map((f) => relative(ROOT, f).replace(/\\/g, '/'))
    expect(dynamic).toEqual(['src/renderer/components/CloudAgentsPage.tsx'])
    expect(outside.filter((f) => /from\s*['"]three(?:\/[^'"]*)?['"]/.test(code(readFileSync(f, 'utf8')))).map((f) => relative(ROOT, f))).toEqual([])
  })
})

describe('one glyph, drawn once', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))
  const CLOUD = 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z'

  it('the flow glyph\'s drawing is in page-tab-meta.tsx alone', () => {
    expect(FLOW_PATH).toMatch(/^M2 9h6v6H2z/)
    const holding = files(RENDERER).filter((f) => readFileSync(f, 'utf8').includes(FLOW_PATH)).map((f) => relative(RENDERER, f).replace(/\\/g, '/'))
    expect(holding).toEqual(['page-tab-meta.tsx'])
  })

  // The cloud glyph is also drawn by the dead Agent Hub onboarding, which the next change deletes.
  it('the cloud glyph is gone from the rail and the tab', () => {
    for (const rel of ['components/sidebar/SidebarNav.tsx', 'page-tab-meta.tsx']) expect(readFileSync(join(RENDERER, rel), 'utf8'), rel).not.toContain(CLOUD)
  })

  it('the rail, the tab and the pane\'s header each draw it, by its one component', () => {
    const read = (rel: string) => readFileSync(join(RENDERER, rel), 'utf8')
    expect(read('components/sidebar/SidebarNav.tsx')).toMatch(/<FlowIcon\b/)
    expect(read('page-tab-meta.tsx')).toMatch(/'cloud-agents':\s*\{\s*label:\s*'Orchestration preview',\s*icon:\s*<FlowIcon\b/)
    expect(read('components/orchestration-preview/OrchestrationPreview.tsx')).toMatch(/<FlowIcon\b/)
  })

  it('the tab reads Orchestration preview', () => {
    expect(PAGE_TAB_META['cloud-agents']!.label).toBe('Orchestration preview')
  })
})
