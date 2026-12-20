// @vitest-environment jsdom
/**
 * The places that wait (#823, WAIT42 PR 3, 2.1.3-beta.42), named one by one.
 *
 * waiting-part.test.ts is the net: it finds a wait that does not use the part, by reading source.
 * It cannot see a branch that never runs, and it cannot tell that the part was taken OUT of a place
 * (a place with no wait in it is no finding). This file is the other half:
 *
 *  1. The registry. Every converted place is named with its file, its form, its test id and its word;
 *     the file must still mount that form with that test id and word (read from source, one parse).
 *     Taking the part out of one place fails here, and so does a word or test id that drifted.
 *  2. A render of the places that can be rendered cheaply, in their waiting state: the part is there,
 *     in the form asked, with the word the place has, the running light, nothing dotted, and none of
 *     the old looks (a Tailwind animate- class, a spinner).
 *  3. For each place with a test id that is not rendered here, a test file elsewhere that names it
 *     (so a place nobody renders is said out loud, in the list at the end of the registry).
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { parseSource, ROOT } from '../architecture/renderer-scan'
import type { N } from '../architecture/renderer-scan'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Form = 'cover' | 'column' | 'edge'
interface Place {
  /** What the user sees waiting. */
  id: string
  file: string
  form: Form
  testId?: string
  /** A word the mount carries (read from source); null where the word is made at run time. */
  word: string | null
  /** 'here' rendered below, 'elsewhere' named by another test file, 'static' held by this registry and the net alone. */
  proof: 'here' | 'elsewhere' | 'static'
}

const C = 'src/renderer/components/'
const O = 'src/renderer/onboarding/'
const P = (id: string, file: string, form: Form, word: string | null, testId: string | undefined, proof: Place['proof']): Place => ({ id, file, form, word, testId, proof })

