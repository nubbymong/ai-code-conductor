/**
 * One function says what a session can do. The bar, the dialog, the Logs button
 * and the Settings page read it and nothing else -- so a Codex session is never
 * called "Claude" again, and an SSH session's partner shell is described where
 * it runs: since 2.1.1 on the host, as the session is. Command buttons
 * v1 (ADR-040, PR 2): a machine is named by its given name, never its
 * address, and a partner button whose place is 'here' runs on this computer.
 */
import { describe, it, expect } from 'vitest'
import { sessionCapabilities } from '../../../src/renderer/lib/session-capabilities'
import { machineWord, tabPlaceWord } from '../../../src/renderer/lib/command-place'

/** The place word of a partner line on this tab (the words the bar and the
 *  dialog say, lib/command-place.ts), for a button at the session's machine
 *  or, with `here`, at this computer. */
const partnerWord = (c: ReturnType<typeof sessionCapabilities>, place?: 'here') =>
  tabPlaceWord({ kind: 'shell', target: 'partner', place }, c, 'shell')

const local = (over: Record<string, unknown> = {}) => ({ provider: 'claude', sessionType: 'local', configId: 'cfg', ...over }) as never
const ssh = (over: Record<string, unknown> = {}) => ({ provider: 'claude', sessionType: 'ssh', configId: 'cfg', sshConfig: { host: 'build-box', port: 22, username: 'u', remotePath: '/' }, ...over }) as never

