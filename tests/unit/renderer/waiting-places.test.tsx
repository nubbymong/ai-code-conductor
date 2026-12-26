// @vitest-environment jsdom
/**
 * The places that wait (#823, WAIT42 PR 3, 2.1.3-beta.42), named one by one.
 *
 * waiting-part.test.ts is the net: it finds a wait that does not use the part, by reading source.
 * It cannot see a branch that never runs, and it cannot tell that the part was taken OUT of a place
 * (a place with no wait in it is no finding). This file is the other half:
 *
 *  1. The registry. Every mount of the part in the app is one place here, named by its own test id
 *     (read from source, one parse, so a mount with no id, an id twice, a mount nobody registered and
 *     a registered mount that is gone all fail). Each place names its form, its word and the test file
 *     that draws it in its waiting state.
 *  2. The proof. That test file must exist and ONE test of it must name the place's test id and say its word; the render
 *     files beside this one (waiting-places-a, -c) and the tests of the places themselves do the drawing.
 *     A place no test can draw is named with the reason (none is, since the cover of a close moved out of App into its own file).
 *  3. How each mount is held. What the place says about itself is checked against its props:
 *     drawn at once (`once`, with the kind of reason), a long late point where the user is the one who
 *     is doing the waiting (`user`), and the line that is the button's own (`own`: kept word or changed
 *     word). A mount that carries one of those without saying so fails too.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { parseSource, ROOT, RENDERER, sourceFiles } from '../architecture/renderer-scan'
import type { N } from '../architecture/renderer-scan'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Form = 'cover' | 'column' | 'edge'
/**
 * Why a place is drawn at once (appearAfterMs 0) and not after the 300 ms quiet:
 *  press   the user pressed something and is looking at it, so the wait is the answer to that press
 *  status  a state word that stands where a state word stands (a pill, a row's line), with no room to come and go
 *  step    a step that opens on its check, so the check is the first thing it says
 */
type Once = 'press' | 'status' | 'step'
/** The line of a button's own: it keeps its label and the part says the word to a reader alone, or the label changes and the part draws the line only. */
type Own = 'kept' | 'changed'
interface Place {
  /** What the user sees waiting. */
  id: string
  file: string
  form: Form
  /** The words the mount carries (read from source); null where the word is made at run time. A word with a hole in it (`${…}`) is checked in source only. */
  word: string | string[] | null
  /** The mount's test id as written in source (a template id keeps its `${…}` hole). */
  testId: string
  /** The concrete ids the proof draws, where the test id is a template. */
  ids?: string[]
  /** The test file (from the repo root) that draws the place in its waiting state, or why none can. */
  proof: string | { static: string }
  once?: Once
  user?: true
  own?: Own
}

const C = 'src/renderer/components/'
const O = 'src/renderer/onboarding/'
const T = 'tests/unit/renderer/'
const A = T + 'waiting-places-a.test.tsx'
const PAGES = T + 'waiting-places-c.test.tsx'
const HERE = T + 'waiting-places.test.tsx'
const P = (id: string, file: string, form: Form, word: Place['word'], testId: string, proof: Place['proof'], more: Partial<Place> = {}): Place => ({ id, file, form, word, testId, proof, ...more })

