// @vitest-environment jsdom
// The way back to no account (#990): a Claude Code tab on this computer that Switch account moved from no account to one
// says so once it has ended, and Switch back starts it on none again, on the conversation it was last on. Its config's
// remembered account goes back with it.
//
// PURE: the real list, stores, switch, cards and main's config accounts record; a fake window.electronAPI; nothing spawns.
// How a start ends is written on the tab's record as the terminal view writes it: an end is ptyExited, and so is a start
// the project's settings refused; a start main refused at once is neverStarted and ptyExited; a spawn that threw is
// neverStarted alone.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const NOW = Date.UTC(2027, 0, 1, 12, 0, 0)
const HOUR = 3_600_000
const ADDED = { id: 'profile-added', name: 'Second', accountEmail: 'second@example.com', createdAt: 1 }
const OTHER = { id: 'profile-other', name: 'Other', accountEmail: 'other@example.com', createdAt: 1 }
const FIRST = { id: 'profile-first', name: 'First', accountEmail: 'first@example.com', createdAt: 1, isPrimary: true }
const DID = '0123456789abcdef0123456789abcdef'
const OTHER_ASSISTANT_ACCOUNT = 'acct-0123456789abcdef'
const A = { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: 'C:/work' }
const B = { uuid: '7c9e6679-7425-40de-944b-e07fc1f90ae7', cwd: 'C:/work' }
type Profile = { id: string; name: string; accountEmail: string; createdAt: number; isPrimary?: boolean }
type Conversation = { uuid: string; cwd: string } | null

const signedIn = (p: Profile) => ({ profileId: p.id, accountEmail: p.accountEmail, oauthEmail: p.accountEmail, hasRefreshToken: true, expiresAt: NOW + HOUR, refreshTokenExpiresAt: NOW + 240 * HOUR })
let profiles: Profile[] = [ADDED]
let conversation: Conversation = null
const kill = vi.fn()
const resumeTarget = vi.fn(async (_sessionId: string): Promise<Conversation> => conversation)
const forgets: unknown[] = []

;(window as any).electronAPI = {
  update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') },
  session: { save: vi.fn(async () => true) },
  pty: { kill, write: vi.fn() },
  logsdb: { getResumeTarget: resumeTarget },
  accountProfiles: { authInfo: vi.fn(async () => profiles.map(signedIn)), refreshIdentity: vi.fn(async () => null), list: vi.fn(async () => profiles) },
  accountUsage: { lastKnown: vi.fn(async () => []), fetchOne: vi.fn(async () => null) },
  accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) },
  accounts: {
    usageHistory: vi.fn(async () => []), sessions: vi.fn(async () => []),
    forgetConfigAccount: vi.fn(async (req: { configId: string; providerId?: 'claude'; thisComputer?: true }) => {
      forgets.push(req)
      forgetConfigAccounts(req.configId, req.providerId, req.thisComputer)
      return true
    }),
  },
  machines: { remote: { sessions: vi.fn(async () => ({ machines: [] })), onAccountsChanged: vi.fn(() => () => {}), list: async () => [], accounts: async () => ({}) } },
}

