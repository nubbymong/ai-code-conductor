// @vitest-environment jsdom
// UNKN43 (2.1.3-beta.43): in the window, a saved tab or config that names an assistant this version does not have is left alone: named, never
// started, never taken for Claude Code or Codex, and written back as it was read, field by field. The made-up id below is one no version has.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { SessionState, SavedSession, DetachedRemote } from '../../../src/shared/types'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
let mounted: Array<{ root: Root; el: HTMLDivElement }> = []
function render(node: React.ReactNode): { container: HTMLDivElement } {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => root.render(node))
  mounted.push({ root, el })
  return { container: el }
}
function cleanup(): void {
  for (const m of mounted) { act(() => m.root.unmount()); m.el.remove() }
  mounted = []
}
const byTestId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement

const save = vi.fn(async (_state: SessionState) => true)
const killed: string[] = []
const restoredIds: string[] = []
const remoteEnds: string[] = []
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  session: { save, clear: vi.fn(async () => true), load: vi.fn(), hasSaved: vi.fn() },
  update: { restoreOutcomes: vi.fn(async (tabs: Array<{ id: string }>) => { restoredIds.push(...tabs.map((t) => t.id)); return tabs.map((t) => ({ id: t.id, outcome: 'resume' })) }) },
  pty: { tabsComingBack: () => {}, tabsRestored: () => {}, kill: (id: string) => { killed.push(id) } },
  ssh: { endRemoteTmux: vi.fn(async (a: unknown) => { remoteEnds.push(String(a)); return { ok: true } }) },
  webview: { forget: vi.fn(async () => true) },
}

const persistence = await import('../../../src/renderer/session-persistence')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useSshCloseStore, requestCloseSession, endRemoteAndClose } = await import('../../../src/renderer/stores/sshCloseStore')
const { closeSessionBatch } = await import('../../../src/renderer/utils/closeSessionBatch')
const { broadcastTargets } = await import('../../../src/renderer/lib/commandBroadcast')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const gate = await import('../../../src/renderer/hooks/useLaunchConfig')
const { handoverTabsOf } = await import('../../../src/renderer/lib/update-handover')
const { wouldAskTab, readTab } = await import('../../../src/renderer/lib/restore-run-app')
const { migrateColorRecords } = await import('../../../src/renderer/utils/migrateIdentityColors')
const { configsToEnableMultiSpawn } = await import('../../../src/renderer/utils/multiSpawn')
const { shouldUseResumePicker } = await import('../../../src/renderer/utils/resumePicker')
const { matchDetachedRemotes, pairDetachedEntry } = await import('../../../src/renderer/utils/detachedRemotes')
const { launchableInGroup } = await import('../../../src/renderer/components/sidebar/sessionsPanelState')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { keptRows } = await import('../../../src/renderer/utils/keptRows')
const { launchAskConductor, _resetAskLaunchForTest } = await import('../../../src/renderer/lib/askConductor')
const { liveLocalAsk } = await import('../../../src/renderer/components/AskAppStatePublisher')

const FUTURE = 'futureai'
const SENTENCE = 'This version of the app does not have futureai. Update the app to use this session.'
const LOCAL = 'abcdef0123456789abcdef71'
const REMOTE = 'abcdef0123456789abcdef72'
const CLAUDE = 'abcdef0123456789abcdef73'
const DID = '0123456789abcdef0123456789abcdef'

const localTab = (): Record<string, unknown> => ({
  id: LOCAL, label: 'Parts bin', customName: 'Gearbox', workingDirectory: 'C:/work/parts', color: '#89B4FA', sessionType: 'local', provider: FUTURE,
  profileId: 'profile-x', providerAccountId: 'acct-0123456789abcdef', resumeUuid: 'r-1', resumeCwd: 'C:/work/parts', futureOptions: { depth: 3 }, launchedCliVersion: 'next',
})
const remoteTab = (): Record<string, unknown> => ({
  id: REMOTE, label: 'Far away', workingDirectory: '', color: '#A6E3A1', sessionType: 'ssh', provider: FUTURE, remoteVia: 'helper', remoteDid: DID,
  sshConfig: { host: 'host.example', port: 22, username: 'sam', remotePath: '~', extraField: true }, machineName: 'Box', futureMark: 'keep',
})
const claudeTab = (): Record<string, unknown> => ({ id: CLAUDE, label: 'Other', workingDirectory: 'C:/work', color: '#89B4FA', identityColorKey: 'blue', sessionType: 'local', provider: 'claude' })
const state = (...sessions: Record<string, unknown>[]): SessionState => ({ sessions: sessions as unknown as SavedSession[], activeSessionId: null, savedAt: 1 })
const bare = (s: unknown) => JSON.parse(JSON.stringify(s)) as Record<string, unknown>
const written = (id: string) => bare(persistence.buildSessionState().sessions.find((s) => s.id === id))
const sessionOf = (id: string) => useSessionStore.getState().sessions.find((s) => s.id === id)!
const restore = async (...tabs: Record<string, unknown>[]) => { await persistence.restoreSavedSessions(state(...tabs), { current: false }, {}) }

