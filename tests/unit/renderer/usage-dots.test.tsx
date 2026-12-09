// @vitest-environment jsdom
/**
 * 2.1.3-beta.31, lane L14 (nubbymong/aicc_planning#534): the usage dots are
 * one shared module. The bottom bar's minimal mode draws the module's dots,
 * so the Accounts page, which draws the same module, shows the same pixels.
 *
 * The claims pinned here:
 *  - every dot the bottom bar draws (each traffic-light state, the pending
 *    ring, the no-reading ring) is, attribute for attribute, the module's dot
 *    drawn with the same words;
 *  - the bottom bar keeps no private dot of its own (one module, not two
 *    copies that drift);
 *  - each state keeps the shape and size it had before the move;
 *  - the no-reading ring keeps the bottom bar's words unless told what has no
 *    reading.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import * as fs from 'node:fs'
import * as path from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [] }
const profilesState: any = { profiles: [] }
const settingsState: any = { settings: {} }

vi.mock('../../../src/renderer/stores/sessionStore', () => ({ useSessionStore: (sel: any) => sel(sessionState) }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({ useAccountProfilesStore: (sel: any) => sel(profilesState) }))
vi.mock('../../../src/renderer/stores/settingsStore', () => ({ useSettingsStore: (sel: any) => sel(settingsState) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: MultiAccountStatusline, ragFor: footerRagFor } = await import('../../../src/renderer/components/MultiAccountStatusline')
const { UsageDot, PendingDot, NoReadingDot, ragFor, DOT_SIZE } = await import('../../../src/renderer/components/usage-dots')
const { RightBar } = await import('../../../src/renderer/components/RightBar')

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  profilesState.profiles = [
    { id: 'p1', accountEmail: 'a@x.com', name: '', isPrimary: true, createdAt: 0 },
    { id: 'p2', accountEmail: 'jane.doe@example.com', name: '', createdAt: 0 },
  ]
  settingsState.settings = { accountAliases: {}, accountColourOverrides: {}, footerAccountDisplay: 'dots' }
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const renderFooter = () => act(() => { root.render(createElement(MultiAccountStatusline)) })

/** The module's own dot, drawn alone, as the Accounts page draws it. */
function drawAlone(el: ReactElement): Element {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const r = createRoot(host)
  act(() => { r.render(el) })
  const out = host.firstElementChild!.cloneNode(true) as Element
  act(() => { r.unmount() })
  host.remove()
  return out
}

const PAST = '2000-01-01T00:00:00Z'
const FUTURE = '2999-01-01T00:00:00Z'
const b = (key: string, label: string, percent: number, resetsAt = FUTURE) =>
  ({ key, label, group: key.startsWith('session') ? 'session' : 'weekly', percent, resetsAt, severity: 'normal' })