/** The 26 places of the plan (1 to 9 the Logs bars, 10 to 15 the still words, 16 to 26 pulses and spinners), then the comment's other waits. */
export const PLACES: readonly Place[] = [
  // 1 to 9: the Logs page's grey bars
  P('Logs: the list', C + 'logs/ConversationList.tsx', 'edge', 'Loading', 'logs-wait', 'elsewhere'),
  P('Logs: building the list', C + 'logs/ConversationList.tsx', 'column', 'Building list', 'logs-wait', 'elsewhere'),
  P('Logs: searching', C + 'logs/ConversationList.tsx', 'column', 'Searching', 'logs-wait', 'elsewhere'),
  P('Logs: the page', C + 'GlobalLogsView.tsx', 'column', 'Loading', 'logs-wait', 'elsewhere'),
  P('Logs: the pane', C + 'LogsPane.tsx', 'column', 'Loading', 'logs-wait', 'elsewhere'),
  P('Logs: the conversation', C + 'logs/ChatTranscriptView.tsx', 'column', 'Loading', 'logs-wait', 'elsewhere'),
  P('Logs: older messages', C + 'logs/ChatTranscriptView.tsx', 'edge', 'Loading older', 'logs-wait', 'elsewhere'),
  P('Logs: newer messages', C + 'logs/ChatTranscriptView.tsx', 'edge', 'Loading newer', 'logs-wait', 'elsewhere'),
  P('Logs: a conversation part', C + 'logs/ConversationParts.tsx', 'column', 'Loading', 'logs-wait', 'elsewhere'),
  // 10 to 15: the still Loading words
  P('The app\'s own Loading screen', C + 'AppLoadingScreen.tsx', 'cover', 'Loading', 'app-loading-wait', 'here'),
  P('Setup, first look', C + 'SetupDialog.tsx', 'cover', 'Loading', 'setup-loading-wait', 'elsewhere'),
  P('Git panel, local git', C + 'github/sections/LocalGitSection.tsx', 'edge', 'Loading', 'local-git-wait', 'static'),
  P('Memory reading drawer', C + 'memory/MemoryReadingDrawer.tsx', 'column', 'Loading', 'memory-wait', 'static'),
  P('Canvas, the saved screen', C + 'CanvasEvidenceRecall.tsx', 'column', 'Loading the saved screen', 'canvas-recall-wait', 'static'),
  P('Usage, sessions table', C + 'tokenomics/SessionsTable.tsx', 'edge', 'Loading', 'sessions-wait', 'elsewhere'),
  // 16 to 26: pulses and spinners
  P('Closing or updating cover', 'src/renderer/App.tsx', 'cover', null, 'closing-wait', 'static'),
  P('Usage summary', C + 'TokenomicsPage.tsx', 'column', 'Loading', 'tk-summary-wait', 'static'),
  P('Usage, first index', C + 'tokenomics/IndexingState.tsx', 'column', 'Indexing usage data', 'tk-indexing-wait', 'here'),
  P('Insights, running', C + 'InsightsPage.tsx', 'column', null, 'insights-wait', 'static'),
  P('Insights, New run', C + 'InsightsPage.tsx', 'edge', 'Running', 'insights-run-wait', 'static'),
  P('Insights, report', C + 'InsightsPage.tsx', 'column', 'Loading report', 'insights-load-wait', 'static'),
  P('SSH connect', C + 'SshFlowOverlay.tsx', 'cover', null, 'ssh-flow-wait', 'here'),
  P('Browser pane, loading', C + 'WebviewPane.tsx', 'edge', 'loading', undefined, 'static'),
  P('Browser pane, waiting for the page', C + 'WebviewPane.tsx', 'edge', 'waiting for the page', undefined, 'static'),
  P('Browser pane, account check', C + 'WebviewPane.tsx', 'edge', 'checking', undefined, 'static'),
  P('Resume sessions, refresh', C + 'ResumeSessionsPrompt.tsx', 'edge', 'Refreshing', 'resume-refresh-wait', 'static'),
  // The comment's other waits
  P('Window picker', C + 'WindowPickerModal.tsx', 'column', 'Loading windows', 'window-picker-wait', 'here'),
  P('Canvas, opening read-only', C + 'AgentCanvasPane.tsx', 'column', 'Opening', 'canvas-readonly-wait', 'static'),
  P('Canvas, loading content', C + 'AgentCanvasPane.tsx', 'column', 'Loading content', 'canvas-load-wait', 'static'),
  P('Note, decrypting', C + 'NoteDialog.tsx', 'column', 'Decrypting', undefined, 'elsewhere'),
  P('GitHub config', C + 'github/config/GitHubConfigTab.tsx', 'column', 'Loading GitHub config', 'github-config-wait', 'static'),
  P('Settings, usage limits', C + 'SettingsPage.tsx', 'column', 'Loading your current usage limits', 'settings-limits-wait', 'static'),
  P('Captured run, running', C + 'CapturedRunModal.tsx', 'edge', 'Running', 'captured-run-running', 'static'),
  P('Captured run, waiting for output', C + 'CapturedRunModal.tsx', 'column', 'Waiting for output', 'captured-run-wait', 'static'),
  P('GitHub device sign-in', C + 'github/config/OAuthDeviceFlow.tsx', 'column', 'Waiting for you to complete auth in the browser', 'gh-device-wait', 'static'),
  P('Setup, Claude Code install check', C + 'SetupDialog.tsx', 'column', 'Checking for Claude Code', 'setup-cli-install-checking', 'static'),
  P('Setup, CLI check', C + 'SetupDialog.tsx', 'column', 'Checking for the Claude Code CLI', 'setup-cli-checking', 'elsewhere'),
  P('Add account, sign-in status', C + 'settings/accounts/AddProviderAccountDialog.tsx', 'column', null, undefined, 'static'),
  P('Add account, starting', C + 'settings/accounts/AddProviderAccountDialog.tsx', 'column', null, undefined, 'static'),
  P('Add account, stopping', C + 'settings/accounts/AddProviderAccountDialog.tsx', 'column', 'Stopping', 'sign-in-stopping', 'static'),
  P('Accounts page, signing in', C + 'accounts/SignInLayers.tsx', 'edge', 'Signing in now', undefined, 'elsewhere'),
  P('Settings accounts, signing in', C + 'settings/accounts/ManagedAccountsSection.tsx', 'edge', 'Signing in now', undefined, 'static'),
  P('Providers card, checking', C + 'settings/accounts/ProvidersCard.tsx', 'edge', null, undefined, 'static'),
  P('Codex setup, checking', O + 'CodexSetupStep.tsx', 'column', 'Checking for the Codex CLI', undefined, 'elsewhere'),
  P('Find Claude, checking', O + 'FindClaudeStep.tsx', 'column', 'Checking for Claude Code', 'find-claude-wait', 'static'),
  P('Logs, wipe', C + 'LogsWipeModal.tsx', 'edge', 'Deleting', 'logs-wipe-wait', 'static'),
  P('Logs, delete', C + 'logs/DeleteDialog.tsx', 'edge', 'Deleting', 'logs-delete-wait', 'static'),
  P('Logs, export all', C + 'GlobalLogsView.tsx', 'edge', 'Exporting', 'logs-export-wait', 'static'),
  P('Settings, Transcripts export', C + 'settings/LogsSettings.tsx', 'edge', 'Exporting', 'settings-logs-export-wait', 'static'),
  P('Settings, Transcripts reclaim', C + 'settings/LogsSettings.tsx', 'edge', 'Reclaiming', 'settings-logs-reclaim-wait', 'static'),
  P('Host sign-in, adopt', C + 'HostSignInNotice.tsx', 'edge', 'Adopting', undefined, 'static'),
  P('GitHub step, connect', O + 'GitHubStep.tsx', 'edge', 'Connecting', undefined, 'static'),
  P('GitHub step, start', O + 'GitHubStep.tsx', 'edge', 'Starting', undefined, 'static'),
  P('GitHub step, verify', O + 'GitHubStep.tsx', 'edge', 'Verifying', undefined, 'static'),
]

