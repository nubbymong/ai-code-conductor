// @vitest-environment jsdom
/**
 * The whole request the window sends to pty:spawn, through the REAL
 * TerminalView (xterm and IPC mocked; the session store stands in, applying
 * each patch), for Claude Code, Codex, a terminal, a partner terminal, a
 * sign-in tab, an Ask tab, a restored tab, a Restart, a Restart with a new
 * conversation and a Re-attach, on this computer and on another machine, each
 * with the assistant's options all set, absent, at their defaults and at wrong
 * values. Also what the window keeps on the tab of main's answer to a start.
 *
 * The record is tests/fixtures/start-options/window-requests.txt and
 * window-answers.txt, compared byte for byte, keys in the order sent. A change
 * that is meant to change what is sent takes the record again with
 * CCC_WRITE_RECORD=1, and the difference is read. Every name, folder and id
 * here is made up.
 */
import React from 'react'
import * as fs from 'fs'
import * as path from 'path'
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  class MockTerminal {
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    buffer = { active: { type: 'normal', viewportY: 0, baseY: 0, length: 0, cursorY: 0, getLine: (_y: number) => undefined } }
    focus = () => {}
    scrollToBottom = () => {}
    constructor(opts?: any) { this.options = { ...(opts ?? {}) } }
    open(el: HTMLElement) { this.element = el }
    loadAddon() {}
    onData() { return { dispose() {} } }
    onScroll() { return { dispose() {} } }
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler() {}
    registerLinkProvider() { return { dispose() {} } }
    refresh() {}
    paste() {}
    clearSelection() {}
    getSelection() { return '' }
    write() {}
    writeln() {}
    dispose() {}
  }
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
  const sessionState: any = {
    sessions: [] as any[],
    activeSessionId: 's-1',
    updateSession: (id: string, patch: Record<string, unknown>) => {
      updates.push({ id, patch })
      sessionState.sessions = sessionState.sessions.map((s: any) => (s.id === id ? { ...s, ...patch } : s))
    },
    removeSession: () => {},
    getSession: (id: string) => sessionState.sessions.find((s: any) => s.id === id),
  }
  const spawned = new Set<string>()
  const tokens = new Map<string, number>()
  const counter = { last: 0 }
  const usePicker = { on: false }
  return { MockTerminal, sessionState, updates, spawned, tokens, counter, usePicker }
})

vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: H.MockTerminal }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} proposeDimensions() { return { cols: 80, rows: 24 } } } }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class {} }))
vi.mock('../../../src/renderer/components/terminal/terminalWebgl', () => ({
  installWebglWithRecovery: () => ({ dispose() {}, clearTextureAtlas: () => false, isActive: () => false }),
  createAtlasResync: () => () => {},
}))
vi.mock('../../../src/renderer/components/terminal/atlasCoordinator', () => ({
  atlasCoordinator: { register: () => () => {}, notifyCleared: () => {}, resyncIfBehind: () => {} },
}))
vi.mock('../../../src/renderer/components/terminal/staleGlyphRepaint', () => ({
  createStaleGlyphRepainter: () => ({ schedule() {}, settle() {}, settleStrong() {}, strongIfStale() {}, dispose() {} }),
  shouldRepaintOnOutput: () => false,
  shouldSoftRepaintOnOutput: () => false,
  outputRepaintIntervalMs: () => 1000,
  ACTIVATION_MAX_STALE_MS: 1000,
  WHEEL_ACTIVE_MS: 100,
}))
vi.mock('../../../src/renderer/components/terminal/terminalTheme', () => ({ getTerminalTheme: () => ({ background: '#000000' }) }))
vi.mock('../../../src/renderer/components/terminal/terminalKeybindings', () => ({ installTerminalKeybindings: () => () => {} }))
vi.mock('../../../src/renderer/components/terminal/repaintRegistry', () => ({
  registerRepainter: () => () => {},
  requestResync: () => {},
  scheduleBleedRepaints: () => {},
}))
vi.mock('../../../src/renderer/components/terminal/geometryResync', () => ({
  createGeometryResync: () => ({ fire() {}, dispose() {} }),
}))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(H.sessionState), { getState: () => H.sessionState, subscribe: () => () => {} }),
}))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
vi.mock('../../../src/renderer/session-persistence', () => ({
  persistLastUsedAccount: () => {},
  persistSessionProviderAccount: () => Promise.resolve(),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const st = { profiles: [] }
  return { useAccountProfilesStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ forgetSessionBrowserProfile: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({
  hasSpawned: (id: string) => H.spawned.has(id),
  markSpawned: (id: string) => { H.spawned.add(id); const t = ++H.counter.last; H.tokens.set(id, t); return t },
  markTakenOver: () => {},
  isCurrentSpawn: (id: string, t: number | undefined) => H.spawned.has(id) && t !== undefined && H.tokens.get(id) === t,
  clearSpawned: (id: string) => { H.spawned.delete(id); H.tokens.delete(id) },
  killSessionPty: () => {},
}))
vi.mock('../../../src/renderer/components/SshFlowOverlay', () => ({ default: () => null }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => H.usePicker.on }))
vi.mock('../../../src/renderer/components/TerminalContextMenu', () => ({ default: () => null }))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const st = { settings: { terminal: {}, codexEnabled: true, codexAnswered: true } }
  return {
    useSettingsStore: Object.assign((sel: any) => sel(st), { getState: () => st, subscribe: () => () => {} }),
    DEFAULT_TERMINAL_SETTINGS: {},
    gpuRenderingEnabled: () => false,
  }
})
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = { show: () => {}, notify: () => {}, resolve: () => {} }
  return { usePasteHintStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/components/terminal', () => ({ ScrollToBottomButton: () => null }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))

type Settle = { resolve: (v?: unknown) => void }
const settles: Settle[] = []
const spawn = vi.fn((_id: string, _opts: Record<string, unknown>) => new Promise((resolve) => { settles.push({ resolve }) }))
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(), resize: vi.fn(), spawn,
    onData: vi.fn(() => () => {}), onExit: vi.fn(() => () => {}),
    onPlanModeNote: vi.fn(() => () => {}), onUsualPathNote: vi.fn(() => () => {}),
  },
  clipboard: { readText: vi.fn(async () => '') },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
}

Element.prototype.getBoundingClientRect = function () {
  return { width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver = RO
;(window as any).ResizeObserver = RO
if (!(document as any).fonts) {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true }, configurable: true })
}