const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()
const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { endHush, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { forgetAccountsKeptSessions } = await import('../../../src/renderer/components/accounts/useAccountSessions')
const { useSwitchChoiceStore, cancelSwitchWait, claudeSwitchBackTarget, offersSwitchBackToNone, forgetClosedTabSwitch } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useConfigAccountsStore, _resetConfigAccountsStoreForTest } = await import('../../../src/renderer/stores/configAccountsStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { default: HostSignInNotice } = await import('../../../src/renderer/components/HostSignInNotice')
const { buildLaunchSession } = await import('../../../src/renderer/hooks/useLaunchConfig')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const { PROVIDER_IDS } = await import('../../../src/shared/providers/ids')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')
const { takeFreshConversation } = await import('../../../src/renderer/utils/freshConversation')
const { shouldUseResumePicker } = await import('../../../src/renderer/utils/resumePicker')
const { initConfigAccounts, noteConfigLaunch, configAccountEntries, forgetConfigAccounts, _resetConfigAccountsForTest } = await import('../../../src/main/config-accounts')
import type { Session } from '../../../src/renderer/stores/sessionStore'

/** The assistant whose accounts are not the app's profiles. */
const OTHER_ASSISTANT = PROVIDER_IDS[1]
const CONFIG = { id: 'cfg1', label: 'web-app', workingDirectory: 'C:/work', color: '#89b4fa', sessionType: 'local', provider: 'claude' }
const tab = (over: Partial<Session> = {}): Session => ({
  id: 'sess-1', configId: CONFIG.id, label: 'web-app', workingDirectory: 'C:/work', model: '', color: '#89b4fa',
  status: 'idle', createdAt: 1_000, sessionType: 'local', provider: 'claude', ...over,
} as Session)

// Claude Code's question about which account a conversation belongs to, its first answer selected.
const row = (text: string) => ({ text, typed: text })
const ACCOUNT_QUESTION = [
  row(String.fromCharCode(0x2500).repeat(80)), row(' This session belongs to another account'), row(''),
  row(' Started as    work-at-example'), row(' Logged in as  home-at-example'), row(''),
  row(` ${String.fromCharCode(0x276f)} Exit Claude Code`), row('   Change login'), row('   Copy to home-at-example and continue'), row(''),
  row(` Enter to confirm ${String.fromCharCode(0x00b7)} Esc to exit`),
]

let el: HTMLDivElement
let root: Root
let offScreen: (() => void) | null = null
const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const pill = () => byTest('strip-account-pill')
const card = () => byTest('claude-switch-back-card')
const endNote = () => byTest('claude-account-prompt-end')
const live = () => useSessionStore.getState().getSession('sess-1')!
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
/** A press, past the moment presses are ignored for after what is under it changed. */
const click = async (target: HTMLElement | null) => {
  if (!target) throw new Error('nothing to press')
  vi.setSystemTime(Date.now() + 500)
  await act(async () => { target.click() })
  await flush()
}
/** The status line and the tab's own surfaces, as the app mounts them. */
async function strip(session: Session): Promise<void> {
  useSessionStore.setState({ sessions: [session], activeSessionId: session.id } as never)
  markSpawned(session.id)
  await act(async () => { root.render(<><SessionStatusStrip sessionId="sess-1" /><SwitchAccountTabHost sessionId="sess-1" shown /><HostSignInNotice /></>) })
  await flush()
}
const accounts = (list: Profile[]) => {
  profiles = list
  useAccountProfilesStore.setState({ profiles: list } as never)
}
const update = async (fields: Partial<Session>) => {
  await act(async () => { useSessionStore.getState().updateSession('sess-1', fields) })
  await flush()
}
/** How the tab's run ends, as the terminal view writes it. */
const END = {
  ended: { ptyExited: true },
  refused: { neverStarted: true, ptyExited: true },
  threw: { neverStarted: true },
  refusedByProject: { ptyExited: true },
} as const
const ends = (how: keyof typeof END = 'ended') => update(END[how])
/** Main notes the account the tab's start names, as it does for a config's session, and pushes the record. */
const started = (over: Record<string, unknown> = {}) => {
  const s = live()
  noteConfigLaunch({ configId: s.configId, providerId: 'claude', profileId: s.profileId, sessionId: s.id, ...over })
  useConfigAccountsStore.getState().receive(configAccountEntries())
}
/** Switch account from the status line: the pick, then the conversation's answer where it asks. */
const switchTo = async (id: string, answer?: 'carry' | 'new') => {
  await click(pill())
  await click(byTest(`switch-row-${id}`))
  if (answer) await click(byTest(`switch-ask-${answer}`))
  expect(live().profileId).toBe(id)
}
const switchBack = () => click(byTest('claude-switch-back'))
const resumes = () => ({ uuid: live().resumeUuid, cwd: live().resumeCwd })
/** A read of the conversation main has not answered yet. */
const heldRead = () => {
  let answer: (t: Conversation) => void = () => {}
  resumeTarget.mockImplementationOnce(() => new Promise<Conversation>((r) => { answer = r }))
  return async (t: Conversation) => {
    await act(async () => { answer(t) })
    await flush()
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  endHush()
  kill.mockClear()
  resumeTarget.mockClear()
  forgets.length = 0
  conversation = null
  accounts([ADDED])
  forgetSwitchListReads()
  forgetAccountsKeptSessions()
  resetHostAccountsStore()
  useTabLinkStore.setState({ links: {} } as never)
  useSwitchMenuStore.getState().close()
  useConfigStore.setState({ configs: [CONFIG], groups: [] } as never)
  _resetConfigAccountsStoreForTest()
  useConfigAccountsStore.setState({ entries: [], loaded: true })
  const files = new Map<string, string>()
  initConfigAccounts({
    file: () => 'config-accounts.json',
    profileProviderId: () => 'claude',
    read: (f) => { const t = files.get(f); if (t === undefined) throw Object.assign(new Error('none'), { code: 'ENOENT' }); return t },
    write: (f, t) => { files.set(f, t) },
  })
  useSettingsStore.setState((st: any) => ({ isLoaded: true, settings: { ...st.settings, sidebarCompact: false, claudeEnabled: true } }) as never)
  el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
})
afterEach(async () => {
  cancelSwitchWait('sess-1')
  forgetClosedTabSwitch('sess-1')
  useSwitchChoiceStore.setState({ request: null, work: null })
  useSwitchMenuStore.getState().close()
  await act(async () => { root.unmount() })
  el.remove()
  document.body.innerHTML = ''
  offScreen?.()
  offScreen = null
  clearSpawned('sess-1')
  useAccountGateStore.getState().consumePredetermined('sess-1')
  takeFreshConversation('sess-1')
  _resetConfigAccountsForTest()
  vi.useRealTimers()
})

describe('the way back after a switch from no account', () => {
  it('a start refused on the one added account: the card says where the tab runs, and Switch back starts it on none again', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    started()
    expect(buildLaunchSession(CONFIG as never)!.profileId).toBe(ADDED.id)
    await ends('refused')

    expect(card()!.textContent).toContain('This session now runs on Second')
    expect(card()!.querySelector('p')!.textContent).toBe('Before, it ran on none of your accounts. Switch back starts it that way again.')
    expect([...card()!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Dismiss', 'Switch back'])
    expect(endNote()).toBeNull()

    takeFreshConversation('sess-1')
    shouldUseResumePicker('sess-1')
    const before = live().createdAt
    kill.mockClear()
    vi.setSystemTime(Date.now() + 1000)
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(live().createdAt).not.toBe(before)
    expect(kill).toHaveBeenCalledWith('sess-1', 'restart')
    // Nothing was ever begun: a new conversation, and no list to pick from.
    expect(takeFreshConversation('sess-1')).toBe(true)
    expect(shouldUseResumePicker('sess-1')).toBe(false)
    expect(live().resumeUuid).toBeUndefined()
    expect(card()).toBeNull()
    // The config goes back too: its next new tab names no account.
    expect(configAccountEntries()).toEqual([])
    expect(buildLaunchSession(CONFIG as never)!.profileId).toBeUndefined()
  })

  it('a spawn that threw (not started, no exit) is offered it too', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    await ends('threw')
    expect(card()).not.toBeNull()
  })

  it('a tab that has not ended shows no card', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    expect(card()).toBeNull()
  })

  it('a carried switch, then an end: the conversation the tab was last on opens', async () => {
    conversation = A
    await strip(tab())
    await switchTo(ADDED.id, 'carry')
    await ends()
    conversation = B
    takeFreshConversation('sess-1')
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(resumes()).toEqual(B)
    expect(takeFreshConversation('sess-1')).toBe(false)
  })

  it('a new conversation begun on the account, then an end: that conversation opens on none', async () => {
    conversation = A
    await strip(tab())
    await switchTo(ADDED.id, 'new')
    expect(takeFreshConversation('sess-1')).toBe(true)
    conversation = B
    await ends()
    expect(card()).not.toBeNull()
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(resumes()).toEqual(B)
    expect(takeFreshConversation('sess-1')).toBe(false)
  })

  it('a new conversation whose start was refused: the one before the switch opens, as main still knows it', async () => {
    conversation = A
    await strip(tab())
    await switchTo(ADDED.id, 'new')
    await ends('refused')
    await switchBack()
    expect(resumes()).toEqual(A)
    expect(takeFreshConversation('sess-1')).toBe(false)
  })

  it('a tab not started since the app opened keeps the conversation its record names', async () => {
    conversation = B
    await strip(tab({ resumeUuid: A.uuid, resumeCwd: A.cwd }))
    await switchTo(ADDED.id, 'carry')
    await ends('refused')
    await switchBack()
    expect(resumes()).toEqual(A)
  })

  it('a conversation main cannot be asked about is left to the restart, as for any switch', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    await ends()
    resumeTarget.mockRejectedValueOnce(new Error('gone'))
    takeFreshConversation('sess-1')
    shouldUseResumePicker('sess-1')
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(takeFreshConversation('sess-1')).toBe(false)
    expect(shouldUseResumePicker('sess-1')).toBe(true)
  })

  it('a run that ended with no conversation main can name is restarted as usual, which lists the folder\'s', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    await ends()
    takeFreshConversation('sess-1')
    shouldUseResumePicker('sess-1')
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(takeFreshConversation('sess-1')).toBe(false)
    expect(shouldUseResumePicker('sess-1')).toBe(true)
  })

  it('a second press while main is asked does nothing more', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    await ends()
    const answer = heldRead()
    resumeTarget.mockClear()
    kill.mockClear()
    await switchBack()
    await switchBack()
    await answer(A)
    expect(resumeTarget).toHaveBeenCalledTimes(1)
    expect(kill.mock.calls.filter((c) => c[0] === 'sess-1')).toHaveLength(1)
  })

  it.each([
    ['started again and ended again', () => update({ createdAt: 9_999 })],
    ['running again', () => update({ ptyExited: undefined })],
    ['closed', () => act(async () => { useSessionStore.setState({ sessions: [] }) })],
  ] as Array<[string, () => Promise<unknown>]>)('a tab %s while main was asked is left alone', async (what, change) => {
    await strip(tab())
    await switchTo(ADDED.id)
    await ends()
    const answer = heldRead()
    await switchBack()
    await change()
    kill.mockClear()
    await answer(A)
    expect(kill).not.toHaveBeenCalled()
    expect(useSessionStore.getState().getSession('sess-1')?.profileId ?? 'closed').toBe(what === 'closed' ? 'closed' : ADDED.id)
    expect(forgets).toEqual([])
  })

  it('a press that was left alone can be made again', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    await ends()
    const answer = heldRead()
    await switchBack()
    await update({ createdAt: 9_999 })
    await answer(A)
    expect(live().profileId).toBe(ADDED.id)
    await switchBack()
    expect(live().profileId).toBeUndefined()
  })

  it('a Switch back to an account leaves the config\'s record to the start it makes', async () => {
    accounts([ADDED, OTHER])
    offScreen = registerScreenReader('sess-1', () => ACCOUNT_QUESTION)
    await strip(tab({ profileId: OTHER.id }))
    await switchTo(ADDED.id)
    started()
    await ends()
    await click(byTest('claude-account-prompt-switch-back'))
    expect(live().profileId).toBe(OTHER.id)
    expect(forgets).toEqual([])
    expect(buildLaunchSession(CONFIG as never)!.profileId).toBe(ADDED.id)
  })

  it('Dismiss lets it go for good: no card at a later end', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    await ends()
    await click(byTest('claude-switch-back-dismiss'))
    expect(card()).toBeNull()
    expect(claudeSwitchBackTarget(live())).toBeNull()
    await update({ ptyExited: undefined, createdAt: 5_000 })
    await ends()
    expect(card()).toBeNull()
    expect(live().profileId).toBe(ADDED.id)
  })

  it('while the end note of Claude Code\'s account question shows it is the only card, and its Switch back is as before', async () => {
    let screen = ACCOUNT_QUESTION
    offScreen = registerScreenReader('sess-1', () => screen)
    conversation = A
    await strip(tab())
    await switchTo(ADDED.id, 'carry')
    started()
    // Every node that is ever added to the page, a card drawn for one pass included.
    const drawn: string[] = []
    const watch = new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) if (n instanceof HTMLElement) drawn.push(n.getAttribute('data-testid') ?? '')
    })
    watch.observe(document.body, { childList: true, subtree: true })
    await ends()
    expect(endNote()!.textContent).toContain('Claude Code ended at its account question')
    expect(endNote()!.textContent).toContain('Switch back to the default account to carry on with it there')
    expect(card()).toBeNull()
    // A second end at the question, the tab having started again meanwhile: still one card.
    await update({ ptyExited: undefined, createdAt: 5_000 })
    await ends()
    // And the tab's surfaces mounted afresh on a tab already ended there.
    await act(async () => { root.render(<></>) })
    await act(async () => { root.render(<SwitchAccountTabHost sessionId="sess-1" shown />) })
    await flush()
    watch.disconnect()
    expect(drawn).toContain('claude-account-prompt-end')
    expect(drawn).not.toContain('claude-switch-back-card')

    takeFreshConversation('sess-1')
    await click(byTest('claude-account-prompt-switch-back'))
    expect(live().profileId).toBeUndefined()
    // Main finds the conversation, as for any switch back there.
    expect(live().resumeUuid).toBeUndefined()
    expect(takeFreshConversation('sess-1')).toBe(false)
    expect(buildLaunchSession(CONFIG as never)!.profileId).toBeUndefined()
  })

  it('with the end note dismissed the way back is still there, alone', async () => {
    offScreen = registerScreenReader('sess-1', () => ACCOUNT_QUESTION)
    await strip(tab())
    await switchTo(ADDED.id)
    await ends()
    expect(card()).toBeNull()
    await click(byTest('claude-account-prompt-end-dismiss'))
    expect(endNote()).toBeNull()
    expect(card()).not.toBeNull()
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(card()).toBeNull()
  })
})

