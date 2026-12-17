/**
 * The update flow's machines page (2.1.3-beta.38, the upgrade migration):
 * once per computer, straight after the notes, every machine an old SSH
 * config reaches is offered for the session helper, and every session an
 * older build left under tmux can be ended.
 *
 * Built from approved parts only: the onboarding page's frame and footer,
 * the Machines page's rows (state dot, name, configs as the quiet second
 * part, reason line) and the Add panel's consent block, its words
 * unchanged. No sentence: states and one-to-three-word actions from the
 * closed maps (shared/upgrade-move-words.ts).
 *
 * Install is a press: PREPARE (reaches no machine) gives the consent,
 * shown as the Add panel shows it, and only its Install runs ADD; the
 * other system's answer asks again. Install all asks each consent in turn.
 * No password is typed here: a saved one signs in through the askpass, and
 * a passphrase is asked in the sign-in dialog, which opens over these
 * pages. Continue records every unanswered row as skipped and ends the run
 * when nothing follows.
 */
import { useEffect, useRef, useState } from 'react'
import { DialogButton } from '../components/ui/Dialog'
import { CANCEL_HOVER, CANCEL_STYLE } from '../components/machines/AddMachinePanel'
import { Dot, ReasonLine } from '../components/machines/parts'
import type { DotTone } from '../components/machines/model'
import { INSTALL_ON, MACHINES_PAGE_WORDS as W } from '../components/machines/words'
import { resultOf } from '../components/machines/useRemoteMachines'
import { reasonDataText } from '../../shared/machine-reason-words'
import type { RemoteConsentAsk } from '../../shared/remote-machines'
import { MOVE_PAGE_WORDS } from '../../shared/upgrade-move-words'
import { useUpgradeMoveStore } from '../stores/upgradeMoveStore'
import { useDetachedRemotesStore } from '../stores/detachedRemotesStore'
import { persistSessionState } from '../session-persistence'
import {
  configsText, containerLines, initialLeft, initialRows, installAllTargets, leftWords, notReachedTargets, rowWords, withLeft, withRow,
  type MoveLeftView, type MoveRowView,
} from './machines-move'

const TONE: Record<MoveRowView['state'] | MoveLeftView['state'], DotTone> = {
  needsHelper: 'none', installing: 'amber', added: 'green', notReached: 'red', skipped: 'none', refused: 'none',
  underTmux: 'amber', ending: 'amber', ended: 'green', needsSudo: 'red', unavailable: 'none',
}