let rafQueue: FrameRequestCallback[] = []
const req = (cb: FrameRequestCallback) => { rafQueue.push(cb); return rafQueue.length }
;(window as any).requestAnimationFrame = req
;(globalThis as any).requestAnimationFrame = req
;(window as any).cancelAnimationFrame = () => {}
;(globalThis as any).cancelAnimationFrame = () => {}
const flushRaf = () => { const q = rafQueue; rafQueue = []; q.forEach((cb) => cb(0)) }

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useLaunchAckStore } = await import('../../../src/renderer/stores/launchAckStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { snapshot } = await import('./accounts-snapshot-harness')
const { forgetSpawnEnd } = await import('../../../src/renderer/utils/spawnEndNotice')
const { forgetSwitchOrigin } = await import('../../../src/renderer/utils/switchOrigin')
const { markFreshConversation, forgetFreshConversation } = await import('../../../src/renderer/utils/freshConversation')
const { markAttachOnly, forgetAttachOnly } = await import('../../../src/renderer/utils/attachOnly')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { partnerShellOf } = await import('../../../src/renderer/utils/partnerShell')
const { partnerPtyIdOf } = await import('../../../src/shared/multi-spawn-rule')

type Rec = Record<string, unknown>

const FIXTURES = path.resolve(process.cwd(), 'tests/fixtures/start-options')
/** Holds `text` to the recorded file of this name. */
function held(name: string, text: string): void {
  const file = path.join(FIXTURES, name)
  if (process.env.CCC_WRITE_RECORD === '1') { fs.mkdirSync(FIXTURES, { recursive: true }); fs.writeFileSync(file, text) }
  expect(text, name).toBe(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'))
}
/** A value as one line: a key whose value is undefined is shown as one, and the window's own part of a start mark, which
 *  differs at every load, is shown as `mark`. */
const show = (v: unknown): string => JSON.stringify(v, (k, x) => {
  if (k === 'startMark' && typeof x === 'string') return x.replace(/^[a-z0-9]{1,8}\./, 'mark.')
  return x === undefined ? '<undefined>' : x
})

const SSH = { host: 'host.example', port: 22, username: 'dev', remotePath: '~/proj' }

/** The assistants' options on a tab's record: all set, none, at their defaults, and wrong. A Claude Code or Codex tab
 *  with a slot of its own beside them (`harnessOptions`, the wrong ones) sends none of it. */
const CLAUDE: Record<string, Rec> = {
  set: {
    provider: 'claude', model: 'opus', effortLevel: 'max', permissionMode: 'acceptEdits', extraArgs: '--verbose', disableAutoMemory: true,
    enableCodexReview: true, loggingEnabled: false, legacyVersion: { enabled: true, version: '2.1.0' }, agentIds: ['agent-1'], profileId: 'profile-made-up', customName: 'Work name',
  },
  absent: {},
  defaults: { provider: 'claude', model: '', permissionMode: '', extraArgs: '', disableAutoMemory: false, enableCodexReview: false, loggingEnabled: true, legacyVersion: { enabled: false, version: '' }, agentIds: [] },
  wrong: {
    provider: 'claude', model: 42, effortLevel: 'extreme', permissionMode: 'anything', extraArgs: '--a\n--b', disableAutoMemory: 'yes', enableCodexReview: 'no',
    loggingEnabled: 'off', legacyVersion: 'old', agentIds: 'agent', codexOptions: { permissionsPreset: 'root' }, harnessOptions: { claude: { a: 1 }, other: { b: 2 } },
  },
}
const CODEX: Record<string, Rec> = {
  set: {
    provider: 'codex', model: '', providerAccountId: 'acc-work',
    codexOptions: { model: 'gpt-6-luna', reasoningEffort: 'high', permissionsPreset: 'unrestricted', extraArgs: '--search', loggingEnabled: false },
  },
  absent: { provider: 'codex' },
  defaults: { provider: 'codex', model: '', codexOptions: { permissionsPreset: 'default', model: '', extraArgs: '', loggingEnabled: true } },
  wrong: {
    provider: 'codex', effortLevel: 'max', providerAccountId: 'acc-unknown',
    codexOptions: { permissionsPreset: 'root', model: 'bad model', reasoningEffort: 'extreme', extraArgs: '--a; b', loggingEnabled: 'no', resumePermissions: 'all' },
    harnessOptions: { codex: { x: 1 } },
  },
}
const TERMINAL: Record<string, Rec> = {
  set: { shellOnly: true, terminalOptions: { command: 'htop', args: '-d 5', hasSecretArg: true, elevated: true, noCommandSecrets: true } },
  absent: { shellOnly: true },
  defaults: { shellOnly: true, terminalOptions: { command: '', args: '', hasSecretArg: false, elevated: false } },
  wrong: { shellOnly: true, terminalOptions: { command: 5, args: {}, elevated: 'yes' }, harnessOptions: 'slot' },
}
const ASSISTANTS = { claude: CLAUDE, codex: CODEX } as const

const tab = (over: Rec, place: 'here' | 'machine'): Rec => ({
  id: 's-1', label: 'api-server', color: '#89b4fa', configId: 'cfg-1',
  ...(place === 'here' ? { sessionType: 'local', workingDirectory: 'C:/proj' } : { sessionType: 'ssh', workingDirectory: '', sshConfig: SSH }),
  ...over,
})

/** The props App.tsx gives the view of a tab's own terminal. */
const propsOf = (s: any): Rec => ({
  sessionId: s.id, configId: s.configId, cwd: s.sessionType === 'local' ? s.workingDirectory : undefined, shellOnly: s.shellOnly,
  elevated: s.terminalOptions?.elevated, terminalOptions: s.terminalOptions, ssh: s.sshConfig, isActive: true, legacyVersion: s.legacyVersion,
  agentIds: s.agentIds, effortLevel: s.effortLevel, permissionMode: s.permissionMode, extraArgs: s.extraArgs, disableAutoMemory: s.disableAutoMemory,
  enableCodexReview: s.enableCodexReview, loggingEnabled: s.loggingEnabled, model: s.model, provider: s.provider, codexOptions: s.codexOptions,
})
/** The props PartnerTerminalPane gives the view of a tab's partner terminal. */
const partnerPropsOf = (s: any): Rec => {
  const shell = partnerShellOf(s, 'session')
  return { sessionId: partnerPtyIdOf(s.id, 'session'), configId: s.configId, cwd: shell.cwd, ssh: shell.ssh, shellOnly: true, isActive: true }
}

interface Case {
  name: string
  session: Rec
  partner?: boolean
  picker?: boolean
  /** Before the (first) mount. */
  before?: () => void
  /** A Restart after the first start, with this done before it: the Restart's request is recorded. */
  restart?: () => void
}

let container: HTMLDivElement
let root: Root
const mount = (c: Case, key: string): void => {
  const s = H.sessionState.sessions[0]
  act(() => { root.render(React.createElement(TerminalView as any, { key, ...(c.partner ? partnerPropsOf(s) : propsOf(s)) })) })
}
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await act(async () => { flushRaf(); await Promise.resolve(); await Promise.resolve() })
  // A question about a Codex launch's sign-in is answered yes, as a user who starts it.
  while (useLaunchAckStore.getState().queue.length > 0) {
    const [q] = useLaunchAckStore.getState().queue
    await act(async () => { useLaunchAckStore.getState().answer(q.requestId, true) })
    for (let i = 0; i < 8; i++) await act(async () => { flushRaf(); await Promise.resolve(); await Promise.resolve() })
  }
}

/** One case's start: the request sent (or that none was), and what the tab keeps of main's answer to it. */
async function run(c: Case, answer: unknown): Promise<{ request: unknown; kept: unknown }> {
  rafQueue = []
  spawn.mockClear()
  settles.length = 0
  H.updates.length = 0
  H.spawned.clear()
  H.tokens.clear()
  H.usePicker.on = c.picker === true
  for (const id of ['s-1', partnerPtyIdOf('s-1', 'session')]) { forgetSpawnEnd(id); forgetSwitchOrigin(id); forgetFreshConversation(id); forgetAttachOnly(id) }
  resetHostAccountsStore()
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  useLaunchAckStore.setState({ queue: [] })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: [], notNowIds: [] })
  H.sessionState.sessions = [c.session]
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  try {
    c.before?.()
    mount(c, 'a')
    await settle()
    if (c.restart) {
      await act(async () => { settles[0]?.resolve({ started: true }) })
      spawn.mockClear()
      settles.length = 0
      c.restart()
      H.spawned.clear()
      mount(c, 'b')
      await settle()
    }
    expect(spawn.mock.calls.length, `${c.name}: starts`).toBeLessThanOrEqual(1)
    const request = spawn.mock.calls.length ? spawn.mock.calls[0] : 'nothing sent'
    H.updates.length = 0
    await act(async () => { settles[0]?.resolve(answer) })
    for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
    const kept = H.updates.map((u) => [u.id, u.patch])
    return { request, kept }
  } finally {
    act(() => { root.unmount() })
    container.remove()
  }
}

