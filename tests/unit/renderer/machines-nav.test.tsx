// @vitest-environment jsdom
//
// The Machines page's place in the app (2.1.3-beta.6, plan section C.1): a
// button in the nav rail's first group (beside Cloud Agents, Insights and
// Tokenomics), a page tab with its own label and icon, a tips usage id so the
// tip stops once the page has been opened, and the surface sweep that ships with
// the page (the Feature Guide reference text and the tip).
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn() }))

const { default: SidebarNav } = await import('../../../src/renderer/components/sidebar/SidebarNav')
const { PAGE_TAB_META } = await import('../../../src/renderer/page-tab-meta')
const { VIEW_FEATURE_IDS, knownFeatureIds } = await import('../../../src/renderer/stores/tipsStore')
const { TIPS_LIBRARY } = await import('../../../src/renderer/tips-library')
const { APP_KNOWLEDGE_SECTIONS } = await import('../../../src/shared/app-knowledge')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')

const props = { currentView: 'sessions' as any, insightsStatus: null, insightsMessage: null }

let container: HTMLDivElement
let root: Root
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useAccountProfilesStore.setState({ profiles: [] })
})

function railOrder(collapsed: boolean): string[] {
  act(() => root.render(React.createElement(SidebarNav, { ...props, onViewChange: () => {}, collapsed } as any)))
  const rail = container.querySelector('[data-tour="nav-rail"]')!
  return Array.from(rail.children).map((c) => c.getAttribute('data-tour') ?? (c.getAttribute('aria-hidden') ? 'divider' : c.getAttribute('aria-label') ?? '?'))
}