export function MachinesMoveStep({ onNext, isLast }: { onNext: () => void; isLast: boolean }) {
  const plan = useUpgradeMoveStore((s) => s.plan)
  const [rows, setRows] = useState<MoveRowView[]>(() => (plan ? initialRows(plan) : []))
  const [left, setLeft] = useState<MoveLeftView[]>(() => (plan ? initialLeft(plan) : []))
  const queue = useRef<string[]>([])
  const [queued, setQueued] = useState(0)
  const [details, setDetails] = useState<string | null>(null)
  const [passing, setPassing] = useState(false)
  const mounted = useRef(true)
  useEffect(() => () => { mounted.current = false }, [])
  const latest = useRef(rows)
  latest.current = rows

  /** Install's first half: the consent, from PREPARE (nothing reaches the machine). */
  const ask = async (target: string) => {
    const v = latest.current.find((r) => r.row.target === target)
    const configId = v?.row.installConfig
    if (!v || !configId) return false
    const q = await window.electronAPI.machines.remote.prepare(configId)
    if (!mounted.current) return false
    if (!q.ok) {
      setRows((rs) => withRow(rs, target, { state: 'notReached', reason: q.messageCode ? { code: q.messageCode, ...(q.messageData ? { data: q.messageData } : {}) } : { data: q.message } }))
      return false
    }
    setRows((rs) => withRow(rs, target, { ask: q }))
    return true
  }

  /** Install all: each consent in turn; a row whose question could not be asked is passed over. */
  const advance = async () => {
    while (queue.current.length > 0) {
      if (await ask(queue.current[0])) return
      queue.current.shift()
      setQueued(queue.current.length)
    }
  }
  const answered = (target: string) => {
    if (queue.current[0] !== target) return
    queue.current.shift()
    setQueued(queue.current.length)
    void advance()
  }

  /** Install's second half: the user's Install in the consent block runs ADD. */
  const install = async (target: string, q: RemoteConsentAsk) => {
    setRows((rs) => withRow(rs, target, { state: 'installing' }))
    const r = resultOf(await window.electronAPI.machines.remote.add(q.token))
    if (!mounted.current) return
    if (r.again) { setRows((rs) => withRow(rs, target, { state: 'needsHelper', ask: r.again })); return }
    if (r.ok) setRows((rs) => withRow(rs, target, { state: 'added' }))
    else setRows((rs) => withRow(rs, target, { state: 'notReached', reason: { ...(r.code ? { code: r.code } : {}), ...(r.data ? { data: r.data } : {}) } }))
    answered(target)
  }

  const cancel = (target: string) => {
    setRows((rs) => withRow(rs, target, {}))
    answered(target)
  }

  const installAll = () => {
    queue.current = installAllTargets(latest.current)
    setQueued(queue.current.length)
    void advance()
  }

  const end = async (sessionId: string) => {
    setLeft((ls) => withLeft(ls, sessionId, { state: 'ending' }))
    const r = await window.electronAPI.upgradeMove.answer({ kind: 'end', sessionId })
    if (!mounted.current) return
    if (r.kind === 'ended') {
      setLeft((ls) => withLeft(ls, sessionId, { state: 'ended' }))
      // As the Machines page's End: the entry leaves the registry and the saved set, so its
      // config moves to the helper (main reads the saved registry). Not read yet: nothing saved.
      const registry = useDetachedRemotesStore.getState()
      if (registry.entries.some((e) => e.sessionId === sessionId)) { registry.remove(sessionId); void persistSessionState() }
    }
    else if (r.kind === 'needsSudo') setLeft((ls) => withLeft(ls, sessionId, { state: 'needsSudo', command: r.command }))
    else if (r.kind === 'notReached') setLeft((ls) => withLeft(ls, sessionId, { state: 'notReached', why: r.why }))
    // Nothing ran on the machine (moved, refused): no reach was tried, so neither Not reachable nor End again.
    else setLeft((ls) => withLeft(ls, sessionId, { state: 'unavailable' }))
  }

  const pass = async () => {
    setPassing(true)
    await window.electronAPI.upgradeMove.answer({ kind: 'pass', notReached: notReachedTargets(latest.current) }).catch(() => null)
    useUpgradeMoveStore.getState().passed()
    if (mounted.current) setPassing(false)
    onNext()
  }

  const busy = passing || queued > 0 || rows.some((v) => v.state === 'installing' || v.ask !== undefined)
  return (
    <>
      <div className="p2">
        <div className="p2-inner">
          <h2 className="h2" data-ux-id="machines-move-heading">{MOVE_PAGE_WORDS.heading}</h2>
          <div className="flex flex-col gap-1.5 mt-4" data-testid="machines-move-rows">
            {rows.map((v) => {
              const words = rowWords(v)
              return (
                <div key={v.row.target} className="rounded-[9px] border px-3 py-2" style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-raised)' }} data-testid="machines-move-row" data-target={v.row.target} data-state={v.state}>
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2.5 items-center">
                    <Dot tone={TONE[v.state]} label={words.state} />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }} data-copy="data">{v.row.name}</div>
                      <div className="text-[11px] leading-4 truncate" style={{ color: 'var(--text-muted)' }} data-copy="data" data-testid="machines-move-configs">{configsText(v.row)}</div>
                      {containerLines(v.row).map((line) => (
                        <div key={line} className="text-[11px] leading-4 truncate" style={{ color: 'var(--text-muted)' }} data-copy="data" data-testid="machines-move-container">{line}</div>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }} data-testid="machines-move-state">{words.state}</span>
                      {!v.ask && words.actions.map(({ action, word }) => (
                        <DialogButton
                          key={action}
                          variant={action === 'skip' ? 'ghost' : 'primary'}
                          disabled={busy}
                          onClick={() => { if (action === 'skip') setRows((rs) => withRow(rs, v.row.target, { state: 'skipped' })); else void ask(v.row.target) }}
                          testId={`machines-move-${action}`}
                        >{word}</DialogButton>
                      ))}
                    </div>
                  </div>
                  {v.state === 'refused' && <ReasonLine code={v.row.code ?? null} data={v.row.data ?? null} testId="machines-move-reason" />}
                  {v.reason && !v.ask && <ReasonLine code={v.reason.code ?? null} data={v.reason.data ?? null} tone="danger" testId="machines-move-reason" />}
                  {v.ask && (
                    <div className="mt-2" data-testid="remote-consent">
                      {v.ask.againCode && <ReasonLine code={v.ask.againCode} tone="secondary" testId="remote-consent-again" />}
                      <p className="text-[12px] leading-5 truncate" style={{ color: 'var(--text-primary)' }} data-testid="remote-consent-text">
                        <span>{INSTALL_ON} </span><span data-copy="data">{v.row.name}</span><span>?</span>
                      </p>
                      <div className="flex items-center gap-2 mt-2" data-testid="remote-consent-buttons">
                        <DialogButton variant="primary" onClick={() => { void install(v.row.target, v.ask!) }} testId="remote-consent-install">{W.install}</DialogButton>
                        <DialogButton variant="ghost" onClick={() => cancel(v.row.target)} className={CANCEL_HOVER} style={CANCEL_STYLE} testId="remote-consent-cancel">{W.cancel}</DialogButton>
                        <button type="button" aria-expanded={details === v.row.target} onClick={() => setDetails((d) => (d === v.row.target ? null : v.row.target))} className="ml-auto text-[12px] focus-ring rounded px-1" style={{ color: 'var(--text-secondary)' }} data-testid="remote-consent-details-toggle">{W.details}</button>
                      </div>
                      {details === v.row.target && (
                        <ul className="mt-2 flex flex-col gap-0.5" data-testid="remote-consent-details">
                          {v.ask.details.map((d, i) => (
                            <li key={i} className="min-w-0 truncate font-mono text-[11px] leading-4" style={{ color: 'var(--text-muted)' }} title={d} data-reason="data">{reasonDataText(d)}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {left.length > 0 && (
            <>
              <h3 className="wn-sec-h mt-5" data-testid="machines-move-sessions-heading">{MOVE_PAGE_WORDS.sessions}</h3>
              <div className="flex flex-col gap-1.5" data-testid="machines-move-left">
                {left.map((v) => {
                  const words = leftWords(v)
                  return (
                    <div key={v.left.sessionId} className="rounded-[9px] border px-3 py-2" style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-raised)' }} data-testid="machines-move-left-row" data-session={v.left.sessionId} data-state={v.state}>
                      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2.5 items-center">
                        <Dot tone={TONE[v.state]} label={words.state} />
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }} data-copy="data">{v.left.label || v.left.name}</div>
                          <div className="text-[11px] leading-4 truncate" style={{ color: 'var(--text-muted)' }} data-copy="data">{v.left.name}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }} data-testid="machines-move-state">{words.state}</span>
                          {words.actions.map(({ action, word }) => (
                            <DialogButton key={action} variant="primary" disabled={passing} onClick={() => { void end(v.left.sessionId) }} testId={`machines-move-${action}`}>{word}</DialogButton>
                          ))}
                        </div>
                      </div>
                      {v.why && <ReasonLine data={v.why} tone="danger" testId="machines-move-reason" />}
                      {v.command && <div className="mt-1 min-w-0 truncate font-mono text-[11px] leading-4" style={{ color: 'var(--text-muted)' }} title={v.command} data-reason="data" data-testid="machines-move-sudo">{reasonDataText(v.command)}</div>}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="foot">
        <DialogButton variant="ghost" disabled={busy || installAllTargets(rows).length === 0} onClick={installAll} testId="machines-move-install-all">{MOVE_PAGE_WORDS.installAll}</DialogButton>
        <button className="cta" onClick={() => { void pass() }} disabled={busy} type="button" data-ux-id="machines-move-cta" data-testid="machines-move-continue" data-last={isLast ? 'true' : 'false'}>
          {MOVE_PAGE_WORDS.continue}
        </button>
      </div>
    </>
  )
}
