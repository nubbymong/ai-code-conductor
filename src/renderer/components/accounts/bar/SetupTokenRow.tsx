// An account's Setup token row in the right bar's Sign-in section (2.1.3-beta.44; the approved "Setup token" mockup v1), and
// its two windows. Main makes and keeps the token: no answer to this window carries it. Copy asks main to put it on the
// clipboard while the window that shows a new one is open.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { SetupTokenHeld, SetupTokensState } from '../../../../shared/setup-token'
import { useFocusTrap } from '../../../hooks/useFocusTrap'
import { useOnChange } from '../../../stores/paneOcclusionStore'
import { LineButton } from '../../rows/RowParts'
import { DialogBody, DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel } from '../../ui/Dialog'
import { WaitEdge, WAIT_LATE_USER_MS } from '../../ui/Waiting'
import { setupTokenBridge } from '../accountsApi'
import { FormRow, MUTED } from '../usage-parts'
import {
  approveInBrowser, DELETE_TOKEN_ASK, noLongerSignsIn, SETUP_TOKEN, SETUP_TOKEN_KEPT, SETUP_TOKEN_KEPT_TITLE,
  SETUP_TOKEN_MAKE_TITLE, SETUP_TOKEN_NO_KEY_STORE, SETUP_TOKEN_REFUSALS, SETUP_TOKEN_UNCHECKED, SETUP_TOKEN_WHY, setupTokenFor,
  SHOWN_ONLY_NOW, tokenLapsed, validUntil,
} from '../words'

/** One account's setup token, as the row and the Machines ticks draw it. */
export interface SetupTokenView {
  entry: SetupTokenHeld | undefined
  keyStore: SetupTokensState['keyStore']
  /** Why this account cannot make one here; null where it may. */
  cannotMake: string | null
  waiting: boolean
  /** Why the last Make kept nothing. */
  refusal: string | null
  /** The start of a token just made, while the window that shows it is open. */
  fresh: string | null
  /** Counts the windows of new tokens closed: the Machines list opens at each. */
  opened: number
  make: () => void
  cancel: () => void
  remove: () => void
  tick: (machineId: string, on: boolean) => void
  copy: () => Promise<boolean>
  closeCopy: () => void
}

/** How often a wait begun by an earlier showing of the row is looked at. */
const LOOK_MS = 2000

/** The account `accountId`'s setup token, or null where its program makes none (or an older preload). */
export function useSetupToken(accountId: string | undefined): SetupTokenView | null {
  const [state, setState] = useState<SetupTokensState | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [fresh, setFresh] = useState<{ id: string; start: string } | null>(null)
  const [opened, setOpened] = useState(0)
  const shown = useRef<string | undefined>(accountId)
  const alive = useRef(true)
  shown.current = accountId
  const load = useCallback(() => {
    void setupTokenBridge()?.state().then((s) => { if (alive.current) setState(s) }, () => { if (alive.current) setState(null) })
  }, [])
  useEffect(() => { alive.current = true; load(); return () => { alive.current = false } }, [accountId, load])
  useOnChange(() => { setRefusal(null); setOpened(0); setFresh(null) }, [accountId])
  // The window's copy is dropped when its window closes, however it closes.
  useEffect(() => () => { if (fresh) void setupTokenBridge()?.copyClose(fresh.id) }, [fresh])
  const elsewhere = !!accountId && state?.making === accountId && pending !== accountId
  useEffect(() => {
    if (!elsewhere) return
    const t = setInterval(load, LOOK_MS)
    return () => clearInterval(t)
  }, [elsewhere, load])
  const bridge = setupTokenBridge()
  if (!bridge || !accountId || !state?.supported.includes(accountId)) return null
  const id = accountId
  const reload = (p: Promise<unknown>) => { void p.then(load, load) }
  return {
    entry: state.accounts[id],
    keyStore: state.keyStore,
    cannotMake: state.cannotMake?.[id] ?? null,
    waiting: pending === id || state.making === id,
    refusal,
    fresh: fresh?.id === id ? fresh.start : null,
    opened,
    make: () => {
      setRefusal(null)
      setPending(id)
      void bridge.make(id).then((made) => {
        // Nobody looking any more: nothing of it is shown, so main drops its copy.
        if (!alive.current || shown.current !== id) { if (made.ok) void bridge.copyClose(id); return }
        if (made.ok) setFresh({ id, start: made.start ?? '' })
        else setRefusal(SETUP_TOKEN_REFUSALS[made.reason] ? made.message ?? SETUP_TOKEN_REFUSALS[made.reason] : null)
      }, () => { if (alive.current) setRefusal(SETUP_TOKEN_REFUSALS.refused) })
        .finally(() => { if (alive.current) { setPending(null); load() } })
    },
    cancel: () => reload(bridge.cancel(id)),
    remove: () => reload(bridge.remove(id)),
    tick: (machineId, on) => reload(bridge.tick(id, machineId, on)),
    copy: () => bridge.copy(id),
    closeCopy: () => { setFresh(null); setOpened((n) => n + 1) },
  }
}

const dayOf = (at: number): string => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const LINE = 'text-[12px] leading-5'