beforeEach(() => {
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useDetachedRemotesStore.setState({ entries: [] })
  useSshCloseStore.setState({ pending: null })
  killed.length = 0
  restoredIds.length = 0
  remoteEnds.length = 0
})
afterEach(cleanup)

describe('a saved tab of an assistant this version does not have', () => {
  it('starts nothing: restored Not started, asked no resume question', async () => {
    await restore(localTab(), remoteTab())
    expect(sessionOf(LOCAL).neverStarted).toBe(true)
    expect(sessionOf(REMOTE).neverStarted).toBe(true)
    expect(shouldUseResumePicker(LOCAL)).toBe(false)
  })

  it('is asked no resume question when it names no conversation either; a Claude Code tab in the same state is', async () => {
    const { resumeUuid: _uuid, resumeCwd: _cwd, ...bare } = localTab()
    await restore({ ...bare, id: 'abcdef0123456789abcdef75' }, { ...claudeTab(), id: 'abcdef0123456789abcdef76' })
    expect(shouldUseResumePicker('abcdef0123456789abcdef75')).toBe(false)
    expect(shouldUseResumePicker('abcdef0123456789abcdef76')).toBe(true)
  })

  it('is written back as it was read, field by field, also fields this version does not know', async () => {
    await restore(localTab(), remoteTab(), claudeTab())
    expect(written(LOCAL)).toEqual(localTab())
    expect(written(REMOTE)).toEqual(remoteTab())
  })

  // Mutant: write the option fields this version's assistants have no value for, so that they go over what was read.
  it('keeps the options on a Terminal only one, which this version writes over', async () => {
    const options = { claudeOptions: { model: 'future-large', depth: 3 }, codexOptions: { reasoningEffort: 'next' } }
    await restore({ ...localTab(), shellOnly: true, ...options })
    const out = written(LOCAL)
    expect({ claudeOptions: out.claudeOptions, codexOptions: out.codexOptions }).toEqual(options)
  })

  it('stays so after another tab is closed, and after the order changes', async () => {
    await restore(localTab(), remoteTab(), claudeTab())
    useSessionStore.getState().removeSession(CLAUDE)
    useSessionStore.setState({ sessions: [sessionOf(REMOTE), sessionOf(LOCAL)] })
    expect(written(LOCAL)).toEqual(localTab())
    expect(written(REMOTE)).toEqual(remoteTab())
  })

  it('can be renamed, and only the name changes', async () => {
    await restore(localTab())
    useSessionStore.getState().updateSession(LOCAL, { customName: 'Renamed' })
    expect(written(LOCAL)).toEqual({ ...localTab(), customName: 'Renamed' })
    useSessionStore.getState().updateSession(LOCAL, { customName: undefined })
    const out = written(LOCAL)
    expect('customName' in out).toBe(false)
  })

  it('an entry that names no assistant is a Claude entry, as before (guard)', async () => {
    const { provider: _none, ...old } = claudeTab()
    await restore(old)
    expect(written(CLAUDE).provider).toBe('claude')
  })

  it('is no Claude Code or Codex: no capabilities of one, no broadcast, no update hand-over', async () => {
    await restore(localTab(), claudeTab())
    const caps = sessionCapabilities(sessionOf(LOCAL))
    expect(caps.agent).toBeNull()
    expect(caps.agentName).toBe('')
    expect(broadcastTargets(useSessionStore.getState().sessions)).toEqual([CLAUDE])
    expect(handoverTabsOf(useSessionStore.getState().sessions).map((t) => t.id)).toEqual([CLAUDE])
  })

  it('is not named to main as a live tab at the next start', async () => {
    await persistence.restorePlanAtStart(state(localTab(), claudeTab()), '2.1.3-beta.43')
    expect(restoredIds).toEqual([CLAUDE])
  })

  it('the Restoring screen does not wait for it and nothing is asked', async () => {
    await restore(remoteTab())
    expect(readTab(REMOTE)).toBe('ready')
    expect(wouldAskTab(REMOTE)).toBeNull()
  })

  it('refuses a Restart with the sentence', async () => {
    await restore(localTab())
    expect(gate.restartLaunchRefusal(sessionOf(LOCAL), [])).toContain(SENTENCE)
  })

  it('closes on this computer: no dialog, the tab goes', async () => {
    await restore(localTab())
    requestCloseSession(LOCAL)
    expect(useSshCloseStore.getState().pending).toBeNull()
    expect(useSessionStore.getState().sessions).toEqual([])
  })

  it('closes on another machine: no End or Leave question, nothing ended there, and the holder keeps a card', async () => {
    await restore(remoteTab())
    requestCloseSession(REMOTE)
    expect(useSshCloseStore.getState().pending).toBeNull()
    expect(remoteEnds).toEqual([])
    expect(useSessionStore.getState().sessions).toEqual([])
    expect(useDetachedRemotesStore.getState().entries.map((e: DetachedRemote) => e.sessionId)).toEqual([REMOTE])
  })

  it('a bulk close keeps its card too', async () => {
    await restore(remoteTab(), claudeTab())
    closeSessionBatch([REMOTE, CLAUDE])
    expect(useDetachedRemotesStore.getState().entries.map((e: DetachedRemote) => e.sessionId)).toEqual([REMOTE])
  })

  it('a terminal-only tab that names it is a terminal', async () => {
    const term = { ...localTab(), id: 'abcdef0123456789abcdef74', shellOnly: true }
    await restore(term)
    expect(sessionOf(term.id as string).neverStarted).toBeUndefined()
    expect(written(term.id as string)).toEqual(term)
  })

  it('a change made in such a terminal is saved over the entry as read, and what this version does not know stays', async () => {
    await restore({ ...localTab(), shellOnly: true, claudeOptions: { model: 'm-1' } }, { ...remoteTab(), shellOnly: true })
    const gh = { enabled: true, repoSlug: 'owner/parts' }
    useSessionStore.getState().updateSession(LOCAL, { githubIntegration: gh, label: 'Shell', customName: undefined })
    useSessionStore.getState().updateSession(REMOTE, { githubIntegration: gh })
    const local = written(LOCAL)
    expect(local).toMatchObject({ provider: FUTURE, githubIntegration: gh, label: 'Shell', claudeOptions: { model: 'm-1' }, providerAccountId: 'acct-0123456789abcdef', futureOptions: { depth: 3 }, launchedCliVersion: 'next' })
    expect(local.customName).toBeUndefined()
    expect(written(REMOTE)).toMatchObject({ provider: FUTURE, githubIntegration: gh, futureMark: 'keep', sshConfig: { host: 'host.example', extraField: true } })
  })
})

