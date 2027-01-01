// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, the words of the one short setup, letter for letter as the approved drawing has them (its Windows and
 * Mac pages), taken from the drawing by a script into DRAWN below. The app's name is written as the app names itself.
 * Left out of the list, with why:
 *   "Checkout flow, a saved config. Start it": the saved row is a picture here, not a button that replays.
 *   "C:\\Users\\jane\\AppData\\Local\\AI Dev Conductor": the folder is the app's own, shown as it is.
 * Three versions are not the drawing's: each is the first public release whose tree has the feature, so the
 * Machines page is from 2.2, and Snap and Tokenomics are from 1.3.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { APP_NAME } from '../../../src/shared/app-name'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })

const DRAWN: Record<string, readonly string[]> = {
  assistants: [
    "Your assistants",
    "AI Dev Conductor runs Claude Code and Codex side by side.",
    "Install one and sign in with your account.",
    "You can add the other later.",
    "Claude Code",
    "Anthropic's coding assistant",
    "Not installed",
    "Install",
    "Ready",
    "irm https://claude.ai/install.ps1 | iex",
    "Stop",
    "Codex",
    "OpenAI's coding assistant",
    "powershell -ExecutionPolicy ByPass -c \"irm https://chatgpt.com/codex/install.ps1 | iex\"",
  ],
  sessions: [
    "Your sessions",
    "Saved config",
    "Checkout flow",
    "Running",
    "A session card: Checkout flow, needs you",
    "This computer, needs you",
    "Local",
    "jane@example.com",
    "Opus 5.6",
    "high",
    "Needs you",
    "it asked, or it finished",
    "This computer",
    "A question glows until answered, a finished reply until opened.",
    "This computer, working",
    "Working",
    "busy now",
    "A session card: API tests, working",
    "API tests",
    "This computer, idle",
    "Idle",
    "ready for you",
    "A session card: Docs site, idle",
    "Docs site",
    "This computer, ended",
    "Ended",
    "its program stopped",
    "A session card: Billing export, ended",
    "Billing export",
    "Another machine over SSH, disconnected",
    "SSH",
    "Disconnected",
    "lost its machine",
    "A session card: Search index, disconnected",
    "Search index",
    "Build server",
    "Close a tab to end its session. Close the app, and you can bring sessions back next time.",
  ],
  adds: [
    "What the app adds",
    "A session's terminal with the status line under it: the account, the context, the 5-hour and weekly limits, then model and effort",
    "? for shortcuts",
    "jane@example.com",
    "380k / 1.0m",
    "5h:",
    "Weekly:",
    "Opus 5.6",
    "High",
    "Compact",
    "Restart",
    "Status line",
    "Account, context and limits, live.",
    "Claude Code asks Codex for a review, and a session reads a web page",
    "Agent tools",
    "A browser. With both assistants, one reviews the other.",
    "A mockup on the Agent Canvas, with a note pinned to its button",
    "Make this bigger",
    "Agent Canvas",
    "The assistant shows a mockup. You pin notes on it.",
    "Your own Claude Code and Codex settings stay as they are.",
  ],
  yours: [
    "What the app keeps",
    "Kept on this computer",
    "Configs",
    "Transcripts",
    "Usage figures",
    "The app sends none of it to us.",
    "App data folder",
    "Browse",
    "Change",
    "The app cannot write to this folder. Choose another one.",
    "Later",
    "GitHub: a pull request with its checks passed and one review",
    "GitHub",
    "Your pull request, checks and reviews, beside a session. Connect it in Settings.",
    "Windows, macOS and Linux",
    "Other machines",
    "Sessions on another computer, over SSH. You name it the first time you connect.",
  ],
  help: [
    "There is a lot more",
    "You do not have to learn it. Ask.",
    "Ask Conductor",
    "Runs on Claude Code",
    "Foot of the sidebar",
    "Ask a question",
    "It answers from this app's own guide.",
    "Ask anything about this app",
    "Ask",
    "Questions to try",
    "How do I start another session?",
    "What does Needs you mean?",
    "How do I use another computer?",
    "Ask Conductor's answer",
    "The answer shows here.",
    "The Feature Guide's button",
    "Feature Guide",
    "Top of the sidebar",
    "Browse every feature",
    // The guide has no cards, so this line is not the drawing's "One card for each.".
    "Each one shown in steps.",
    "Four of its features: Agent Canvas, Machines, Snap Screenshot, Tokenomics",
    "Agent Canvas",
    "since 2.1",
    "A review surface for anything visual the agent makes.",
    "Machines",
    "since 2.2",
    "Every machine as a card.",
    "Snap Screenshot",
    "since 1.3",
    "Capture a region of any screen.",
    "Tokenomics",
    "since 1.3",
    "Track every dollar Claude and Codex cost you.",
  ],
  name: [
    "Name this computer",
    "This computer's name",
    "Type a name to go on.",
    "checkout-flow",
    "Local",
    "STUDIO-PC",
    "In each session's header",
    "This computer",
    "On the Machines page",
  ],
  first: [
    "Your first session",
    "Project folder",
    "Choose a folder",
    "Browse",
    "Assistant",
    "Claude Code",
    "jane@example.com",
    "Codex",
    "Choose a project folder to start.",
  ],
  permissions: [
    "Permissions on this Mac",
    "macOS asks before an app may do these.",
    "Only Screen recording can be allowed now. You can skip it: only Snap needs it.",
    "Screen recording",
    "Lets Snap put a picture of your screen into a session.",
    "Not allowed yet",
    "Allow",
    "Allowed",
    "Local network",
    "For a session on another computer on your network.",
    "Asked at your first connection",
    "Say Allow there. To change it later: System Settings, Privacy & Security, Local Network.",
    "Desktop, Documents and Downloads",
    "For a project kept in one of these folders.",
    "Asked at your first session there",
    "To change it later: System Settings, Privacy & Security, Files and Folders.",
  ],
}