describe('who is not offered the card', () => {
  it('a tab that ran on the primary account, not on none', async () => {
    accounts([FIRST, ADDED])
    await strip(tab())
    await switchTo(ADDED.id)
    await ends()
    expect(card()).toBeNull()
  })

  it('a tab switched from one account to another', async () => {
    accounts([ADDED, OTHER])
    await strip(tab({ profileId: OTHER.id }))
    await switchTo(ADDED.id)
    await ends()
    expect(card()).toBeNull()
  })

  it('a new conversation switch from an account is not noted, as before', async () => {
    accounts([ADDED, OTHER])
    conversation = A
    await strip(tab({ profileId: OTHER.id }))
    await switchTo(ADDED.id, 'new')
    expect(claudeSwitchBackTarget(live())).toBeNull()
  })

  it('a tab on a machine', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    const onMachine = { sessionType: 'ssh' as const, sshConfig: { host: 'build-box', port: 22, username: 'dev', remotePath: '~' } as never }
    expect(offersSwitchBackToNone(live())).toBe(true)
    expect(offersSwitchBackToNone({ ...live(), ...onMachine })).toBe(false)
    await update(onMachine)
    await ends()
    expect(card()).toBeNull()
  })

  it('Ask Conductor: its carried switch offers no card', async () => {
    accounts([ADDED, OTHER])
    await strip(tab({ kind: 'ask', configId: undefined }))
    await switchTo(ADDED.id)
    await ends()
    expect(card()).toBeNull()
  })

  it('Ask Conductor: its new conversation is not noted, as before', async () => {
    accounts([ADDED, OTHER])
    conversation = A
    await strip(tab({ kind: 'ask', configId: undefined }))
    await switchTo(ADDED.id, 'new')
    expect(claudeSwitchBackTarget(live())).toBeNull()
  })
})