describe('the card a remote tab of it leaves, whichever way it is left', () => {
  const claudeThere = { id: 'cfg-c', label: 'Other', sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'host.example', port: 22, username: 'sam', remotePath: '~' } }
  // Its own config is gone, so no config at the same place takes it.
  const saysWhichAndNoOtherTakesIt = () => {
    const left = useDetachedRemotesStore.getState().entries
    expect(left.map((e: DetachedRemote) => e.assistant)).toEqual([FUTURE])
    expect(matchDetachedRemotes(left, claudeThere as never)).toEqual([])
    expect(pairDetachedEntry(left[0], [claudeThere] as never)).toEqual({ kind: 'deleted' })
  }

  it("the resume prompt's Don't open records its assistant", () => {
    persistence.closeDeclinedTabs(state({ ...remoteTab(), configId: 'cfg-f' }), 1)
    saysWhichAndNoOtherTakesIt()
  })

  it('End with no answer from its machine records it too', async () => {
    ;(window as any).electronAPI.machines = { remote: { endTab: vi.fn(async () => ({ ok: false })) } }
    await restore({ ...remoteTab(), configId: 'cfg-f' })
    await endRemoteAndClose(REMOTE)
    saysWhichAndNoOtherTakesIt()
    delete (window as any).electronAPI.machines
  })
})

describe('Ask Conductor beside a saved Ask tab of it', () => {
  it('a question starts a new Ask session; nothing is written to the old tab, which is saved as read', async () => {
    const write = vi.fn()
    ;(window as any).electronAPI.pty.write = write
    ;(window as any).electronAPI.help = { workspace: async () => 'C:/help' }
    const old = { ...localTab(), kind: 'ask' }
    await restore(old)
    _resetAskLaunchForTest()
    const id = await launchAskConductor('How do I add an account?')
    expect(id).not.toBe(LOCAL)
    expect(sessionOf(id).provider).toBe('claude')
    expect(write).not.toHaveBeenCalled()
    expect(written(LOCAL)).toEqual(old)
    // What Ask reads of the app is the new one's, never the old tab's.
    expect(liveLocalAsk(useSessionStore.getState().sessions)?.id).toBe(id)
  })
})