const VARIANTS = ['set', 'absent', 'defaults', 'wrong'] as const

function cases(): Case[] {
  const out: Case[] = []
  for (const place of ['here', 'machine'] as const) {
    for (const [who, table] of Object.entries(ASSISTANTS)) {
      for (const v of VARIANTS) {
        const o = table[v]
        const n = `${who} ${place} ${v}`
        out.push({ name: n, session: tab(o, place) })
        out.push({ name: `${n}: partner`, session: tab(o, place), partner: true })
        out.push({
          name: `${n}: restored`,
          session: tab({ ...o, resumeUuid: '0198f0aa-0000-7000-8000-000000000001', resumeCwd: 'C:/proj/wt', ...(place === 'machine' ? { remoteVia: 'helper', sshReachedClaudeRunning: true } : {}) }, place),
        })
        out.push({ name: `${n}: restored with the list`, session: tab(o, place), picker: true })
        out.push({ name: `${n}: Restart`, session: tab({ ...o, resumeUuid: '0198f0aa-0000-7000-8000-000000000002', resumeCwd: 'C:/proj' }, place), restart: () => {} })
        out.push({ name: `${n}: Restart with a new conversation`, session: tab(o, place), restart: () => markFreshConversation('s-1') })
        out.push({ name: `${n}: a new conversation each time`, session: tab({ ...o, resumeUuid: '0198f0aa-0000-7000-8000-000000000003', resumeCwd: 'C:/proj' }, place), before: () => markFreshConversation('s-1', 'when-started') })
        out.push({ name: `${n}: Re-attach`, session: tab({ ...o, ...(place === 'machine' ? { remoteVia: 'helper' } : {}) }, place), before: () => markAttachOnly('s-1') })
        out.push({ name: `${n}: Ask`, session: tab({ ...o, kind: 'ask', askPrompt: 'How do I add a config?' }, place) })
        out.push({ name: `${n}: sign-in tab`, session: tab(place === 'here' ? { ...o, needsLogin: true, shellOnly: true } : { ...o, remoteAccountSignIn: true, shellOnly: true }, place) })
      }
    }
    for (const v of VARIANTS) {
      const n = `terminal ${place} ${v}`
      out.push({ name: n, session: tab(TERMINAL[v], place) })
      out.push({ name: `${n}: Restart`, session: tab(TERMINAL[v], place), restart: () => {} })
      out.push({ name: `${n}: partner`, session: tab(TERMINAL[v], place), partner: true })
    }
  }
  out.push({ name: 'codex machine not kept: a named account', session: { ...tab(CODEX.set, 'machine'), sshConfig: { ...SSH, detachable: false } } })
  out.push({ name: 'claude here: Start from this', session: tab({ ...CLAUDE.set, askPrompt: 'Carry on with the map', startFrom: true }, 'here') })
  out.push({ name: 'claude machine: carrying a conversation', session: tab({ ...CLAUDE.set, remoteVia: 'helper', carryConversation: true }, 'machine') })
  out.push({ name: 'an assistant this version does not have', session: tab({ provider: 'future', harnessOptions: { future: { a: 1 } } }, 'here') })
  return out
}

