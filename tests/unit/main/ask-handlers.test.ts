// ask:answer and ask:cancel (src/main/ipc/ask-handlers.ts): to the app's own
// window only, a question of at most 2,000 characters, and what the app gives a
// run (which assistant, which are on, the version, the system).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  on: new Set<string>(),
  settings: {} as Record<string, unknown>,
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => unknown) => { h.handlers.set(channel, fn) } },
  app: { getVersion: () => '9.8.7' },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => h.settings }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null, providerOnNow: (id: string) => h.on.has(id) }))
vi.mock('../../../src/main/providers/core', () => ({
  listProviderPackages: () => [{ id: 'claude', displayName: 'Claude Code' }, { id: 'codex', displayName: 'Codex' }],
  tryGetProviderPackage: (id: string) => ({ id, review: { run: async () => ({ ok: true, text: id }) } }),
}))

import { appAskDeps, registerAskHandlers, stopAskAnswers } from '../../../src/main/ipc/ask-handlers'
import { IPC } from '../../../src/shared/ipc-channels'

const webContents = { mainFrame: {} }
const win = { isDestroyed: () => false, webContents }
const own = { sender: webContents, senderFrame: webContents.mainFrame }
const foreign = [{ sender: {}, senderFrame: {} }, { sender: webContents, senderFrame: {} }, { sender: webContents, senderFrame: null }]

const answers = { answer: vi.fn(async () => ({ ok: true as const, answer: 'yes' })), cancel: vi.fn() }
const call = (channel: string, event: unknown, args?: unknown) => h.handlers.get(channel)!(event, args)

beforeEach(() => {
  h.handlers.clear(); h.on.clear(); h.settings = {}
  answers.answer.mockClear(); answers.cancel.mockClear()
  registerAskHandlers(() => win as never, answers)
})

describe('the two channels', () => {
  it('are ask:answer and ask:cancel', () => {
    expect([IPC.ASK_ANSWER, IPC.ASK_CANCEL]).toEqual(['ask:answer', 'ask:cancel'])
    expect([...h.handlers.keys()]).toEqual(['ask:answer', 'ask:cancel'])
  })

  it('answer the app window\'s own frame, and nobody else', async () => {
    expect(await call(IPC.ASK_ANSWER, own, { question: 'how?' })).toEqual({ ok: true, answer: 'yes' })
    expect(await call(IPC.ASK_CANCEL, own)).toBe(true)
    for (const event of foreign) {
      expect(await call(IPC.ASK_ANSWER, event, { question: 'how?' })).toEqual({ ok: false, reason: 'no-answer' })
      expect(await call(IPC.ASK_CANCEL, event)).toBe(false)
    }
    expect(answers.answer).toHaveBeenCalledTimes(1)
    expect(answers.cancel).toHaveBeenCalledTimes(1)
  })

  it('take a question of at most 2,000 characters, and only as { question }', async () => {
    await call(IPC.ASK_ANSWER, own, { question: 'x'.repeat(2000) })
    for (const bad of [undefined, null, 'how?', {}, { question: 7 }, { question: 'x'.repeat(2001) }]) {
      expect(await call(IPC.ASK_ANSWER, own, bad), JSON.stringify(bad)?.slice(0, 40)).toEqual({ ok: false, reason: 'no-answer' })
    }
    expect(answers.answer).toHaveBeenCalledTimes(1)
  })

  it('a run still going is stopped when the app says so', () => {
    stopAskAnswers()
    expect(answers.cancel).toHaveBeenCalledTimes(1)
  })
})

describe('what the app gives a run', () => {
  it('the assistant Ask Conductor runs on: the one on, the saved choice with both, none with neither', () => {
    const deps = appAskDeps()
    expect(deps.assistant()).toBeNull()
    h.on.add('codex')
    expect(deps.assistant()).toBe('codex')
    h.on.add('claude')
    expect(deps.assistant()).toBe('claude')
    h.settings = { askConductorProvider: 'codex' }
    expect(deps.assistant()).toBe('codex')
    h.on.delete('codex')
    expect(deps.assistant()).toBe('claude')
  })

  it('the names of the assistants on, the version, the system and a temporary folder', () => {
    const deps = appAskDeps()
    h.on.add('codex')
    expect(deps.assistantsOn()).toEqual(['Codex'])
    expect(deps.version).toBe('9.8.7')
    expect(['Windows', 'macOS', 'Linux']).toContain(deps.system)
    expect(deps.tmp).toBeTruthy()
    expect(deps.review('codex')).not.toBeNull()
  })
})
