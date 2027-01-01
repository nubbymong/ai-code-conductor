// @vitest-environment jsdom
/**
 * The context-percent fix round: a terminal-only tab runs no
 * agent, so the AI usage popover must not read it as a session of either
 * provider. A tab with no provider counts as Claude (useLaunchConfig), so the
 * popover's "Claude session" pick took a terminal-only tab opened after the
 * last Claude tab, and showed that tab's 5h and 7d (which the shell-text parse
 * is the one writer of) as Claude Code's, or "no session telemetry" while a
 * live Claude session had readings. The harness is
 * ai-usage-popover-weekly-only.test.tsx's.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: AiUsagePopover } = await import('../../../src/renderer/components/AiUsagePopover')
const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true } })
  useGitHubStore.setState({ aiUsage: null, aiUsageStatus: 'pending', aiUsageCycle: null })
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  useSessionStore.setState({ sessions: [], activeSessionId: null } as never)
})

async function render(sessions: Array<Record<string, unknown>>, activeSessionId: string) {
  useSessionStore.setState({ sessions: sessions.map((s) => ({ status: 'idle', ...s })), activeSessionId } as never)
  await act(async () => {
    root.render(React.createElement(AiUsagePopover, { open: true, onClose: () => {} }))
  })
}

/** The text of one provider's card ("Claude", "Codex"). */
function card(title: string): string {
  const el = Array.from(container.querySelectorAll('div.rounded.border')).find((d) => (d.textContent ?? '').startsWith(title))
  if (!el) throw new Error(`no ${title} card`)
  return el.textContent ?? ''
}

// The older Claude Code session with real readings, and a Codex session.
const CLAUDE = { id: 'claude-1', createdAt: 1, provider: 'claude', rateLimitCurrent: 30, rateLimitWeekly: 50 }
const CODEX = { id: 'codex-1', createdAt: 2, provider: 'codex', rateLimitCurrent: 66 }

describe('AI usage popover: a terminal-only tab is not a Claude or Codex session', () => {
  it('Codex tab active, a newer terminal-only tab with no provider: the Claude card reads the Claude session (30%, 50%)', async () => {
    const terminal = { id: 'term-1', createdAt: 3, shellOnly: true, rateLimitCurrent: 80, rateLimitWeekly: 90 }
    await render([CLAUDE, CODEX, terminal], 'codex-1')
    const claude = card('Claude')
    expect(claude).toContain('5h window 30%')
    expect(claude).toContain('7d window 50%')
    expect(claude).not.toContain('80%')
    expect(claude).not.toContain('90%')
    expect(claude).not.toContain('no session telemetry this run')
    // The Codex card is the active Codex session's, as before.
    expect(card('Codex')).toContain('5h window 66%')
  })

  it('the terminal-only tab is the active one (stored as provider claude + shellOnly): the Claude card still reads the Claude session', async () => {
    const terminal = { id: 'term-1', createdAt: 3, provider: 'claude', shellOnly: true, rateLimitCurrent: 80, rateLimitWeekly: 90 }
    await render([CLAUDE, CODEX, terminal], 'term-1')
    const claude = card('Claude')
    expect(claude).toContain('5h window 30%')
    expect(claude).toContain('7d window 50%')
    expect(claude).not.toContain('80%')
    expect(claude).not.toContain('90%')
  })

  it('only a terminal-only tab open: no Claude session, whatever its shell text read', async () => {
    const terminal = { id: 'term-1', createdAt: 3, shellOnly: true, rateLimitCurrent: 80, rateLimitWeekly: 90 }
    await render([terminal], 'term-1')
    const claude = card('Claude')
    expect(claude).toContain('no Claude session this run')
    expect(claude).toContain('no session telemetry this run')
    expect(claude).not.toContain('80%')
    expect(container.textContent).not.toContain('90%')
  })

  it('a terminal-only tab stored with provider codex is not the Codex session either', async () => {
    const terminal = { id: 'term-1', createdAt: 3, provider: 'codex', shellOnly: true, rateLimitCurrent: 12 }
    await render([CLAUDE, CODEX, terminal], 'claude-1')
    const codex = card('Codex')
    expect(codex).toContain('5h window 66%')
    expect(codex).not.toContain('12%')
  })
})

describe('AI usage popover: a tab of an assistant this version does not have is not a Claude one (2.1.3-beta.43)', () => {
  it('a newer tab of it leaves the Claude card reading the Claude session', async () => {
    const unknown = { id: 'future-1', createdAt: 3, provider: 'futureai', rateLimitCurrent: 80, rateLimitWeekly: 90 }
    await render([CLAUDE, CODEX, unknown], 'codex-1')
    const claude = card('Claude')
    expect(claude).toContain('5h window 30%')
    expect(claude).not.toContain('80%')
  })
})