// ── Reading a file's mounts of the part ─────────────────────────────────────

interface Mount { form: Form; words: string[]; testIds: string[] }
const FORM_OF: Record<string, Form> = { WaitCover: 'cover', WaitColumn: 'column', WaitEdge: 'edge' }

/** The static strings a prop can carry: a string, a template (holes written ${…}), each branch of a condition. */
function stringsOf(node: N | null | undefined): string[] {
  if (!node) return []
  switch (node.type) {
    case 'StringLiteral': return [node.value as string]
    case 'JSXExpressionContainer': return stringsOf(node.expression)
    case 'TemplateLiteral': return [node.quasis.map((q: N, i: number) => (q.value.cooked ?? '') + (i < node.quasis.length - 1 ? '${…}' : '')).join('')]
    case 'ConditionalExpression': return [...stringsOf(node.consequent), ...stringsOf(node.alternate)]
    case 'LogicalExpression': return [...stringsOf(node.left), ...stringsOf(node.right)]
    default: return []
  }
}

function mountsOf(file: string): Mount[] {
  const program = parseSource(readFileSync(join(ROOT, file), 'utf8'), file)
  const out: Mount[] = []
  const go = (node: N): void => {
    if (node.type === 'JSXOpeningElement' && node.name?.type === 'JSXIdentifier' && FORM_OF[node.name.name as string]) {
      const m: Mount = { form: FORM_OF[node.name.name as string], words: [], testIds: [] }
      for (const a of node.attributes ?? []) {
        if (a.type !== 'JSXAttribute') continue
        if (a.name.name === 'word') m.words.push(...stringsOf(a.value))
        if (a.name.name === 'testId') m.testIds.push(...stringsOf(a.value))
      }
      out.push(m)
    }
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra') continue
      const v = node[key]
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') go(c) }
      else if (v && typeof v === 'object' && typeof v.type === 'string') go(v)
    }
  }
  go(program)
  return out
}