describe('a saved config of an assistant this version does not have', () => {
  const cfg = () => ({ id: 'cfg-f', label: 'Parts bin', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local' as const, provider: FUTURE as never, futureOptions: { depth: 3 } })
  const settings = { claudeEnabled: true, codexEnabled: true }

  it('cannot start, with the sentence, whatever Claude Code and Codex are set to', () => {
    for (const s of [settings, { claudeEnabled: false, codexEnabled: false }]) {
      expect(gate.isConfigLaunchBlocked(cfg(), s)).toBe(true)
      expect(gate.launchBlockedReason(cfg(), s)).toBe(SENTENCE)
      expect(gate.launchBlockedTag(cfg(), s)).toBe('Not available')
      expect(gate.launchBlockedTabText(cfg(), s)).toContain(SENTENCE)
      expect(gate.buildLaunchSession(cfg() as never)).toBeNull()
    }
  })

  it('a Terminal config that names it is a terminal', () => {
    expect(gate.isConfigLaunchBlocked({ ...cfg(), shellOnly: true }, settings)).toBe(false)
  })

  it('is not given a colour key or Multi Spawn by this version', () => {
    expect(migrateColorRecords([cfg()]).records[0]).toEqual(cfg())
    expect(configsToEnableMultiSpawn([cfg()], [{ configId: 'cfg-f' }, { configId: 'cfg-f' }] as never, [])).toEqual([])
  })
})

describe('beside other saved work', () => {
  const base = { label: 'Parts bin', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local' as const, groupId: 'g1' }

  it('a group started at once starts the others and not it', () => {
    const configs = [{ ...base, id: 'cfg-c', label: 'Other', provider: 'claude' }, { ...base, id: 'cfg-f', provider: FUTURE }]
    const targets = launchableInGroup(configs as never, 'g1', new Map())
    expect(targets.map((c) => gate.buildLaunchSession(c)?.provider ?? null)).toEqual(['claude', null])
  })

  it("the card a closed remote tab of it leaves is its own config's alone, while that config names the same assistant", () => {
    const card = { sessionId: REMOTE, configId: 'cfg-f', host: 'host.example', port: 22, username: 'sam', remotePath: '~', mux: 'helper', label: 'Far away', detachedAt: 1, assistant: FUTURE }
    const own = { id: 'cfg-f', sessionType: 'ssh', provider: FUTURE, sshConfig: { host: 'host.example', port: 22, username: 'sam', remotePath: '~' } }
    expect(matchDetachedRemotes([card as never], own as never)).toHaveLength(1)
    expect(matchDetachedRemotes([card as never], { ...own, provider: 'claude' } as never)).toEqual([])
    expect(matchDetachedRemotes([card as never], { ...own, provider: 'codex' } as never)).toEqual([])
    expect(matchDetachedRemotes([card as never], { ...own, id: 'cfg-c', provider: 'claude' } as never)).toEqual([])
  })

  it('its kept session on a machine is listed with no Re-attach', () => {
    const cfg = { id: 'cfg-f', label: 'Parts bin', sessionType: 'ssh', provider: FUTURE, sshConfig: { host: 'host.example', port: 22, username: 'sam', remotePath: '~' } }
    const card = { sessionId: REMOTE, configId: 'cfg-f', host: 'host.example', port: 22, username: 'sam', remotePath: '~', mux: 'helper', label: 'Far away', detachedAt: 1, assistant: FUTURE }
    const [row] = keptRows([{ sid: 's1', appSessionId: REMOTE, running: true, attached: false }] as never, [card as never], [cfg as never], new Set(), new Map())
    expect(row.label).toBe('Far away')
    expect(row.config).toBeUndefined()
  })

  it('a setting saved for it is kept', () => {
    useSettingsStore.getState().hydrate({ futureaiEnabled: true, footerHiddenBuckets: ['futureai:Weekly'] } as never)
    const after = useSettingsStore.getState().settings as unknown as Record<string, unknown>
    expect(after.futureaiEnabled).toBe(true)
    expect(after.footerHiddenBuckets).toContain('futureai:Weekly')
  })
})

describe('the Resume sessions window', () => {
  it('tags a saved tab of it Not available and names it by its own name, never Claude', async () => {
    const { default: ResumeWindow } = await import('../../../src/renderer/components/ResumeWindow')
    render(<ResumeWindow sessions={[localTab() as never]} standing={{ answers: {}, done: true, slow: false }} onResume={() => {}} onDontOpen={() => {}} />)
    expect(byTestId('resume-chip-state').textContent).toBe('Not available')
    expect(byTestId('harness-pill').getAttribute('aria-label')).toBe(FUTURE)
    expect(byTestId('resume-chip').getAttribute('aria-label')).toBe(`Gearbox, ${FUTURE}, This computer, Not started. ${SENTENCE}`)
    expect(document.querySelector('[data-testid^="provider-mark-claude"]')).toBeNull()
  })
})