describe('Machines in the nav rail', () => {
  // nubbymong/aicc_planning#499: Accounts follows Machines, the two separate
  // pages side by side, before the divider.
  it('sits in the first group, right after Tokenomics, with Accounts after it and before the divider', () => {
    const order = railOrder(false)
    expect(order.slice(0, 6)).toEqual(['nav-cloud-agents', 'nav-insights', 'nav-tokenomics', 'nav-machines', 'nav-accounts', 'divider'])
    expect(order.indexOf('nav-machines')).toBeLessThan(order.indexOf('nav-vision'))
  })

  it('sits in the same place when the rail is collapsed', () => {
    const order = railOrder(true)
    expect(order.slice(0, 6)).toEqual(['nav-cloud-agents', 'nav-insights', 'nav-tokenomics', 'nav-machines', 'nav-accounts', 'divider'])
  })

  it('is named Machines, and opens the machines view when pressed', () => {
    const onViewChange = vi.fn()
    act(() => root.render(React.createElement(SidebarNav, { ...props, onViewChange } as any)))
    const button = container.querySelector('[data-tour="nav-machines"]') as HTMLButtonElement
    expect(button.getAttribute('aria-label')).toBe('Machines')
    act(() => { button.click() })
    expect(onViewChange).toHaveBeenCalledWith('machines')
  })

  it('has a page tab with its own label and icon', () => {
    expect(PAGE_TAB_META.machines?.label).toBe('Machines')
    expect(PAGE_TAB_META.machines?.icon).toBeTruthy()
  })

  it('the app renders the page for the machines view and tells it when its tab is the one showing', () => {
    // jsdom cannot mount the whole app; pin the one line that wires the page in. Without
    // the page the tab is empty; without `active` (it defaults to true) the page would
    // stop reading again when its tab comes back to the front; without `focusMachine` the
    // Accounts page's Open on a machine would show nothing (machines-focus.test.tsx); without
    // `onClose` the page header has no close cross (lane V2, review finding 6).
    const app = readFileSync(resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(app).toMatch(/if \(v === 'machines'\) return <MachinesPage active=\{view === 'machines'\} focusMachine=\{machineFocus\.focus\} onClose=\{\(\) => setView\('sessions'\)\} \/>/)
    expect(app).toMatch(/import MachinesPage from '\.\/components\/MachinesPage'/)
  })
})

describe('the expanded rail fits the sidebar (Machines made it one button longer)', () => {
  // jsdom does no layout, so these tests pin the classes that make the row fit and redo
  // the arithmetic; the width itself is checked by eye on the VM UI check at 256, 230 and
  // 200 (the narrowest), with two accounts so the Account button shows, and once at UI
  // scale 1.3 at 200. The numbers below are at the default UI scale (16px root font) unless
  // a test says otherwise.
  // The expanded buttons are flex-1. Without min-w-0 each is at least its 20px icon wide:
  // ten of them need about 221px (200, ten 2px gaps and the 1px divider) of the W - 17 the
  // row has (the border and the padding come off), so with the current gap-0.5 the row
  // would spill past the sidebar only below about 238px. The old gap-1 needed 241px against
  // the 239px a 256px sidebar leaves, so it spilled at the default width too, and the
  // Feature Guide and Account buttons went past the sidebar edge. With min-w-0 they share
  // the row and shrink at every width.
  const profile = (id: string) => ({ id, name: id, accountEmail: `${id}@example.com`, createdAt: 0 })
  const railButtons = () => Array.from(container.querySelector('[data-tour="nav-rail"]')!.children).filter((c) => c.tagName === 'BUTTON')

  it('every expanded rail button, the Account and Feature Guide ones included, may shrink with the row', () => {
    useAccountProfilesStore.setState({ profiles: [profile('one'), profile('two')] as any })
    act(() => root.render(React.createElement(SidebarNav, { ...props, onViewChange: () => {} } as any)))
    const buttons = railButtons()
    // Five first-group pages (Accounts among them, #499), four more and the Feature Guide: ten.
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Cloud Agents', 'Insights', 'Tokenomics', 'Machines', 'Accounts', 'Conductor MCP', 'Memory', 'Logs', 'Settings', 'Feature Guide',
    ])
    for (const b of buttons) {
      expect(b.className, b.getAttribute('aria-label') ?? '').toMatch(/(^|\s)flex-1(\s|$)/)
      expect(b.className, b.getAttribute('aria-label') ?? '').toMatch(/(^|\s)min-w-0(\s|$)/)
    }
  })

  // At the old gap-1, below about 258px the ten buttons were narrower than their 20px icon
  // (with min-w-0 alone each was (W - 58) / 10 wide: 19.8 at 256, 17.2 at 230, 14.2 at 200),
  // so the icon stuck out of its pill and the status dots, which sit on the pill's corner,
  // landed on the icon.
  // The fix has three parts, and each is pinned: a 2px gap (more room per button), an icon
  // wrapper that may shrink (min-w-0), and an svg that scales down square with it.
  const tokens = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

  it('every expanded button holds its icon in a wrapper that may shrink, and the svg scales down square inside it', () => {
    useAccountProfilesStore.setState({ profiles: [profile('one'), profile('two')] as any })
    act(() => root.render(React.createElement(SidebarNav, { ...props, onViewChange: () => {} } as any)))
    const buttons = railButtons()
    expect(buttons.length).toBe(10)
    for (const b of buttons) {
      const name = b.getAttribute('aria-label') ?? ''
      const svg = b.querySelector('svg')!
      const wrapper = svg.parentElement!
      // The icon sits in a wrapper inside the button, not straight in it, and not in the tooltip.
      expect(wrapper.parentElement, name).toBe(b)
      expect(wrapper.tagName, name).toBe('SPAN')
      expect(wrapper.getAttribute('aria-hidden'), name).toBeNull()
      // The wrapper can be narrower than the 20px svg; the svg never outgrows it and keeps its square.
      expect(tokens(wrapper), name).toEqual(expect.arrayContaining(['min-w-0', '[&>svg]:max-w-full', '[&>svg]:h-auto']))
      // h-auto follows the width through the viewBox, so the viewBox must be square.
      expect(svg.getAttribute('viewBox'), name).toBe('0 0 24 24')
      // A rem height (h-9, 2.25rem) keeps the row one height as the icon shrinks: 36px at the
      // default UI scale, as py-2 round a 20px icon was. It now follows the UI scale (28.8px at
      // 0.8, 46.8px at 1.3), as the collapsed rail's w-10 h-10 already does.
      expect(tokens(b), name).toContain('h-9')
      expect(tokens(b), name).not.toContain('py-2')
    }
  })

  it('the expanded row uses a 2px gap, and at the default UI scale (16px root font) every width the sidebar allows leaves each icon as wide as its pill and at least 16px; at 1.3 the 200px minimum gives about 15px', async () => {
    useAccountProfilesStore.setState({ profiles: [profile('one'), profile('two')] as any })
    act(() => root.render(React.createElement(SidebarNav, { ...props, onViewChange: () => {} } as any)))
    const rail = container.querySelector('[data-tour="nav-rail"]')!
    expect(tokens(rail)).toContain('gap-0.5')
    expect(tokens(rail)).not.toContain('gap-1')
    // The divider is the one non-button child of the row; the row's padding is px-2.
    expect(tokens(rail)).toContain('px-2')
    expect(Array.from(rail.children).filter((c) => c.tagName !== 'BUTTON').length).toBe(1)

    // The arithmetic from SidebarNav.tsx, redone from the real button count: sidebar width W,
    // less the 1px border, the padding (px-2, 1rem), the 1px divider and the gaps between the 11
    // items (gap-0.5, 0.125rem each). The padding and the gaps are rem, so they follow the root
    // font; the border and the divider are 1px. `root` is the root font in px, 16 by default.
    const { SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_DEFAULT } = await import('../../../src/renderer/components/sidebar/sessionsPanelState')
    const { rootFontPx, clampGlobalScale } = await import('../../../src/renderer/utils/typography')
    const items = railButtons().length + 1
    const fixed = (root: number) => 1 + root + 1 + (items - 1) * (root / 8)
    const pill = (w: number, root = 16) => (w - fixed(root)) / railButtons().length
    expect(fixed(16)).toBe(38)
    expect(SIDEBAR_WIDTH_DEFAULT).toBe(256)
    expect(SIDEBAR_WIDTH_MIN).toBe(200)
    expect(pill(256)).toBeCloseTo(21.8, 5)
    expect(pill(230)).toBeCloseTo(19.2, 5)
    expect(pill(SIDEBAR_WIDTH_MIN)).toBeCloseTo(16.2, 5)
    // The icon is as wide as its pill, up to its own 20px: 20, 19.2 and 16.2px at these three widths.
    const icon = (w: number, root = 16) => Math.min(20, pill(w, root))
    expect([icon(256), icon(230), icon(SIDEBAR_WIDTH_MIN)].map((n) => Number(n.toFixed(1)))).toEqual([20, 19.2, 16.2])
    // At the default UI scale no allowed width squeezes the icon below 16px.
    expect(icon(SIDEBAR_WIDTH_MIN)).toBeGreaterThanOrEqual(16)

    // The UI scale runs 0.8 to 1.3 (a 12.8px to a 20.8px root font). At 1.3 the row needs 48.8px
    // beside the buttons, so at the 200px minimum the icon is about 15.1px, under the 16px above
    // (it still fits its pill: the icon is the pill's width). At 0.8 it is 16.9px.
    const smallRoot = rootFontPx(clampGlobalScale(0))
    const largeRoot = rootFontPx(clampGlobalScale(99))
    expect([smallRoot, largeRoot]).toEqual([12.8, 20.8])
    expect(fixed(largeRoot)).toBeCloseTo(48.8, 5)
    expect(icon(SIDEBAR_WIDTH_MIN, largeRoot)).toBeCloseTo(15.12, 5)
    expect(icon(SIDEBAR_WIDTH_MIN, largeRoot)).toBeLessThan(16)
    expect(icon(SIDEBAR_WIDTH_MIN, smallRoot)).toBeCloseTo(16.92, 5)
  })

  it('the Insights status dot belongs to the button, so it stays on the pill corner while the icon shrinks', () => {
    act(() => root.render(React.createElement(SidebarNav, { ...props, insightsStatus: 'running', insightsMessage: 'Working', onViewChange: () => {} } as any)))
    for (const view of ['nav-insights']) {
      const b = container.querySelector(`[data-tour="${view}"]`)!
      expect(tokens(b), view).toContain('relative')
      const dots = Array.from(b.children).filter((c) => tokens(c).includes('-right-0.5') && tokens(c).includes('-top-0.5'))
      expect(dots.length, view).toBe(1)
      // A child of the button, a sibling of the icon wrapper, not inside it.
      expect(dots[0].contains(b.querySelector('svg')), view).toBe(false)
      expect(b.querySelector('svg')!.parentElement!.contains(dots[0]), view).toBe(false)
    }
  })

  // 2.1.3-beta.37: cloud agents is retired (replaced in 2.2). Nothing runs, so
  // the rail's Cloud Agents button carries no running dot, no blue and no count,
  // even when a caller still hands it one (the prop a build before this had).
  it('the Cloud Agents button shows no agent running, whatever it is handed', () => {
    for (const collapsed of [false, true]) {
      act(() => root.render(React.createElement(SidebarNav, { ...props, cloudAgentRunning: 2, onViewChange: () => {}, collapsed } as any)))
      const b = container.querySelector('[data-tour="nav-cloud-agents"]')!
      expect(b, String(collapsed)).not.toBeNull()
      expect(b.getAttribute('aria-label'), String(collapsed)).toBe('Cloud Agents')
      expect(b.textContent, String(collapsed)).not.toMatch(/running/)
      expect(tokens(b), String(collapsed)).not.toContain('text-blue')
      expect(Array.from(b.children).filter((c) => tokens(c).includes('-right-0.5')).length, String(collapsed)).toBe(0)
    }
  })

  it('the collapsed rail keeps its fixed square buttons', () => {
    useAccountProfilesStore.setState({ profiles: [profile('one'), profile('two')] as any })
    act(() => root.render(React.createElement(SidebarNav, { ...props, onViewChange: () => {}, collapsed: true } as any)))
    const buttons = railButtons()
    expect(buttons.length).toBe(10)
    for (const b of buttons) expect(b.className).toContain('w-10 h-10')
  })
})