describe('the places that wait: each still mounts the part, in its form, with its word', () => {
  it('names more than the 26 places of the plan and the comment\'s other waits', () => {
    expect(PLACES.length).toBeGreaterThanOrEqual(50)
    expect(new Set(PLACES.map((p) => p.file)).size).toBeGreaterThanOrEqual(35)
  })

  it('every place is still a mount of the form, with its test id and its word', () => {
    const lost: string[] = []
    for (const p of PLACES) {
      if (!existsSync(join(ROOT, p.file))) { lost.push(`${p.id}: ${p.file} is gone`); continue }
      const mounts = mountsOf(p.file).filter((m) => m.form === p.form)
      const ok = mounts.some((m) => (p.testId === undefined || m.testIds.includes(p.testId)) && (p.word === null || m.words.includes(p.word)))
      if (!ok) lost.push(`${p.id}: ${p.file} has no ${p.form} of the part${p.testId ? ` with test id ${p.testId}` : ''}${p.word ? ` and the word ${JSON.stringify(p.word)}` : ''}`)
    }
    expect(lost).toEqual([])
  })

  it('a place is named once: the same file, form, test id and word twice is a copy', () => {
    const seen = new Set<string>()
    const twice: string[] = []
    for (const p of PLACES) {
      const k = `${p.file}|${p.form}|${p.testId ?? ''}|${p.word ?? ''}|${p.id}`
      if (seen.has(k)) twice.push(p.id)
      seen.add(k)
    }
    expect(twice).toEqual([])
  })

  it('each file that mounts the part imports it from ui/Waiting, and none draws a second look of its own', () => {
    const bad: string[] = []
    for (const file of new Set(PLACES.map((p) => p.file))) {
      const src = readFileSync(join(ROOT, file), 'utf8')
      if (!/from\s+'(?:\.\.?\/)+(?:components\/)?(?:ui\/)?Waiting'/.test(src) && !/from\s+'\.\/Waiting'/.test(src)) bad.push(`${file}: does not import the part`)
      if (/\banimate-(?:pulse|spin|bounce|ping)\b/.test(src.replace(/\bfocus-ring\b/g, ''))) {
        // The one Tailwind pulse left is the shortcut field of Settings (waiting-exceptions.ts).
        if (file !== C + 'SettingsPage.tsx') bad.push(`${file}: a Tailwind animate- class`)
      }
    }
    expect(bad).toEqual([])
  })

  it('a place held "elsewhere" has a test file that names its test id or its word', () => {
    const tests: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name)
        if (statSync(full).isDirectory()) walk(full)
        else if (/\.test\.tsx?$/.test(name)) tests.push(full)
      }
    }
    walk(join(ROOT, 'tests', 'unit'))
    const bodies = tests
      .filter((f) => relative(ROOT, f).split(sep).join('/') !== 'tests/unit/renderer/waiting-places.test.tsx')
      .map((f) => readFileSync(f, 'utf8'))
    const unnamed: string[] = []
    for (const p of PLACES.filter((x) => x.proof === 'elsewhere')) {
      const needles = [p.testId, p.word].filter((n): n is string => !!n)
      if (!bodies.some((b) => needles.some((n) => b.includes(n)))) unnamed.push(`${p.id} (${needles.join(' / ')})`)
    }
    expect(unnamed).toEqual([])
  })

  it('says out loud how many places are rendered here, named elsewhere, and held by the registry and the net alone', () => {
    const by = { here: 0, elsewhere: 0, static: 0 }
    for (const p of PLACES) by[p.proof]++
    // A place moves up this ladder (static to elsewhere to here), never down, without a reason in the PR.
    expect(by.here).toBeGreaterThanOrEqual(4)
    expect(by.static).toBeLessThanOrEqual(40)
  })
})

// ── Render ───────────────────────────────────────────────────────────────────

let host: HTMLElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => { root.unmount() })
  host.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (window as unknown as { electronAPI?: unknown }).electronAPI
})

const q = <T extends Element = HTMLElement>(sel: string): T | null => host.querySelector<T>(sel)
const tick = async (ms: number): Promise<void> => { await act(async () => { vi.advanceTimersByTime(ms) }) }