let screenState = { state: 'none', older: false }
;(globalThis as any).window.electronAPI = {
  ask: { answer: vi.fn(), cancel: vi.fn() },
  config: { save: vi.fn(async () => true) },
  dialog: { openFolder: vi.fn(async () => null) },
  firstSetup: {
    folder: vi.fn(async () => ({ dir: 'C:\\Users\\jane\\AppData\\Local\\' + APP_NAME, isDefault: true, canChange: true })),
    useFolder: vi.fn(async () => ({ ok: false, why: 'not-usable' })),
    chooseFolder: vi.fn(async () => null),
    computerName: vi.fn(async () => 'STUDIO-PC'),
    folderThere: vi.fn(async () => false),
    screen: vi.fn(async () => screenState),
  },
  window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} },
}

const { AssistantsPage } = await import('../../../src/renderer/setup/AssistantsPage')
const { rowView } = await import('../../../src/renderer/setup/assistant-row')
const { SessionsPage } = await import('../../../src/renderer/setup/SessionsPage')
const { AddsPage } = await import('../../../src/renderer/setup/AddsPage')
const { KeepsPage } = await import('../../../src/renderer/setup/KeepsPage')
const { HelpPage } = await import('../../../src/renderer/setup/HelpPage')
const { NamePage } = await import('../../../src/renderer/setup/NamePage')
const { FirstSessionPage } = await import('../../../src/renderer/setup/FirstSessionPage')
const { MacPage } = await import('../../../src/renderer/setup/MacPage')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')