describe('the bottom bar draws the shared dots, pixel for pixel', () => {
  it('a usage dot in each of the three states', () => {
    sessionState.sessions = [
      // Weekly 75: amber usage dot, and a red Fable dot.
      { id: '1', label: 'x', status: 'working', accountEmail: 'a@x.com',
        usageBuckets: [b('session:', '5h', 10), b('weekly_all:', 'Weekly', 75), b('weekly:Fable', 'Fable', 95)] },
      // Everything low: a green usage dot.
      { id: '2', label: 'y', status: 'working', accountEmail: 'jane.doe@example.com',
        usageBuckets: [b('session:', '5h', 5), b('weekly_all:', 'Weekly', 12)] },
    ]
    renderFooter()
    const drawn = [...container.querySelectorAll('[data-testid="account-usage-dot"]')]
    expect(drawn.map((d) => d.getAttribute('data-rag')).sort()).toEqual(['amber', 'green', 'red'])
    for (const d of drawn) {
      const alone = drawAlone(createElement(UsageDot, {
        rag: d.getAttribute('data-rag') as 'green' | 'amber' | 'red',
        title: d.getAttribute('title')!,
        label: d.getAttribute('aria-label')!,
      }))
      expect(d.outerHTML).toBe(alone.outerHTML)
    }
  })

  it('the pending ring', () => {
    settingsState.settings.statusLineEnabled = true
    sessionState.sessions = [
      { id: '1', label: 'x', status: 'working', accountEmail: 'a@x.com' },
      { id: '2', label: 'y', status: 'working', accountEmail: 'jane.doe@example.com' },
    ]
    renderFooter()
    const drawn = [...container.querySelectorAll('[data-testid="account-usage-dot-pending"]')]
    expect(drawn.length).toBe(2)
    const alone = drawAlone(createElement(PendingDot))
    for (const d of drawn) expect(d.outerHTML).toBe(alone.outerHTML)
  })

  it('the no-reading ring', () => {
    sessionState.sessions = [
      { id: '1', label: 'x', status: 'working', accountEmail: 'a@x.com',
        usageBuckets: [b('session:', '5h', 40, PAST), b('weekly_all:', 'Weekly', 30, PAST)] },
      { id: '2', label: 'y', status: 'working', accountEmail: 'jane.doe@example.com',
        usageBuckets: [b('session:', '5h', 5)] },
    ]
    renderFooter()
    const drawn = [...container.querySelectorAll('[data-testid="account-usage-dot-no-reading"]')]
    expect(drawn.length).toBe(1)
    const alone = drawAlone(createElement(NoReadingDot, { title: drawn[0].getAttribute('title')! }))
    expect(drawn[0].outerHTML).toBe(alone.outerHTML)
  })

  it('a dot in the right bar is the bottom bar\'s dot, for the same reading', () => {
    sessionState.sessions = [
      { id: '1', label: 'x', status: 'working', accountEmail: 'a@x.com',
        usageBuckets: [b('session:', '5h', 10), b('weekly_all:', 'Weekly', 75)] },
      { id: '2', label: 'y', status: 'working', accountEmail: 'jane.doe@example.com',
        usageBuckets: [b('session:', '5h', 40, PAST), b('weekly_all:', 'Weekly', 30, PAST)] },
    ]
    settingsState.settings.statusLineEnabled = true
    renderFooter()
    const footerUsage = container.querySelector('[data-testid="account-usage-dot"]')!
    const footerNone = container.querySelector('[data-testid="account-usage-dot-no-reading"]')!
    // The Accounts page's bar draws the module's dots inside its body.
    const host = document.createElement('div')
    document.body.appendChild(host)
    const r = createRoot(host)
    act(() => {
      r.render(createElement(RightBar, { mode: 'details', title: 'Work', accent: '#3ba8d4', onClose: () => {} },
        createElement(UsageDot, { rag: footerUsage.getAttribute('data-rag') as 'amber', title: footerUsage.getAttribute('title')!, label: footerUsage.getAttribute('aria-label')! }),
        createElement(NoReadingDot, { title: footerNone.getAttribute('title')! }),
        createElement(PendingDot)))
    })
    const body = host.querySelector('[data-testid="right-bar-body"]')!
    expect(body.querySelector('[data-testid="account-usage-dot"]')!.outerHTML).toBe(footerUsage.outerHTML)
    expect(body.querySelector('[data-testid="account-usage-dot-no-reading"]')!.outerHTML).toBe(footerNone.outerHTML)
    expect(body.querySelector('[data-testid="account-usage-dot-pending"]')!.outerHTML)
      .toBe(drawAlone(createElement(PendingDot)).outerHTML)
    act(() => { r.unmount() })
    host.remove()
  })

  it('the bottom bar keeps no dot of its own: it imports the module\'s', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/components/MultiAccountStatusline.tsx'), 'utf8')
    expect(src).toMatch(/import \{[^}]*\bUsageDot\b[^}]*\} from '\.\/usage-dots'/)
    expect(src).toMatch(/import \{[^}]*\bPendingDot\b[^}]*\} from '\.\/usage-dots'/)
    expect(src).toMatch(/import \{[^}]*\bNoReadingDot\b[^}]*\} from '\.\/usage-dots'/)
    expect(src).not.toMatch(/function (UsageDot|PendingDot|NoReadingDot)\b/)
    expect(src).not.toMatch(/function ragFor\b|const RAG_(TOKEN|WORD)\b/)
    // One threshold rule: the bottom bar's ragFor is the module's.
    expect(footerRagFor).toBe(ragFor)
  })
})