/** Every mount of the part in the app. */
export const PLACES: readonly Place[] = [
  // The Logs page, its pane and the lists of an open conversation
  P('Logs: an open group', C + 'logs/ConversationList.tsx', 'edge', 'Loading', 'logs-group-wait', T + 'global-logs-view.test.tsx'),
  P('Logs: searching', C + 'logs/ConversationList.tsx', 'column', 'Searching', 'logs-search-wait', T + 'global-logs-view.test.tsx'),
  P('Logs: the list', C + 'logs/ConversationList.tsx', 'column', ['Building list', 'Loading', 'Transcripts not answering', 'Restarting transcripts'], 'logs-list-wait', T + 'global-logs-view.test.tsx'),
  P('Logs: the page', C + 'GlobalLogsView.tsx', 'column', 'Loading', 'logs-page-wait', T + 'global-logs-view.test.tsx'),
  P('Logs: export all', C + 'GlobalLogsView.tsx', 'edge', 'Exporting', 'logs-export-wait', T + 'global-logs-view.test.tsx', { once: 'press', own: 'kept' }),
  P('Logs: the pane', C + 'LogsPane.tsx', 'column', ['Loading', 'Transcripts not answering', 'Restarting transcripts'], 'logs-pane-wait', T + 'logs-pane.test.tsx'),
  P('Logs: the conversation', C + 'logs/ChatTranscriptView.tsx', 'column', 'Loading', 'logs-conv-wait', T + 'logs/chat-transcript.test.tsx'),
  P('Logs: older messages', C + 'logs/ChatTranscriptView.tsx', 'edge', 'Loading older', 'logs-older-wait', T + 'logs/chat-transcript.test.tsx'),
  P('Logs: newer messages', C + 'logs/ChatTranscriptView.tsx', 'edge', 'Loading newer', 'logs-newer-wait', T + 'logs/chat-transcript.test.tsx'),
  P('Logs: Tools and Files', C + 'logs/ConversationParts.tsx', 'column', 'Loading', 'logs-part-wait', A),
  P('Logs: delete', C + 'logs/DeleteDialog.tsx', 'edge', 'Deleting', 'logs-delete-wait', A, { once: 'press', own: 'kept' }),
  P('Logs: the one-time reset', C + 'LogsWipeModal.tsx', 'edge', 'Deleting', 'logs-wipe-wait', A, { once: 'press', own: 'changed' }),
  P('Settings, Transcripts export', C + 'settings/LogsSettings.tsx', 'edge', 'Exporting', 'settings-logs-export-wait', T + 'settings-logs.test.tsx', { once: 'press', own: 'kept' }),
  P('Settings, Transcripts reclaim', C + 'settings/LogsSettings.tsx', 'edge', 'Reclaiming', 'settings-logs-reclaim-wait', T + 'settings-logs.test.tsx', { once: 'press' }),
  P('Settings, Transcripts size, restarting', C + 'settings/LogsSettings.tsx', 'edge', 'Restarting', 'settings-logs-restarting-wait', T + 'settings-logs.test.tsx', { once: 'status' }),
  // The Services row of a process that is restarting: the row's own pill is the word, the part draws the line alone (WAIT42 PR 4)
  P('Services, a row restarting', C + 'services/ServicesParts.tsx', 'edge', 'restarting', 'services-restart-wait', T + 'services-not-answering.test.tsx', { once: 'status', own: 'changed' }),
  // The screens that open on a wait
  P('The app\'s own Loading screen', C + 'AppLoadingScreen.tsx', 'cover', 'Loading', 'app-loading-wait', HERE),
  P('Setup, first look', C + 'SetupDialog.tsx', 'cover', 'Loading', 'setup-loading-wait', T + 'setup-window-controls.test.tsx'),
  P('Closing or updating cover', C + 'ClosingCover.tsx', 'cover', ['Updating', 'Closing'], 'closing-wait', T + 'closing-cover.test.tsx'),
  // 2.1.3-beta.42 (#825, WAIT42 PR 7): the cover every restored session comes back behind. Its 300 ms quiet is the run's (the cover is not drawn before it).
  P('Restoring cover', C + 'RestoringCover.tsx', 'cover', 'Restoring', 'restoring-wait', T + 'restoring-cover.test.tsx'),
  P('SSH connect', C + 'SshFlowOverlay.tsx', 'cover', null, 'ssh-flow-wait', HERE),
  // 2.1.3-beta.45 (GUIDE45): the answer in place. A thin line on the lower edge of the answer while the assistant works it out.
  P('Ask Conductor, a question being answered', C + 'ask/AskBox.tsx', 'edge', 'Asking', 'ask-wait', T + 'ask-box.test.tsx', { own: 'kept' }),
  // Pages and panels
  P('Git panel, local git', C + 'github/sections/LocalGitSection.tsx', 'edge', 'Loading', 'local-git-wait', A),
  P('Memory reading drawer', C + 'memory/MemoryReadingDrawer.tsx', 'column', 'Loading', 'memory-wait', A),
  P('Canvas, the saved screen', C + 'CanvasEvidenceRecall.tsx', 'column', 'Loading the saved screen', 'canvas-recall-wait', A),
  P('Canvas, opening read-only', C + 'AgentCanvasPane.tsx', 'column', 'Opening', 'canvas-readonly-wait', T + 'canvas-readonly-pane.test.tsx'),
  P('Canvas, loading content', C + 'AgentCanvasPane.tsx', 'column', 'Loading content', 'canvas-load-wait', T + 'canvas-pane-chrome.test.tsx'),
  P('GitHub config', C + 'github/config/GitHubConfigTab.tsx', 'column', 'Loading GitHub config', 'github-config-wait', A),
  P('Settings, usage limits', C + 'SettingsPage.tsx', 'column', 'Loading your current usage limits', 'settings-limits-wait', T + 'settings-footer-bars.test.tsx'),
  P('Usage, sessions table', C + 'tokenomics/SessionsTable.tsx', 'edge', 'Loading', 'sessions-wait', T + 'tokenomics-t19-components.test.tsx'),
  P('Usage summary', C + 'TokenomicsPage.tsx', 'column', 'Loading', 'tk-summary-wait', PAGES),
  P('Usage, first index', C + 'tokenomics/IndexingState.tsx', 'column', 'Indexing usage data', 'tk-indexing-wait', HERE),
  P('Insights, running', C + 'InsightsPage.tsx', 'column', ['Extracting KPIs', 'Generating insights'], 'insights-wait', PAGES),
  P('Insights, New run', C + 'InsightsPage.tsx', 'edge', 'Running', 'insights-run-wait', PAGES, { once: 'press' }),
  P('Insights, report', C + 'InsightsPage.tsx', 'column', 'Loading report', 'insights-load-wait', PAGES),
  P('Window picker', C + 'WindowPickerModal.tsx', 'column', 'Loading windows', 'window-picker-wait', HERE),
  P('Note, decrypting', C + 'NoteDialog.tsx', 'column', 'Decrypting', 'note-decrypting-wait', A),
  P('Captured run, running', C + 'CapturedRunModal.tsx', 'edge', 'Running', 'captured-run-running', A, { once: 'press' }),
  P('Captured run, waiting for output', C + 'CapturedRunModal.tsx', 'column', 'Waiting for output', 'captured-run-wait', A, { once: 'press' }),
  // The browser pane
  P('Browser pane, account check', C + 'WebviewPane.tsx', 'edge', 'checking', 'account-pane-checking-wait', T + 'webview-pane-browser.test.tsx', { once: 'status' }),
  P('Browser pane, account page loading', C + 'WebviewPane.tsx', 'edge', 'loading', 'account-pane-loading-wait', T + 'webview-pane-browser.test.tsx'),
  P('Browser pane, page loading', C + 'WebviewPane.tsx', 'edge', 'loading', 'browser-loading-wait', T + 'webview-pane-browser.test.tsx'),
  P('Browser pane, waiting for the page', C + 'WebviewPane.tsx', 'edge', 'waiting for the page', 'browser-watch-wait', T + 'webview-pane-browser.test.tsx', { once: 'status' }),
  // Setup and onboarding
  P('Setup, Claude Code install check', C + 'SetupDialog.tsx', 'column', 'Checking for Claude Code', 'setup-cli-install-checking', T + 'setup-cli-install.test.tsx', { once: 'press' }),
  P('Setup, CLI check', C + 'SetupDialog.tsx', 'column', 'Checking for the Claude Code CLI', 'setup-cli-checking', T + 'setup-cli-hard-stop.test.tsx', { once: 'step' }),
  P('Find Claude, checking', O + 'FindClaudeStep.tsx', 'column', 'Checking for Claude Code', 'find-claude-wait', A, { once: 'step' }),
  P('Codex setup, checking', O + 'CodexSetupStep.tsx', 'column', 'Checking for the Codex CLI', 'codex-setup-checking-wait', T + 'onboarding-codex-setup.test.tsx', { once: 'step' }),
  P('Codex setup, Check again', O + 'CodexSetupStep.tsx', 'edge', 'Checking', 'codex-check-again-wait', T + 'onboarding-codex-setup.test.tsx', { once: 'press', own: 'changed' }),
  P('GitHub step, connect', O + 'GitHubStep.tsx', 'edge', 'Connecting', 'gh-step-connect-wait', T + 'github-sign-in-card.test.tsx', { once: 'press', own: 'changed' }),
  P('GitHub step, start', O + 'GitHubStep.tsx', 'edge', 'Starting', 'gh-step-start-wait', T + 'github-sign-in-card.test.tsx', { once: 'press', own: 'changed' }),
  P('GitHub step, verify', O + 'GitHubStep.tsx', 'edge', 'Verifying', 'gh-step-verify-wait', T + 'github-sign-in-card.test.tsx', { once: 'press', own: 'changed' }),
  P('GitHub device sign-in', C + 'github/config/OAuthDeviceFlow.tsx', 'column', 'Waiting for you to complete auth in the browser', 'gh-device-wait', A, { once: 'press', user: true }),
  // Accounts
  P('Add account, sign-in status', C + 'settings/accounts/AddProviderAccountDialog.tsx', 'column', 'Waiting for the sign-in to finish', '${…}-status', T + 'accounts-dialogs.test.tsx', { ids: ['add-account-status', 'sign-in-again-status'], once: 'press', user: true }),
  P('Add account, starting', C + 'settings/accounts/AddProviderAccountDialog.tsx', 'column', 'Starting ${…}', '${…}-starting-wait', T + 'accounts-dialogs.test.tsx', { ids: ['add-account-starting-wait'], once: 'press' }),
  P('Add account, stopping', C + 'settings/accounts/AddProviderAccountDialog.tsx', 'column', 'Stopping', 'add-account-stopping-wait', T + 'accounts-dialogs.test.tsx', { once: 'press' }),
  P('Sign in again, stopping', C + 'settings/accounts/AddProviderAccountDialog.tsx', 'column', 'Stopping', 'sign-in-again-stopping-wait', T + 'accounts-dialogs.test.tsx', { once: 'press' }),
  P('Accounts page, setup token approval', C + 'accounts/bar/SetupTokenRow.tsx', 'edge', 'Approve in your browser', 'setup-token-wait', T + 'setup-token-row.test.tsx', { once: 'press', user: true, own: 'changed' }),
  P('Accounts page, signing in', C + 'accounts/SignInLayers.tsx', 'edge', 'Signing in now', 'accounts-signing-in-wait', T + 'accounts-line-parity.test.tsx', { once: 'status', user: true }),
  P('Settings accounts, signing in', C + 'settings/accounts/ManagedAccountsSection.tsx', 'edge', 'Signing in now', 'pending-setup-signing-wait', T + 'accounts-surface.test.tsx', { once: 'status', user: true }),
  P('Settings accounts, discarding', C + 'settings/accounts/ManagedAccountsSection.tsx', 'edge', 'Discarding now', 'pending-setup-discarding-wait', T + 'accounts-surface.test.tsx', { once: 'status' }),
  P('Providers card, checking', C + 'settings/accounts/ProvidersCard.tsx', 'edge', 'Checking for ${…}', 'provider-checking-wait-${…}', T + 'providers-card-install-commands.test.tsx', { ids: ['provider-checking-wait-codex'], once: 'status' }),
  P('Host sign-in, adopt', C + 'HostSignInNotice.tsx', 'edge', 'Adopting', 'host-adopt-wait', A, { once: 'press', own: 'changed' }),
  // Services (2.1.3-beta.42, #787): the MCP server row while Vision's browser starts for a vision call. The row's pill says
  // the server's own state and the Browser figure that says Starting is in a fold that is shut in the Simple view, so the
  // part's quiet word stands on the row's own line beside the pill, seen with the row folded.
  P('Services, Vision\'s browser starting', C + 'services/ServicesParts.tsx', 'edge', 'Starting', 'services-browser-starting-wait', T + 'services-browser-starting.test.tsx'),
]