const PACKAGES = [
  { id: 'claude', name: 'Claude Code', publisher: 'Anthropic', command: 'irm https://claude.ai/install.ps1 | iex' },
  { id: 'codex', name: 'Codex', publisher: 'OpenAI', command: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"' },
] as const
const installation = (id: string, name: string, over: Record<string, unknown>) => ({
  providerId: id, displayName: name, enabled: true, preference: 'on', discoveryState: 'missing', compatibility: 'unknown', managedAccounts: false,
  signInMethods: {}, status: { enabled: true }, logout: { enabled: true }, inUse: 0, ...over,
})
type Kind = 'missing' | 'ready' | 'installing'
const rows = (kinds: readonly Kind[]) => PACKAGES.map((p, i) => ({
  id: p.id as any, name: p.name, publisher: p.publisher,
  view: rowView({
    name: p.name, looked: true, lines: [], adding: false, signing: false, signInLines: [], signInEnded: false,
    installation: installation(p.id, p.name, kinds[i] === 'ready' ? { discoveryState: 'found', compatibility: 'supported', version: '2.0.0' } : {}) as any,
    recipe: { id: p.id + '-install', providerId: p.id, purpose: 'install', publisher: p.publisher, sourceUrl: 'https://example.com', displayCommand: p.command, method: 'script', needsNetwork: true, mayElevate: false, autoRunAllowed: true, runLine: 'x', downloadsFrom: 'example.com' } as any,
    run: kinds[i] === 'installing' ? { purpose: 'install' } : null, ran: null,
    account: kinds[i] === 'ready' ? { kind: 'signed-in', name: 'jane@example.com' } : { kind: 'none' },
  }),
}))
const assistants = (kinds: readonly Kind[]) => {
  const list = rows(kinds)
  return { rows: list, ready: list.filter((r) => r.view.state === 'ready').map((r) => r.id), dialog: null, closeDialog() {}, press() {}, stop() {}, way() {} }
}
const TWO = PACKAGES.map((p) => ({ id: p.id, name: p.name }))

let container: HTMLDivElement
let root: Root
let heard: string
beforeEach(() => {
  heard = ''
  screenState = { state: 'none', older: false }
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true }, isLoaded: true })
  useProviderAccountsStore.setState({ snapshot: { providers: PACKAGES.map((p) => ({ providerId: p.id, displayName: p.name })), accounts: [] } as any })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
})

const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
/** Everything the page says now: its text and its spoken names and placeholders. */
const listen = () => {
  const said = [container.textContent ?? '']
  for (const e of Array.from(container.querySelectorAll('[aria-label], [placeholder]'))) said.push(e.getAttribute('aria-label') ?? '', e.getAttribute('placeholder') ?? '')
  heard += ' | ' + said.join(' | ').replace(/\s+/g, ' ')
}
const show = async (node: React.ReactElement) => { await act(async () => { root.render(node) }); await flush(); listen() }
const press = async (testId: string) => { await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="' + testId + '"]')!.click() }); await flush(); listen() }
const missing = (page: string) => DRAWN[page].map((w) => w.split('AI Dev Conductor').join(APP_NAME)).filter((w) => !heard.includes(w))

describe('the words of the drawing', () => {
  it('page 1, your assistants', async () => {
    await show(<AssistantsPage assistants={assistants(['missing', 'missing']) as any} step={1} steps={7} onNext={() => {}} />)
    await show(<AssistantsPage assistants={assistants(['ready', 'installing']) as any} step={1} steps={7} onNext={() => {}} />)
    expect(missing('assistants')).toEqual([])
  })

  it('page 2, your sessions', async () => {
    await show(<SessionsPage step={2} steps={7} onNext={() => {}} />)
    expect(missing('sessions')).toEqual([])
  })

  it('page 3, what the app adds', async () => {
    await show(<AddsPage assistants={TWO} step={3} steps={7} onNext={() => {}} />)
    expect(missing('adds')).toEqual([])
  })

  it('page 4, what the app keeps', async () => {
    await show(<KeepsPage step={4} steps={7} onNext={() => {}} savePage={async () => true} />)
    await press('setup-folder-change')
    const input = container.querySelector<HTMLInputElement>('[data-testid="setup-folder-input"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'D:\\elsewhere')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await press('setup-folder-change')
    expect(missing('yours')).toEqual([])
  })

  it('page 5, where to ask', async () => {
    await show(<HelpPage step={5} steps={7} onNext={() => {}} />)
    expect(missing('help')).toEqual([])
  })

  it('page 6 on a Mac, its permissions', async () => {
    await show(<MacPage step={6} steps={8} onNext={() => {}} savePage={async () => true} />)
    screenState = { state: 'allowed', older: false }
    act(() => root.unmount())
    root = createRoot(container)
    await show(<MacPage step={6} steps={8} onNext={() => {}} savePage={async () => true} />)
    expect(missing('permissions')).toEqual([])
  })

  it('page 7, the name of this computer', async () => {
    await show(<NamePage step={6} steps={7} onNext={() => {}} />)
    expect(missing('name')).toEqual([])
  })

  it('page 8, the first session', async () => {
    await show(<FirstSessionPage assistants={TWO.map((a) => ({ ...a, account: 'jane@example.com' }))} step={7} steps={7} onStart={() => {}} />)
    expect(missing('first')).toEqual([])
  })
})