/** The row, and whichever of its windows is open. `machines`: the names of the ticked machines. */
export function SetupTokenRow({ token, name, email, machines }: { token: SetupTokenView; name: string; email: string | null; machines: readonly string[] }) {
  const [asking, setAsking] = useState(false)
  const { entry, waiting, refusal } = token
  const none = !entry && !waiting
  return (
    <>
      <FormRow label={SETUP_TOKEN} testId="accounts-setup-token">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 flex-1">
          {waiting && (
            <>
              {/* Whole: it is where the account to approve as is read. */}
              <span className="relative min-w-0 flex-1 pb-1">
                <span role="status" className={`${LINE} block [overflow-wrap:anywhere]`} style={{ color: MUTED }} title={approveInBrowser(email)} data-testid="setup-token-waiting">{approveInBrowser(email)}</span>
                <WaitEdge word="Approve in your browser" lineOnly appearAfterMs={0} lateAfterMs={WAIT_LATE_USER_MS} testId="setup-token-wait" />
              </span>
              <span className="ml-auto shrink-0"><LineButton onClick={token.cancel} testId="setup-token-cancel">Cancel</LineButton></span>
            </>
          )}
          {none && token.cannotMake && <span className={LINE} style={{ color: MUTED }} data-testid="setup-token-what">{token.cannotMake}</span>}
          {none && !token.cannotMake && (token.keyStore === 'own'
            ? (
              <>
                <span className={`${LINE} basis-full truncate`} style={{ color: MUTED }} data-testid="setup-token-what">{SETUP_TOKEN_WHY}</span>
                <LineButton onClick={token.make} title={SETUP_TOKEN_MAKE_TITLE} testId="setup-token-make">Make</LineButton>
              </>
            )
            : <span className={LINE} style={{ color: MUTED }} data-testid="setup-token-what">{SETUP_TOKEN_NO_KEY_STORE}</span>)}
          {entry && !waiting && (
            <>
              <span className={`${LINE} basis-full truncate`} title={SETUP_TOKEN_KEPT_TITLE} data-testid="setup-token-valid">{entry.stands === 'ok' ? validUntil(dayOf(entry.until)) : tokenLapsed(entry.stands, dayOf(entry.until))}</span>
              <span className="basis-full text-[11px] leading-4" style={{ color: MUTED }} data-testid="setup-token-kept">{SETUP_TOKEN_KEPT}</span>
              {entry.stands === 'ok' && entry.check === 'unchecked' && <span className={`${LINE} basis-full`} style={{ color: MUTED }} data-testid="setup-token-unchecked">{SETUP_TOKEN_UNCHECKED}</span>}
              {!token.cannotMake && <LineButton onClick={token.make} testId="setup-token-replace">Replace</LineButton>}
              <LineButton onClick={() => setAsking(true)} testId="setup-token-delete">Delete</LineButton>
            </>
          )}
          {refusal && !waiting && <span role="alert" className={`${LINE} basis-full truncate`} style={{ color: 'var(--status-danger)' }} title={refusal} data-testid="setup-token-refused">{refusal}</span>}
        </div>
      </FormRow>
      {token.fresh !== null && <TokenWindow name={name} start={token.fresh} copy={token.copy} onClose={token.closeCopy} />}
      {asking && entry && (
        <DeleteWindow machines={machines} until={dayOf(entry.until)} onKeep={() => setAsking(false)} onDelete={() => { setAsking(false); token.remove() }} />
      )}
    </>
  )
}

/** The one time a new token is shown, by its start alone: Copy, or Done. */
function TokenWindow({ name, start, copy, onClose }: { name: string; start: string; copy: () => Promise<boolean>; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  useFocusTrap(panel, true, onClose)
  return (
    <DialogOverlay z="z-[70]">
      <DialogPanel labelledBy="setup-token-window-title" describedBy="setup-token-window-line" panelRef={panel} testId="token-window">
        <DialogHeader title={setupTokenFor(name)} titleId="setup-token-window-title" onClose={onClose} />
        <DialogBody>
          <div className="flex items-center gap-2 mb-2.5">
            <span className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border font-mono text-[12px] leading-[30px] whitespace-nowrap overflow-hidden" style={{ borderColor: 'var(--border-strong)', background: 'var(--surface-base)' }} aria-label="The setup token, partly covered" data-testid="token-window-token">{`${start}${'•'.repeat(10)}`}</span>
            <DialogButton testId="token-window-copy" onClick={() => { void copy().then(setCopied) }}>{copied ? 'Copied' : 'Copy'}</DialogButton>
          </div>
          <p id="setup-token-window-line" className="text-xs" style={{ color: 'var(--text-secondary)' }}>{SHOWN_ONLY_NOW}</p>
        </DialogBody>
        <DialogFooter><DialogButton variant="primary" testId="token-window-done" onClick={onClose}>Done</DialogButton></DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}

/** Delete asks first: what stops being signed in, and that the token itself stays valid. */
function DeleteWindow({ machines, until, onKeep, onDelete }: { machines: readonly string[]; until: string; onKeep: () => void; onDelete: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  useFocusTrap(panel, true, onKeep)
  return (
    <DialogOverlay z="z-[70]">
      <DialogPanel role="alertdialog" labelledBy="setup-token-delete-title" describedBy="setup-token-delete-line" panelRef={panel} testId="delete-window">
        <DialogHeader title={DELETE_TOKEN_ASK} titleId="setup-token-delete-title" onClose={onKeep} />
        <DialogBody>
          <div id="setup-token-delete-line" className="text-xs flex flex-col gap-1" style={{ color: 'var(--text-secondary)' }}>
            <p>{noLongerSignsIn(machines)}</p>
            <p>The token itself stays valid until <span className="whitespace-nowrap">{until}</span>.</p>
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogButton variant="ghost" testId="delete-window-cancel" onClick={onKeep}>Cancel</DialogButton>
          <DialogButton variant="danger" testId="delete-window-delete" onClick={onDelete}>Delete</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