describe('the surface sweep for the Machines page', () => {
  it('opening the page is recorded as a feature the prune knows', () => {
    expect(VIEW_FEATURE_IDS.machines).toBe('machines.machines-page')
    expect(knownFeatureIds().has('machines.machines-page')).toBe(true)
  })

  it('the tip opens the page, and goes once the page has been opened', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.machines-page')!
    expect(tip).toBeTruthy()
    expect(tip.variants.primary.actionTarget).toBe('machines')
    expect(tip.excludes).toEqual(['machines.machines-page'])
    expect(tip.variants.postUse).toBeUndefined()
    expect(tip.variants.primary.shortText.length).toBeLessThan(60)
    const body = tip.variants.primary.body
    expect(body).toContain('off by default')
    expect(body).toContain('Settings, General, Plain terminals through the session helper')
    // Every state the page can show, and every time it reads.
    for (const word of ['off, not installed, starting, ready or failed', 'when you open it', 'when you switch back to its tab', 'press **Refresh**', 'after each action']) expect(body).toContain(word)
    expect(`${tip.variants.primary.title} ${body}`).not.toMatch(/—/)
  })

  it('the Feature Guide reference says what the page is, that it holds This computer and Other machines: the machines added for the remote preview, and that the helper is off by default', () => {
    const section = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'machines')!
    expect(section).toBeTruthy()
    expect(section.title).toBe('The Machines page')
    // 2.1.3-beta.17 A2 (aicc_planning#411): Linux machines join This computer, on Windows; the remote switch decides whether a tab uses them.
    // 2.1.3-beta.23 (aicc_planning#464): the section is Other machines on the page.
    // 2.1.3-beta.29 (plan section 7.6, L6.2): Macs are added there too.
    // 2.1.3-beta.30 (plan section 7, L9), planning #491 and #492: Other machines on every system, and Windows machines in it.
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (planning #540, lane L6)
    // 2.1.3-beta.38 (the remote cutover, ADR-045): no remote sessions setting, so no "off by default"; the words below are the cutover's.
    expect(section.body).toContain('It shows This computer and the other machines: the Linux machines, Macs and Windows machines you added for remote sessions, which run through the session helper (below), in the app on Windows, macOS and Linux alike.')
    expect(section.body).not.toContain('on Windows with Remote sessions through the session helper on')
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (planning #540, lane L6)
    expect(section.body).toContain('The Machines page lists the Linux machines, Macs and Windows machines you added, and a machine you add is used at once. A machine\'s bar has Check, and Remove in its menu.')
    expect(section.body).not.toContain('Remote sessions off, with Turn on')
    expect(section.body).not.toContain('one machine, This computer')
    expect(section.body).toContain('off by default')
    // Where the settings are is said once, for both; then each setting by name.
    expect(section.body).toContain('Two settings in Settings, General, under Terminal')
    expect(section.body).toContain('The setting Plain terminals through the session helper carries Terminal only tabs and partner terminals')
    for (const word of ['Re-attach', 'End', 'Run self-test', 'Refresh']) expect(section.body).toContain(word)
    // When it reads, and what an empty list means.
    expect(section.body).toContain('when you open it, when you switch back to its tab, when you press Refresh and after each action')
    expect(section.body).toContain('an empty list there does not mean none are held')
    // The helper is switched on by the setting; it is not the setting.
    expect(section.body).toContain('switches the session helper on')
    expect(section.body).not.toContain('The session helper is the setting')
    expect(section.body).not.toMatch(/—/)
  })

  // 2.1.3-beta.23 (aicc_planning#464): what the page shows of each machine,
  // and how its list filters and sorts, in the Feature Guide (Ask Conductor
  // answers from it), the tips and the guided tour. Nothing still names the
  // boxes each card had before (How accounts sign in here, Accounts here).
  it('the Feature Guide, the tips and the tour say what each card shows now, and how the list filters and sorts', async () => {
    const { trainingSteps } = await import('../../../src/renderer/training-steps')
    const body = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'machines')!.body
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (planning #540, lane L6)
    expect(body).toContain('This computer\'s card leads with the mark of its system (on a Mac, a plain laptop outline beside the name macOS), with the system\'s name and version (Windows 11, for example), its architecture (x86-64 or arm64)')
    // The owner's decision (30 Nov 2026): no surface promises Apple's logo.
    expect(body).not.toMatch(/apple/i)
    // Planning #518 step 1 (machines-uniform v4): one card, the sessions under Running on this computer, no accounts on it.
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (planning #540, lane L6)
    expect(body).toContain('Its bar has four parts. Running lists the terminals and sessions on this computer, each open tab and what the helper holds that no tab shows, one row each:')
    expect(body).not.toContain('Manage opens the Accounts page')
    expect(body).not.toContain('Held terminals')
    expect(body).toContain('Ubuntu, Rocky Linux, Debian and Fedora have their own, a Raspberry Pi has its own whatever system it runs, any other Linux shows the Linux penguin, and a machine whose system is not known yet shows a question mark.')
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (planning #540, lane L6)
    expect(body).toContain('a machine added before this version shows plain Linux until its next Check.')
    expect(body).toContain('or Not reachable, with Last seen and when it last answered')
    expect(body).toContain('The contexts above the list, All, Reachable, Needs Check and Not reachable, each with its count, choose which machines are listed')
    // 2.1.3-beta.30 (plan section 7, L9): a Windows machine too.
    expect(body).toContain('Add a machine there (a Linux machine, a Mac or a Windows machine, x86-64 or arm64)')
    const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary
    // 2.1.3-beta.25 plan phase 4 (aicc_planning#482): Codex accounts sign in on a machine too.
    // 2.1.3-beta.32 (lane L10): an account signs in on a machine from its Machines row on the Accounts page (planning #534, lane L7)
    expect(body).toContain('A machine\'s card counts the accounts signed in or in use there, and its bar\'s Accounts opens them, each with Open in Accounts; another machine\'s rows also have Sign out.')
    expect(tip('tip.remote-account-sign-in').body).toContain('a machine\'s bar lists the accounts signed in there, with **Sign out**')
    expect(tip('tip.remote-account-sign-in').body).toContain('or Codex\'s device sign-in, which shows a code to enter in your browser')
    // 2.1.3-beta.29 (plan section 7.6, L6.3): a Mac is added the same way, and has a tip of its own.
    // 2.1.3-beta.30 (plan section 7, L9): a Windows machine too.
    expect(tip('tip.remote-sessions-helper').body).toContain('**Add a machine** (a Linux machine, a Mac or a Windows machine, x86-64 or arm64)')
    // 2.1.3-beta.32 (lane L10): an account signs in on a machine from its Machines row on the Accounts page (planning #534, lane L7)
    expect(tip('tip.remote-account-sign-in').body).toContain('choose **Sign in on** the machine in its **Machines** row\'s menu')
    const tour = trainingSteps.find((s) => s.id === 'machines')!
    expect(tour.highlights.join('\n')).toContain('Each card leads with the mark of its system, names it and its version, and says when the machine was last seen or that it is **Not reachable**')
    // The README's Machines paragraph is a surface a user reads too (review of the build).
    const readme = readFileSync(resolve(__dirname, '../../../README.md'), 'utf8')
    // 2.1.3-beta.32 (lane L10): an account signs in on a machine from its Machines row on the Accounts page (planning #534, lane L7)
    expect(readme).toContain('an account\'s **Machines** row, in its details on the Accounts page, signs it in on a machine')
    const all = [body, readme, ...TIPS_LIBRARY.flatMap((t) => [t.variants.primary.body, t.variants.primary.focusHint ?? '']), ...tour.highlights, ...(tour.howToTrigger ?? []).map((h) => h.value)].join('\n')
    expect(all).not.toMatch(/How accounts sign in here|Accounts here|Add a Linux machine/)
  })

  // Review of the build: the rows are the approved mockup's one-line rows,
  // and the guide, the tips and the tour say their words. A card's account
  // row says Sign in (the card is the machine's own); the not-signed-in
  // notice and the Usage page's account cards still say Sign in on that machine.
  it('the Feature Guide, the tips and the tour say the rows\' words: In a tab or No tab, Signed in or Unknown, Sign in on a row, Self-test passed', async () => {
    const { trainingSteps } = await import('../../../src/renderer/training-steps')
    const body = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'machines')!.body
    // Planning #518 step 1: a row says first whether a tab shows it (utils/heldRows.ts heldState).
    // 2.1.3-beta.32 (lane L10 fix round 1): the row's chip is a dot, its words on hover (lane L6, BarParts.tsx).
    expect(body).toContain('Point at the dot for what it is doing: first whether a tab of the app shows it, In a tab or No tab, and a word after a comma: In a tab, detached when a tab shows it and it is waiting for the app; No tab, attached when the app is attached to it and no tab shows it. A terminal that reads only No tab is waiting for the app and no tab shows it: an earlier run of the app left it behind.')
    expect(body).toContain('reads No tab, ending')
    expect(body).not.toMatch(/Being ended|either adds no tab shows it/)
    // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover (planning #565)
    expect(body).toContain('(Passed 09:14, for example; point at it for what the test found)')
    // 2.1.3-beta.32 (lane L10): an account signs in on a machine from its Machines row on the Accounts page (planning #534, lane L7)
    expect(body).toContain('A machine there reads Signed in; Machine\'s own, when Claude Code on the machine was already signed in as that account and the app uses that sign-in for it; Other account, when it is signed in there as someone else (that sign-in is never used)')
    expect(body).toContain('Sign in on the machine, in the menu of the Machines row of the account\'s details on the Accounts page, opens a tab on the machine')
    expect(body).not.toContain('reads Waiting for the app')
    const known = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    // 2.1.3-beta.32 (lane L10): an account signs in on a machine from its Machines row on the Accounts page (planning #534, lane L7)
    expect(known).toContain('Workaround: on the Accounts page, open each account you want there and choose Sign in on the machine in its Machines row\'s menu')
    const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary.body
    // 2.1.3-beta.32 (lane L10): an account signs in on a machine from its Machines row on the Accounts page (planning #534, lane L7)
    expect(tip('tip.remote-account-sign-in')).toContain('open the account, then choose **Sign in on** the machine')
    expect(tip('tip.machines-page')).toContain('first whether a tab shows it, **In a tab** or **No tab**. **In a tab, detached** is one a tab shows that waits for the app, **No tab, attached** is one the app is attached to that no tab shows, and plain **No tab** is one an earlier run left behind.')
    expect(tip('tip.machines-page')).not.toContain('**Attached** or **Detached**')
    const tour = trainingSteps.find((s) => s.id === 'machines')!.highlights.join('\n')
    expect(tour).toContain('first whether a tab shows it, **In a tab** or **No tab**; **In a tab, detached** is one a tab shows that waits for the app, **No tab, attached** is one the app is attached to that no tab shows, and plain **No tab** is one an earlier run left behind')
    expect(tour).not.toMatch(/\*\*Attached\*\* or \*\*Detached\*\*|Being ended|\*\*Manage\*\*/)
    // 2.1.3-beta.32 (lane L10): an account signs in on a machine from its Machines row on the Accounts page (planning #534, lane L7)
    expect(tour).toContain('its menu has **Sign in on** a machine, which runs that assistant\'s own sign-in there')
    expect(tour).toContain('How accounts sign in on a machine: on that machine itself.')
    expect(tour).not.toContain('Codex accounts do not sign in on machines yet')
    expect(tour).not.toContain('**Sign in on that machine** runs')
  })

  it('the list of rail pages, which Ask Conductor answers from, names Machines', () => {
    const pages = APP_KNOWLEDGE_SECTIONS.find((s) => s.id !== 'machines' && s.title === 'The pages on the left rail')!
    expect(pages).toBeTruthy()
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (planning #540, lane L6)
    expect(pages.body).toContain('This computer\'s lists the terminals its session helper (off by default) holds, each with Re-attach and End')
    expect(pages.body).toContain('The Machines page')
  })
})