describe('the config\'s record after Switch back', () => {
  it('a choice another tab of the config made since stays', async () => {
    accounts([ADDED, OTHER])
    await strip(tab())
    await switchTo(ADDED.id)
    started({ machineId: DID, accountId: ADDED.id })
    started()
    started({ profileId: OTHER.id, sessionId: 'sess-2' })
    await ends()
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(forgets).toEqual([])
    expect(buildLaunchSession(CONFIG as never)!.profileId).toBe(OTHER.id)
  })

  it('only this computer\'s Claude Code entry goes: the other assistant\'s and a machine\'s stay', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    started({ providerId: OTHER_ASSISTANT, providerAccountId: OTHER_ASSISTANT_ACCOUNT })
    started({ machineId: DID, accountId: ADDED.id })
    started()
    await ends()
    await switchBack()
    expect(forgets).toEqual([{ configId: CONFIG.id, providerId: 'claude', thisComputer: true }])
    const left = [{ configId: CONFIG.id, providerId: OTHER_ASSISTANT, accountId: OTHER_ASSISTANT_ACCOUNT }, { configId: CONFIG.id, providerId: 'claude', accountId: ADDED.id, machineId: DID }]
    expect(configAccountEntries()).toEqual(left)
    expect(useConfigAccountsStore.getState().entries).toEqual(left)
  })

  it('a start the project\'s settings refused (ended, not marked Not started) has the way back too, and lists the folder\'s conversations', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    started()
    await ends('refusedByProject')
    expect(card()).not.toBeNull()
    takeFreshConversation('sess-1')
    shouldUseResumePicker('sess-1')
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(takeFreshConversation('sess-1')).toBe(false)
    expect(shouldUseResumePicker('sess-1')).toBe(true)
    expect(configAccountEntries()).toEqual([])
    expect(buildLaunchSession(CONFIG as never)!.profileId).toBeUndefined()
  })

  it('a read that fails on a tab marked Not started lists the folder\'s conversations, not a new one', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    await ends('refused')
    resumeTarget.mockRejectedValueOnce(new Error('gone'))
    takeFreshConversation('sess-1')
    shouldUseResumePicker('sess-1')
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(takeFreshConversation('sess-1')).toBe(false)
    expect(shouldUseResumePicker('sess-1')).toBe(true)
  })

  it('another config on the same account keeps its record', async () => {
    noteConfigLaunch({ configId: 'cfg0', providerId: 'claude', profileId: ADDED.id, sessionId: 'sess-0' })
    await strip(tab())
    await switchTo(ADDED.id)
    started()
    await ends()
    await switchBack()
    expect(forgets).toEqual([{ configId: CONFIG.id, providerId: 'claude', thisComputer: true }])
    expect(configAccountEntries()).toEqual([{ configId: 'cfg0', providerId: 'claude', accountId: ADDED.id }])
  })

  it('a way back the Multi Spawn rule refuses changes nothing and can be pressed again', async () => {
    await strip(tab())
    await switchTo(ADDED.id)
    started()
    await ends('threw')
    await act(async () => { useSessionStore.setState((s) => ({ sessions: [...s.sessions, tab({ id: 'sess-2', createdAt: 2_000 })] })) })
    kill.mockClear()
    await switchBack()
    expect(kill).not.toHaveBeenCalled()
    expect(forgets).toEqual([])
    expect(live().profileId).toBe(ADDED.id)
    expect(card()).not.toBeNull()
    await act(async () => { useSessionStore.setState((s) => ({ sessions: s.sessions.filter((x) => x.id !== 'sess-2') })) })
    await switchBack()
    expect(live().profileId).toBeUndefined()
    expect(configAccountEntries()).toEqual([])
  })

  it('a tab that came back to the account from another one is not said to have run on none before', async () => {
    accounts([ADDED, OTHER])
    conversation = A
    await strip(tab())
    await switchTo(ADDED.id, 'new')
    useTabLinkStore.setState({ links: {} } as never)
    await switchTo(OTHER.id, 'new')
    useTabLinkStore.setState({ links: {} } as never)
    await switchTo(ADDED.id, 'new')
    await ends()
    expect(card()).toBeNull()
  })
})