/** What every place in its waiting state shows: the part, in its form, the word, the light, and none of the old looks. */
function expectPart(form: Form, word: string, testId?: string): void {
  const el = testId ? q(`[data-testid="${testId}"]`) : q('[data-wait-form]')
  expect(el, `the part${testId ? ` (${testId})` : ''}`).not.toBeNull()
  expect(el!.getAttribute('data-wait-form')).toBe(form)
  expect(el!.querySelector('.wt-light')).not.toBeNull()
  expect(el!.querySelector('output')?.textContent).toBe(word)
  expect(host.innerHTML).not.toMatch(/animate-(?:pulse|spin)|\bskeleton\b|\bshimmer\b/i)
  expect(host.textContent ?? '').not.toMatch(/(?:\.\.\.|\u2026)/)
}

describe('a place in its waiting state shows the part', () => {
  it('the app\'s own Loading screen: a cover, at once', async () => {
    const { AppLoadingScreen } = await import('../../../src/renderer/components/AppLoadingScreen')
    ;(window as unknown as { electronPlatform: string }).electronPlatform = 'win32'
    ;(window as unknown as { electronAPI: unknown }).electronAPI = {
      window: { isMaximized: vi.fn(async () => false), onMaximizedChanged: vi.fn(() => () => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    }
    await act(async () => { root.render(<AppLoadingScreen />) })
    expectPart('cover', 'Loading', 'app-loading-wait')
  })

  it('the first index of the usage data: a column with the files done of the files there are', async () => {
    const { IndexingState } = await import('../../../src/renderer/components/tokenomics/IndexingState')
    act(() => { root.render(<IndexingState status={{ filesDone: 3, filesTotal: 10 } as never} />) })
    // Nothing for the first 300 ms: a quick index never flashes a bar.
    expect(q('[data-testid="tk-indexing-wait"]')?.querySelector('.wt-light') ?? null).toBeNull()
    await tick(300)
    expectPart('column', 'Indexing usage data', 'tk-indexing-wait')
    expect(q('.wt-n')?.textContent).toBe('3 of 10 files')
  })

  it('the window picker: a column while the windows are listed', async () => {
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { screenshot: { listWindows: vi.fn(() => new Promise(() => {})) } }
    const { default: WindowPickerModal } = await import('../../../src/renderer/components/WindowPickerModal')
    await act(async () => { root.render(<WindowPickerModal onCapture={() => {}} onCancel={() => {}} />) })
    // The dialog is drawn in place (no portal): its column is inside the host.
    await tick(300)
    expectPart('column', 'Loading windows', 'window-picker-wait')
  })

  it('SSH connect: a cover with the step it is on, inside the pane', async () => {
    let flow: ((msg: { state: string; info?: string }) => void) | null = null
    ;(window as unknown as { electronAPI: unknown }).electronAPI = {
      ssh: {
        onFlowState: vi.fn((_id: string, cb: (msg: { state: string; info?: string }) => void) => { flow = cb; return () => {} }),
        getState: vi.fn(() => new Promise(() => {})),
        runPostCommand: vi.fn(), launchClaude: vi.fn(), skip: vi.fn(),
      },
    }
    const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
    useSessionStore.setState({
      sessions: [{
        id: 's1', label: 'remote', workingDirectory: '/home/u/app', model: 'sonnet', color: '#ffffff', status: 'idle', createdAt: 0,
        sessionType: 'ssh', configId: 'cfg-1', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' },
      }] as never,
    })
    const { default: SshFlowOverlay } = await import('../../../src/renderer/components/SshFlowOverlay')
    await act(async () => { root.render(<SshFlowOverlay sessionId="s1" hasPostCommand={false} shellOnly={false} enabled />) })
    await act(async () => { (flow as unknown as ((m: { state: string }) => void) | null)?.({ state: 'connecting' }) })
    expectPart('cover', 'Connecting', 'ssh-flow-wait')
    expect(q('[data-testid="ssh-flow-wait"]')!.textContent).toContain('Waiting for SSH login')
    // The old pulse dot and its fixed sentence are gone.
    expect(host.textContent).not.toContain('Waiting for SSH login.')
    useSessionStore.setState({ sessions: [] })
  })
})
