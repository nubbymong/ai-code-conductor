// This computer's reads and actions on the Machines page (2.1.3-beta.32,
// lane L6; kept from the page as it shipped): its helper's
// status on open, each time the page comes back to the front, and after each
// action, the newest read winning; its self-test; Re-attach and End of a
// terminal its helper holds; and its tools reading, by a call of its own
// that lands after the page (D55), "Not read" when it fails.
import { useCallback, useEffect, useRef, useState } from 'react'
import { MACHINES_NO_ANSWER, type HeldSession, type MachineStatus, type SelfTestResult } from '../../../shared/machines'
import type { MachineReasonCode } from '../../../shared/machine-reason-words'
import type { MachineToolStamp } from '../../../shared/machine-tools'
import { showHeldTerminalTab } from '../../utils/heldTerminalTab'
import { usePageCloseEffect } from '../../stores/paneOcclusionStore'

/** What an action on This computer said: its done word, or its reason. */
export interface LocalResult { ok: boolean; code?: MachineReasonCode; data?: string }

export interface ThisComputer {
  status: MachineStatus | null
  /** The last read failed (the bridge threw). */
  readFailed: boolean
  /** An action runs: its key ('self-test', 'end:<id>', 'reattach:<id>'). */
  busy: string | null
  /** The self-test the helper reports, or the one this page ran, newer first. */
  selfTest: SelfTestResult | undefined
  /** The tools reading; null while it is on its way. */
  tools: MachineToolStamp[] | null
  /** The reading failed: its line's code. */
  toolsFailed: MachineReasonCode | null
  refresh: () => Promise<void>
  runSelfTest: () => Promise<SelfTestResult>
  reattach: (s: HeldSession) => Promise<LocalResult>
  end: (s: HeldSession) => Promise<LocalResult>
}

function newer(a: SelfTestResult | undefined, b: SelfTestResult | undefined): SelfTestResult | undefined {
  if (!a) return b
  if (!b) return a
  return b.at > a.at ? b : a
}

/** A refusal's reason as the page draws it: its code's line, else its text as data. */
function refusal(r: { messageCode?: MachineReasonCode; messageData?: string; message?: string }): LocalResult {
  return r.messageCode ? { ok: false, code: r.messageCode, ...(r.messageData ? { data: r.messageData } : {}) } : { ok: false, data: r.message ?? MACHINES_NO_ANSWER }
}

export function useThisComputer(active: boolean): ThisComputer {
  const [status, setStatus] = useState<MachineStatus | null>(null)
  const [readFailed, setReadFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [ranSelfTest, setRanSelfTest] = useState<SelfTestResult | undefined>(undefined)
  const [tools, setTools] = useState<MachineToolStamp[] | null>(null)
  const [toolsFailed, setToolsFailed] = useState<MachineReasonCode | null>(null)
  const mounted = useRef(true)
  const readSeq = useRef(0)
  const toolsSeq = useRef(0)

  // False only when the page goes for good: an action the user started goes on
  // while its page is hidden (PageHost), and its answer ends its busy state when
  // it comes, not when the page is shown again.
  useEffect(() => { mounted.current = true }, [])
  usePageCloseEffect(() => { mounted.current = false })

  const refresh = useCallback(async () => {
    const seq = ++readSeq.current
    try {
      const next = await window.electronAPI.machines.status()
      if (!mounted.current || seq !== readSeq.current) return
      setStatus(next)
      setReadFailed(false)
      // A self-test this page ran says nothing of a helper no longer running.
      const st = next?.helper?.state
      if (st !== 'ready' && st !== 'failed') setRanSelfTest(undefined)
    } catch {
      if (!mounted.current || seq !== readSeq.current) return
      setReadFailed(true)
    }
  }, [])

  const readTools = useCallback(async (again: boolean) => {
    const seq = ++toolsSeq.current
    const door = window.electronAPI.machines.tools
    if (typeof door !== 'function') { setToolsFailed('tools-not-read'); return }
    try {
      const r = await door(again)
      if (!mounted.current || seq !== toolsSeq.current) return
      if (r && r.ok === true && Array.isArray(r.reading?.tools)) { setTools(r.reading.tools); setToolsFailed(null) } else { setTools(null); setToolsFailed('tools-not-read') }
    } catch {
      if (!mounted.current || seq !== toolsSeq.current) return
      setTools(null)
      setToolsFailed('tools-not-read')
    }
  }, [])

  // Read on open and each time the page comes back to the front; the tools
  // after it, by their own call, so the page never waits on them.
  useEffect(() => {
    if (!active) return
    void refresh()
    void readTools(false)
  }, [active, refresh, readTools])

  const run = useCallback(async <T,>(key: string, work: () => Promise<T>): Promise<T> => {
    setBusy(key)
    try {
      return await work()
    } finally {
      await refresh()
      if (mounted.current) setBusy(null)
    }
  }, [refresh])

  const runSelfTest = useCallback(() => run('self-test', async () => {
    let result: SelfTestResult
    try {
      result = await window.electronAPI.machines.runSelfTest()
    } catch {
      result = { ok: false, at: Date.now(), detailCode: 'self-test-no-answer', detail: MACHINES_NO_ANSWER }
    }
    if (mounted.current) setRanSelfTest(result)
    return result
  }), [run])

  const reattach = useCallback((s: HeldSession) => run(`reattach:${s.id}`, async (): Promise<LocalResult> => {
    try {
      const r = await window.electronAPI.machines.reattach(s.id)
      if (r.ok && showHeldTerminalTab(r.tab)) return { ok: true }
      return r.ok ? { ok: false, code: 'already-showing' } : refusal(r)
    } catch {
      return { ok: false, code: 'no-answer' }
    }
  }), [run])

  const end = useCallback((s: HeldSession) => run(`end:${s.id}`, async (): Promise<LocalResult> => {
    try {
      const r = await window.electronAPI.machines.endSession(s.id)
      return r.ok ? { ok: true } : refusal(r)
    } catch {
      return { ok: false, code: 'no-answer' }
    }
  }), [run])

  return {
    status,
    readFailed,
    busy,
    selfTest: newer(status?.helper?.selfTest, ranSelfTest),
    tools,
    toolsFailed,
    refresh: async () => { await Promise.all([refresh(), readTools(true)]) },
    runSelfTest,
    reattach,
    end,
  }
}