// ── Reading the mounts of the part, in every file of the app ────────────────

interface Mount {
  file: string
  form: Form
  words: string[]
  testIds: string[]
  /** `appearAfterMs={0}` was written. */
  atOnce: boolean
  /** `lateAfterMs` is written, with what it is set to. */
  late: string | null
  showWordOff: boolean
  lineOnly: boolean
}
const FORM_OF: Record<string, Form> = { WaitCover: 'cover', WaitColumn: 'column', WaitEdge: 'edge' }
const PART_FILE = 'src/renderer/components/ui/Waiting.tsx'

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
  const code = readFileSync(join(ROOT, file), 'utf8')
  const program = parseSource(code, file)
  const out: Mount[] = []
  const go = (node: N): void => {
    if (node.type === 'JSXOpeningElement' && node.name?.type === 'JSXIdentifier' && FORM_OF[node.name.name as string]) {
      const m: Mount = { file, form: FORM_OF[node.name.name as string], words: [], testIds: [], atOnce: false, late: null, showWordOff: false, lineOnly: false }
      for (const a of node.attributes ?? []) {
        if (a.type !== 'JSXAttribute') continue
        const name = a.name.name as string
        const text = code.slice(a.value?.start ?? a.start, a.value?.end ?? a.end)
        if (name === 'word') m.words.push(...stringsOf(a.value))
        if (name === 'testId') m.testIds.push(...stringsOf(a.value))
        if (name === 'appearAfterMs' && /^\{\s*0\s*\}$/.test(text)) m.atOnce = true
        if (name === 'lateAfterMs') m.late = text
        if (name === 'showWord' && /^\{\s*false\s*\}$/.test(text)) m.showWordOff = true
        if (name === 'lineOnly' && (a.value === null || /^\{\s*true\s*\}$/.test(text))) m.lineOnly = true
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

let appMounts: Mount[] | null = null
/** Every mount in src/renderer (the part's own file left out), read once. */
function allMounts(): Mount[] {
  if (appMounts) return appMounts
  const found: Mount[] = []
  for (const full of sourceFiles(RENDERER)) {
    if (!full.endsWith('.tsx')) continue
    const file = relative(ROOT, full).split(sep).join('/')
    if (file === PART_FILE) continue
    if (!/<Wait(?:Cover|Column|Edge)\b/.test(readFileSync(full, 'utf8'))) continue
    found.push(...mountsOf(file))
  }
  appMounts = found
  return found
}
const mountOf = (p: Place): Mount | undefined => allMounts().find((m) => m.file === p.file && m.testIds.includes(p.testId))
const wordsOf = (p: Place): string[] => (p.word === null ? [] : Array.isArray(p.word) ? p.word : [p.word])
const idsOf = (p: Place): string[] => p.ids ?? [p.testId]
const readTest = (file: string): string => readFileSync(join(ROOT, file), 'utf8')

/** What is wrong with a mount's late point (`lateAfterMs` as written, or null): the wait the user is doing has the long one (WAIT_LATE_USER_MS, a
 *  minute) and says so in the registry, and no other place sets a late point of its own, whatever its text names. */
function latePointProblems(late: string | null, userInRegistry: boolean): string[] {
  const user = !!late && /\bWAIT_LATE_USER_MS\b/.test(late)
  const problems: string[] = []
  if (userInRegistry !== user) problems.push(user ? 'has the user\'s late point and the registry does not say it is the user\'s wait' : 'is the user\'s wait in the registry and has no user late point')
  if (late && !user) problems.push(`sets a late point of its own (${late})`)
  return problems
}

/** A test file in its blocks: what stands before the first test, then each `it(` or `test(` up to the next. A test's title is no part of
 *  its block (a title that says "(Loading)" asserts nothing). */
function blocksOf(body: string): string[] {
  const blocks: string[] = []
  let cur: string[] = []
  for (const line of body.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*(?:it|test)(?:\.\w+)?\(/.test(line)) {
      blocks.push(cur.join('\n'))
      cur = [line.replace(/^(\s*(?:it|test)(?:\.\w+)?\(\s*)(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)/, '$1\'\'')]
      continue
    }
    cur.push(line)
  }
  blocks.push(cur.join('\n'))
  return blocks
}
/** What a test file lacks to be the proof of a place: its id, its word, and the two in ONE test (a word that stands in another test, or on
 *  another line of the file, proves nothing of this place: "Loading" is in nearly every file). A word with a hole in it is checked in source only. */
function proofGaps(p: Place, body: string): string[] {
  const lacking: string[] = []
  const blocks = blocksOf(body)
  for (const id of idsOf(p)) {
    if (!body.includes(id)) { lacking.push(`${p.id}: ${p.proof as string} never names ${id}`); continue }
    for (const w of wordsOf(p)) {
      if (w.includes('${…}')) continue
      if (!body.includes(w)) lacking.push(`${p.id}: ${p.proof as string} never says ${JSON.stringify(w)}`)
      else if (!blocks.some((b) => b.includes(id) && b.includes(w))) lacking.push(`${p.id}: no one test of ${p.proof as string} names ${id} and says ${JSON.stringify(w)}`)
    }
  }
  return lacking
}

describe('the places that wait: each mount of the part is one place, held by its id', () => {
  it('names every one of the 63 mounts in 39 files, once (a mount nobody registered, or one that is gone, fails)', () => {
    const mounts = allMounts()
    expect(mounts.length).toBe(63)
    expect(new Set(mounts.map((m) => m.file)).size).toBe(39)
    expect(PLACES.length).toBe(63)
    expect(new Set(PLACES.map((p) => p.file)).size).toBe(39)
    const problems: string[] = []
    for (const m of mounts) {
      if (m.testIds.length !== 1) problems.push(`${m.file}: a ${m.form} of the part with ${m.testIds.length} test ids (each mount names itself, once): ${m.words.join(' / ')}`)
    }
    for (const p of PLACES) {
      const hits = mounts.filter((m) => m.file === p.file && m.testIds.includes(p.testId))
      if (!existsSync(join(ROOT, p.file))) problems.push(`${p.id}: ${p.file} is gone`)
      else if (hits.length !== 1) problems.push(`${p.id}: ${hits.length} mounts in ${p.file} with the test id ${p.testId}`)
    }
    const named = new Set(PLACES.map((p) => `${p.file}|${p.testId}`))
    for (const m of mounts) for (const id of m.testIds) if (!named.has(`${m.file}|${id}`)) problems.push(`${m.file}: ${m.form} ${id} is in no place of the registry`)
    expect(problems).toEqual([])
  })

  it('a test id is one place: no two places, and no two mounts anywhere in the app, share one', () => {
    const seen = new Map<string, string>()
    const twice: string[] = []
    for (const p of PLACES) {
      for (const id of idsOf(p)) {
        if (seen.has(id)) twice.push(`${id}: ${p.id} and ${seen.get(id)}`)
        seen.set(id, p.id)
      }
    }
    const inApp = new Map<string, string>()
    for (const m of allMounts()) for (const id of m.testIds) {
      if (inApp.has(id)) twice.push(`${id}: ${m.file} and ${inApp.get(id)}`)
      inApp.set(id, m.file)
    }
    expect(twice).toEqual([])
  })

  it('every place is its form, with its word', () => {
    const wrong: string[] = []
    for (const p of PLACES) {
      const m = mountOf(p)
      if (!m) continue
      if (m.form !== p.form) wrong.push(`${p.id}: ${p.testId} is a ${m.form} of the part, the registry says ${p.form}`)
      for (const w of wordsOf(p)) if (!m.words.includes(w)) wrong.push(`${p.id}: ${p.testId} does not carry the word ${JSON.stringify(w)} (it carries ${JSON.stringify(m.words)})`)
      if (p.word === null && m.words.length > 0) wrong.push(`${p.id}: ${p.testId} has a word in source (${JSON.stringify(m.words)}) and the registry says it has none`)
    }
    expect(wrong).toEqual([])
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
})

describe('how each place is held: at once, a long late point for the user\'s own wait, a button\'s own line', () => {
  it('a place is drawn at once exactly when the registry says so, and says why (a cover is at once by itself)', () => {
    const wrong: string[] = []
    for (const p of PLACES) {
      const m = mountOf(p)
      if (!m) continue
      if (p.form === 'cover' && p.once) wrong.push(`${p.id}: a cover is drawn at once by itself and carries no reason`)
      if (p.form !== 'cover' && !!p.once !== m.atOnce) wrong.push(`${p.id}: ${p.testId} ${m.atOnce ? 'is drawn at once and the registry gives no reason (press, status or step)' : 'is not drawn at once and the registry says it is'}`)
    }
    expect(wrong).toEqual([])
    // The reasons are the three of the plan's rule, and the presses are the most of them.
    const by = { press: 0, status: 0, step: 0 }
    for (const p of PLACES) if (p.once) by[p.once]++
    expect(by).toEqual({ press: 20, status: 8, step: 3 })
  })

  it('a wait the user is doing is late after a minute, not five seconds, and no other place sets its own late point', () => {
    const wrong: string[] = []
    for (const p of PLACES) {
      const m = mountOf(p)
      if (!m) continue
      for (const what of latePointProblems(m.late, !!p.user)) wrong.push(`${p.id}: ${p.testId} ${what}`)
    }
    expect(wrong).toEqual([])
  })

  it('red: a late point of a place\'s own is found whatever its text names, and only the user\'s own constant is the user\'s', () => {
    expect(latePointProblems(null, false)).toEqual([])
    expect(latePointProblems('{WAIT_LATE_USER_MS}', true)).toEqual([])
    // The one mount that has a late point only for the wait the user is doing, and a status of its own while a phase shows.
    expect(latePointProblems('{phase ? undefined : WAIT_LATE_USER_MS}', true)).toEqual([])
    // A late point of a place's own, with a word that used to excuse it.
    expect(latePointProblems('{phase ? 3000 : 9000}', false)).toEqual(['sets a late point of its own ({phase ? 3000 : 9000})'])
    expect(latePointProblems('{5000}', false)).toEqual(['sets a late point of its own ({5000})'])
    expect(latePointProblems('{WAIT_LATE_USER_MS}', false)).toEqual(['has the user\'s late point and the registry does not say it is the user\'s wait'])
    expect(latePointProblems(null, true)).toEqual(['is the user\'s wait in the registry and has no user late point'])
  })

  it('a button that keeps its label says the word to a reader alone; one that changes its label draws the line only', () => {
    const wrong: string[] = []
    for (const p of PLACES) {
      const m = mountOf(p)
      if (!m) continue
      if (p.own === 'kept' && !m.showWordOff) wrong.push(`${p.id}: keeps its label, so its mount is showWord={false}`)
      if (p.own === 'changed' && !m.lineOnly) wrong.push(`${p.id}: changes its label, so its mount is lineOnly`)
      if (p.own !== 'kept' && m.showWordOff) wrong.push(`${p.id}: is showWord={false} and the registry does not say its label stays`)
      if (p.own !== 'changed' && m.lineOnly) wrong.push(`${p.id}: is lineOnly and the registry does not say its label changes`)
      if (p.own && p.form !== 'edge') wrong.push(`${p.id}: only an edge is a button's own line`)
    }
    expect(wrong).toEqual([])
  })
})

describe('the proof: each place has a test that draws it, by its id and its word', () => {
  it('the test file exists, and one test of it names the place\'s id and says its word (a word with a hole is checked in source only)', () => {
    const lacking: string[] = []
    for (const p of PLACES) {
      if (typeof p.proof !== 'string') continue
      if (!existsSync(join(ROOT, p.proof))) { lacking.push(`${p.id}: ${p.proof} is gone`); continue }
      lacking.push(...proofGaps(p, readTest(p.proof)))
    }
    expect(lacking).toEqual([])
  })

  it('red: a word that stands in another test of the file is no proof; the id and the word are in one test', () => {
    const place = P('Demo', C + 'Demo.tsx', 'column', 'Demo word', 'demo-wait', 'unused')
    const apart = ['it(\'a\', () => { expect(q(\'[data-testid="demo-wait"]\')).not.toBeNull() })', 'it(\'b\', () => { expect(out).toBe(\'Demo word\') })'].join('\n')
    expect(proofGaps(place, apart)).toEqual(['Demo: no one test of unused names demo-wait and says "Demo word"'])
    // A title that says the word asserts nothing.
    const titled = 'it(\'says Demo word\', () => { expect(q(\'[data-testid="demo-wait"]\')).not.toBeNull() })'
    expect(proofGaps(place, titled)).toEqual(['Demo: no one test of unused names demo-wait and says "Demo word"'])
    const together = ['it(\'a\', () => {','  expect(q(\'[data-testid="demo-wait"] output\').textContent).toBe(\'Demo word\')', '})'].join('\n')
    expect(proofGaps(place, together)).toEqual([])
    expect(proofGaps(place, 'nothing here')).toEqual(['Demo: unused never names demo-wait'])
    expect(proofGaps(place, 'it(\'a\', () => { q(\'demo-wait\') })')).toEqual(['Demo: unused never says "Demo word"'])
  })

  it('the test that draws a place checks it is the part: its form, its light and its word (the same file says data-wait-form)', () => {
    const soft: string[] = []
    for (const file of new Set(PLACES.map((p) => p.proof).filter((x): x is string => typeof x === 'string'))) {
      const body = readTest(file)
      if (!/data-wait-form|expectPart/.test(body)) soft.push(file)
    }
    expect(soft).toEqual([])
  })

  it('every place is drawn by a test of its own: none is held without a drawing, and a place that is would say why', () => {
    const none = PLACES.filter((p) => typeof p.proof !== 'string')
    expect(none.map((p) => p.testId)).toEqual([])
    for (const p of none) expect((p.proof as { static: string }).static.length).toBeGreaterThan(40)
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
