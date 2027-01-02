// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { useLogsStore } from '../../../src/renderer/stores/useLogsStore'
import { sessionCapabilities } from '../../../src/renderer/lib/session-capabilities'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: LogsButton } = await import('../../../src/renderer/components/LogsButton')

const render = async (el: React.ReactElement) => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(el) })
  return { container, cleanup: () => { act(() => { root.unmount() }); container.remove() } }
}

describe('LogsButton', () => {
  beforeEach(() => {
    useLogsStore.setState({ bySessionId: {} })
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, loggingEnabled: true } }))
  })

  it('renders when logging is enabled and toggles the store on click', async () => {
    const { container, cleanup } = await render(<LogsButton sessionId="s1" />)
    const btn = container.querySelector('button')!
    expect(btn).toBeTruthy()
    await act(async () => { btn.click() })
    expect(useLogsStore.getState().bySessionId['s1'].isOpen).toBe(true)
    cleanup()
  })

  it('renders nothing when logging is disabled', async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, loggingEnabled: false } }))
    const { container, cleanup } = await render(<LogsButton sessionId="s1" />)
    expect(container.querySelector('button')).toBeNull()
    cleanup()
  })

  it('P3.12: live on a local Codex session (not dimmed); still dimmed on SSH, with the host named', async () => {
    const codex = sessionCapabilities({ provider: 'codex', sessionType: 'local', configId: 'c' } as never)
    const a = await render(<LogsButton sessionId="s1" structuralReason={codex.logsEmptyReason} />)
    const btn = a.container.querySelector('button')!
    expect(btn.getAttribute('data-dimmed')).toBeNull()
    expect(btn.getAttribute('title')).toBe('Open transcripts')
    a.cleanup()
    const ssh = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'box' } } as never)
    const b = await render(<LogsButton sessionId="s2" structuralReason={ssh.logsEmptyReason} remoteHost={ssh.remoteHost} />)
    expect(b.container.querySelector('button')!.getAttribute('data-dimmed')).toBe('true')
    expect(b.container.querySelector('button')!.getAttribute('title')).toContain('box')
    b.cleanup()
  })

  it('a session on another machine whose conversation is copied here has a live button', async () => {
    const ssh = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'box' }, remoteConversations: true } as never)
    const b = await render(<LogsButton sessionId="s3" structuralReason={ssh.logsEmptyReason} remoteHost={ssh.remoteHost} />)
    const btn = b.container.querySelector('button')!
    expect(btn.getAttribute('data-dimmed')).toBeNull()
    expect(btn.getAttribute('title')).toBe('Open transcripts')
    b.cleanup()
  })

  // LG1 (2.1.3-beta.39): a session on another machine says whose, and that it is not
  // read: the machine's own name, then Not read in the tooltip's lower case. The host
  // is only the fallback for a machine that has no name.
  describe('a session on another machine: <machine>: not read', () => {
    const remote = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'dev-host' } } as never, 'build-box')
    const titleOf = (c: HTMLElement) => c.querySelector('button')!.getAttribute('title')

    it('names the machine, not its host, when the machine has a name', async () => {
      const { container, cleanup } = await render(
        <LogsButton sessionId="s3" structuralReason={remote.logsEmptyReason} remoteHost={remote.remoteHost} machineName={remote.machineName} />,
      )
      expect(container.querySelector('button')!.getAttribute('data-dimmed')).toBe('true')
      expect(titleOf(container)).toBe('build-box: not read')
      cleanup()
    })

    it('falls back to the host for a machine with no name', async () => {
      const { container, cleanup } = await render(<LogsButton sessionId="s4" structuralReason="ssh" remoteHost="dev-host" />)
      expect(titleOf(container)).toBe('dev-host: not read')
      cleanup()
    })

    it('with neither, still says it is not read, and not that the transcript lives anywhere', async () => {
      const { container, cleanup } = await render(<LogsButton sessionId="s5" structuralReason="ssh" />)
      expect(titleOf(container)).toBe('Not read')
      cleanup()
    })

    it('the shell\'s tooltip is unchanged', async () => {
      const { container, cleanup } = await render(<LogsButton sessionId="s6" structuralReason="shell-only" />)
      expect(titleOf(container)).toBe('Transcripts — nothing to show here: a shell has no transcript')
      cleanup()
    })
  })
})
