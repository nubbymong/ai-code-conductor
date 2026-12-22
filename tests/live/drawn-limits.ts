// What the status strip is given for a machine's answer of the limits read (2.1.3-beta.42, PARI42 PR 8), for the live cases that
// read a made-up file on a real host: the report handed to the app's own receiver (session-signals/helper-status.ts
// noteHelperLimits) for a tab on an account this computer does not hold, with the app's window and the parts that need Electron
// as stand-ins. Nothing is written to disk: the launch record is not plugged in.
import { vi } from 'vitest'
import type { HelperLimitsReport } from '../../src/shared/helper-limits'

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)) }

/** The fields of the last status sent to the window after the report: what the strip draws. */
export async function drawnFromLimits(tab: string, report: HelperLimitsReport, email: string): Promise<Record<string, unknown>> {
  vi.doMock('electron', () => ({ BrowserWindow: class {} }))
  vi.doMock('../../src/main/account-color', () => ({ decorateStatuslineWithColour: (d: Record<string, unknown>) => d }))
  vi.doMock('../../src/main/background-context', () => ({ isBackgroundContext: () => false }))
  vi.doMock('../../src/main/sentinel/index', () => ({ sentinelObserve: () => {} }))
  vi.doMock('../../src/main/providers', () => {
    const provider = { deliverStatusline: () => {}, healGlobalStatusline: () => {} }
    return { getProvider: () => provider, tryGetProvider: () => provider }
  })
  vi.doMock('../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {}, logError: () => {}, logDebug: () => {} }))
  const { setHelperAccount, noteHelperStart, noteHelperLimits, endHelperAccount } = await import('../../src/main/session-signals/helper-status')
  const { setStatusWindow } = await import('../../src/main/session-signals/status-post')
  const sent: Array<Record<string, unknown>> = []
  const window = { isDestroyed: () => false, webContents: { send: (_channel: string, payload: Record<string, unknown>) => { sent.push(payload) } } }
  setStatusWindow(() => window as never)
  setHelperAccount(tab, { account: email }, { profiles: async () => [], usage: async () => ({ status: 'error' }) as never })
  noteHelperStart(tab, 'launch', 'e2e-machine')
  await settle()
  noteHelperLimits(tab, report, Date.now())
  await settle()
  const last = sent[sent.length - 1] ?? {}
  endHelperAccount(tab)
  return last
}