describe('sessionCapabilities', () => {
  it('local Claude: an agent named Claude, everything local, logs indexable, snap allowed', () => {
    const c = sessionCapabilities(local())
    expect(c.agent).toBe('claude')
    expect(c.agentName).toBe('Claude')
    expect(c.mainAccepts).toBe('prompt')
    expect(c.mainRunsOn).toBe('local')
    expect(c.panesOnDifferentMachines).toBe(false)
    expect(c.canIndexLogs).toBe(true)
    expect(c.logsEmptyReason).toBeNull()
    expect(c.canSendImageToAgent).toBe(true)
    expect(c.hasConfig).toBe(true)
    expect(c.mainPaneIsShell).toBe(false)
  })

  it('local Codex: the agent is Codex -- never the word Claude -- and (P3.12) its logs are indexed', () => {
    const c = sessionCapabilities(local({ provider: 'codex' }))
    expect(c.agent).toBe('codex')
    expect(c.agentName).toBe('Codex')
    expect(c.logsEmptyReason).toBeNull()
    expect(c.canIndexLogs).toBe(true)
    // Where a prompt goes names no harness (2.1.3-beta.31): the Agent.
    expect(tabPlaceWord({ kind: 'prompt', target: 'claude' }, c, 'prompt')).toBe('Agent')
  })

  it('terminal-only: no agent, the main pane accepts a shell line, no snap, no transcript', () => {
    const c = sessionCapabilities(local({ shellOnly: true }))
    expect(c.agent).toBeNull()
    expect(c.agentName).toBe('')
    expect(c.mainAccepts).toBe('shell')
    expect(c.mainPaneIsShell).toBe(true)
    expect(c.canSendImageToAgent).toBe(false)
    expect(c.logsEmptyReason).toBe('shell-only')
    expect(tabPlaceWord({ kind: 'shell', target: 'claude' }, c, 'shell')).toBe('This terminal')
  })

  // #86: the partner of an SSH session is a plain shell on the session's own
  // host (PartnerTerminalPane). It was a shell on this computer, and every
  // label that said so becomes false; they all read this function.
  it('SSH Claude: the main pane and the partner are both on the host, logs live on the host; the words name the machine by its name', () => {
    const c = sessionCapabilities(ssh(), 'build-box')
    expect(c.mainRunsOn).toBe('remote')
    expect(c.partnerRunsOn).toBe('remote')
    expect(c.remoteHost).toBe('build-box')
    expect(c.panesOnDifferentMachines).toBe(false)
    expect(c.logsEmptyReason).toBe('ssh')
    expect(c.runsOn('claude')).toBe('remote')
    expect(c.runsOn('partner')).toBe('remote')
    expect(c.machineName).toBe('build-box')
    expect(partnerWord(c)).toBe('build-box')
    // Command buttons v1: this computer's partner of the same tab.
    expect(c.runsOn('partner', 'here')).toBe('local')
    expect(partnerWord(c, 'here')).toBe('This computer')
  })

  it('a machine with no name read is the session\'s machine in the words, never its address', () => {
    const c = sessionCapabilities(ssh({ sshConfig: { host: '10.1.2.3', port: 22, username: 'u' } }))
    expect(c.machineName).toBeUndefined()
    expect(machineWord(c)).toBe("Session's machine")
    expect(partnerWord(c)).toBe("Session's machine")
    expect(partnerWord(c)).not.toContain('10.1.2.3')
  })

  it('an SSH tab with no ssh block: its partner is a shell on this computer (PartnerTerminalPane has nothing to connect with), and the labels say so', () => {
    const c = sessionCapabilities(ssh({ sshConfig: undefined }))
    expect(c.mainRunsOn).toBe('remote')
    expect(c.partnerRunsOn).toBe('local')
    expect(c.panesOnDifferentMachines).toBe(true)
    expect(c.runsOn('partner')).toBe('local')
    expect(partnerWord(c)).toBe('This computer')
    expect(c.canDeliverSecret('partner')).toBe(true)
  })

  it('a local session\'s partner is on this computer, as before, and its label names no machine', () => {
    const c = sessionCapabilities(local(), 'build-box')
    expect(c.partnerRunsOn).toBe('local')
    expect(c.runsOn('partner')).toBe('local')
    expect(c.runsOn('partner', 'here')).toBe('local')
    expect(c.machineName).toBeUndefined()
    expect(partnerWord(c)).toBe('This computer')
    expect(partnerWord(c, 'here')).toBe('This computer')
  })

  it('a tab on a machine whose conversation is copied here has transcripts; one with no copy, or a machine left out, has none', () => {
    const copied = sessionCapabilities(ssh({ remoteConversations: true }))
    expect(copied.logsEmptyReason).toBeNull()
    expect(copied.canIndexLogs).toBe(true)
    expect(copied.mainRunsOn).toBe('remote')
    expect(sessionCapabilities(ssh({ remoteConversations: false })).logsEmptyReason).toBe('ssh')
    expect(sessionCapabilities(ssh()).logsEmptyReason).toBe('ssh')
    expect(sessionCapabilities(ssh({ shellOnly: true, remoteConversations: true })).logsEmptyReason).toBe('shell-only')
  })

  it('shell-only takes precedence over ssh and codex for the logs reason, as LogsPane does', () => {
    expect(sessionCapabilities(ssh({ shellOnly: true })).logsEmptyReason).toBe('shell-only')
    expect(sessionCapabilities(local({ provider: 'codex', shellOnly: true })).logsEmptyReason).toBe('shell-only')
  })

  describe('canDeliverSecret -- a secret reaches only a LOCAL shell spawn', () => {
    it('local Claude: the partner shell yes, the agent pane no (a reference typed into a TUI is text)', () => {
      const c = sessionCapabilities(local())
      expect(c.canDeliverSecret('partner')).toBe(true)
      expect(c.canDeliverSecret('claude')).toBe(false)
    })
    it('local terminal-only: both shells are local spawns', () => {
      const c = sessionCapabilities(local({ shellOnly: true }))
      expect(c.canDeliverSecret('claude')).toBe(true)
      expect(c.canDeliverSecret('partner')).toBe(true)
    })
    it('SSH: never -- the main pane and (#86) the partner both run on the host, where main sets no env var', () => {
      expect(sessionCapabilities(ssh()).canDeliverSecret('claude')).toBe(false)
      expect(sessionCapabilities(ssh()).canDeliverSecret('partner')).toBe(false)
      expect(sessionCapabilities(ssh({ shellOnly: true })).canDeliverSecret('claude')).toBe(false)
      expect(sessionCapabilities(ssh({ shellOnly: true })).canDeliverSecret('partner')).toBe(false)
    })
    it('SSH, this computer\'s partner (Command buttons v1): yes, it is a shell spawned here; an unknown place never', () => {
      expect(sessionCapabilities(ssh()).canDeliverSecret('partner', 'here')).toBe(true)
      expect(sessionCapabilities(ssh({ shellOnly: true })).canDeliverSecret('partner', 'here')).toBe(true)
      expect(sessionCapabilities(ssh()).canDeliverSecret('claude', 'here')).toBe(false)
      expect(sessionCapabilities(local()).canDeliverSecret('partner', null)).toBe(false)
    })
  })

  it('a session with no config (Ask Conductor, a resumed folder) says so', () => {
    const c = sessionCapabilities(local({ configId: undefined, kind: 'ask' }))
    expect(c.hasConfig).toBe(false)
    expect(c.isAsk).toBe(true)
  })

  it('tolerates a missing session (defaults to local Claude with no config)', () => {
    const c = sessionCapabilities(undefined)
    expect(c.agent).toBe('claude')
    expect(c.hasConfig).toBe(false)
    expect(c.mainRunsOn).toBe('local')
  })
})