/** Main's answers to a start, and what each leaves on the tab. */
const ANSWERS: Array<[string, unknown]> = [
  ['launched with a preset and a version', { started: true, launched: { codexPreset: 'read-only', cliVersion: '0.155.1' } }],
  ['launched with a version alone', { started: true, launched: { cliVersion: '0.155.1' } }],
  ['started, nothing said of it', { started: true }],
  ['a kept session', { started: true, keptAtStart: true, launched: { codexPreset: 'plan', cliVersion: '9.9.9' } }],
  ['nothing started', { started: false }],
  ['no answer', undefined],
]

beforeAll(() => { composeRendererProviders() })

describe('what the window sends at a start', () => {
  it('is what the record holds, for every tab, place and set of options', async () => {
    const lines: string[] = []
    for (const c of cases()) {
      const { request } = await run(c, { started: true })
      lines.push(`${c.name}\t${show(request)}`)
    }
    held('window-requests.txt', `${lines.join('\n')}\n`)
  }, 120_000)

  it('and what it keeps on the tab of main\'s answer is what the record holds', async () => {
    const lines: string[] = []
    const asked: Case[] = []
    for (const place of ['here', 'machine'] as const) {
      asked.push({ name: `claude ${place}`, session: tab(CLAUDE.set, place) })
      asked.push({ name: `codex ${place}`, session: tab(CODEX.set, place) })
      asked.push({ name: `codex ${place} on Default`, session: tab(CODEX.defaults, place), picker: true })
      asked.push({ name: `codex ${place}: a terminal of it`, session: tab({ ...CODEX.set, shellOnly: true }, place) })
      asked.push({ name: `terminal ${place}`, session: tab(TERMINAL.set, place) })
      asked.push({ name: `codex ${place}: partner`, session: tab(CODEX.set, place), partner: true })
    }
    for (const c of asked) {
      for (const [said, answer] of ANSWERS) {
        const { kept } = await run(c, answer)
        lines.push(`${c.name} / ${said}\t${show(kept)}`)
      }
    }
    held('window-answers.txt', `${lines.join('\n')}\n`)
  }, 120_000)
})