describe('each dot keeps the shape and size it had in the bottom bar', () => {
  // The markup the bottom bar's private dots wrote before the move, word for
  // word: 9 px and round; green a hollow ring, amber half filled, red solid
  // with a halo; the pending and no-reading rings dashed and colourless, and
  // only the pending one shimmers.
  const tag = (attrs: string, style: string) => `<span ${attrs} style="width:9px;height:9px;border-radius:999px;${style}"></span>`
  it('a usage dot in each state', () => {
    expect(DOT_SIZE).toBe(9)
    expect(renderToStaticMarkup(createElement(UsageDot, { rag: 'green', title: 'T', label: 'L' }))).toBe(tag(
      'role="img" aria-label="L" title="T" data-testid="account-usage-dot" data-rag="green"',
      'border:1.5px solid var(--color-green);flex:none;background:transparent;display:inline-block'))
    expect(renderToStaticMarkup(createElement(UsageDot, { rag: 'amber', title: 'T', label: 'L' }))).toBe(tag(
      'role="img" aria-label="L" title="T" data-testid="account-usage-dot" data-rag="amber"',
      'border:1.5px solid var(--color-yellow);flex:none;background-color:transparent;background-image:linear-gradient(180deg, transparent 0 50%, var(--color-yellow) 50% 100%);display:inline-block'))
    expect(renderToStaticMarkup(createElement(UsageDot, { rag: 'red', title: 'T', label: 'L' }))).toBe(tag(
      'role="img" aria-label="L" title="T" data-testid="account-usage-dot" data-rag="red"',
      'border:1.5px solid var(--color-red);flex:none;background:var(--color-red);box-shadow:0 0 0 2.5px color-mix(in srgb, var(--color-red) 22%, transparent);display:inline-block'))
  })

  it('the pending ring and the no-reading ring', () => {
    expect(renderToStaticMarkup(createElement(PendingDot))).toBe(tag(
      // planning #533 (L5.5): RateLimitBarPending's words; no wait for the status line is claimed.
      'role="img" aria-label="no reading yet" title="No reading yet; it shows once the session reports one" data-testid="account-usage-dot-pending" class="statusline-pending-track"',
      'border:1.5px dashed var(--text-muted);background:transparent;flex:none;display:inline-block'))
    expect(renderToStaticMarkup(createElement(NoReadingDot, { title: 'T' }))).toBe(tag(
      'role="img" aria-label="no reading since its reset" title="T" data-testid="account-usage-dot-no-reading"',
      'border:1.5px dashed var(--text-muted);background:transparent;flex:none;display:inline-block'))
  })
})

describe('the words on a dot', () => {
  it('the one band rule: green under 50, amber from 50, red from 90', () => {
    expect([49, 50, 69, 70, 89, 90].map(ragFor)).toEqual(['green', 'amber', 'amber', 'amber', 'amber', 'red'])
  })

  it('the no-reading ring says the bottom bar\'s words unless told what has no reading', () => {
    expect(drawAlone(createElement(NoReadingDot, { title: 'Weekly' })).getAttribute('aria-label')).toBe('no reading since its reset')
    const web = drawAlone(createElement(NoReadingDot, { title: 'No web session', label: 'no web session' }))
    expect(web.getAttribute('aria-label')).toBe('no web session')
    expect(web.getAttribute('title')).toBe('No web session')
  })
})
