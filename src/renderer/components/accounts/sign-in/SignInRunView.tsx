// A sign-in from its start to its end, as the panel and the window show it
// (the approved "Codex sign-in" drawing). A dumb part: it gets the run and
// what to do on a press, and calls nothing itself.
import React, { useId, type ReactNode } from 'react'
import { DialogButton } from '../../ui/Dialog'
import { WaitColumn, WAIT_LATE_USER_MS } from '../../ui/Waiting'
import { notCarriedOverText, signInAgainFailureText, signInPhaseText } from '../../../stores/providerAccountsStore'
import { signInAddress, signInAddressOpens, signInCode, signInHost } from '../../../stores/signInOutput'
import type { SignInRun } from '../../../stores/signInRunStore'
import {
  ADDING_ACCOUNT, ANOTHER_ACCOUNT, CANCEL, CHECKING_KEY, CLOSE_WORD, CODE_LASTS, COPY_WORD, ENTER_IT_AT, FINISH_IN_BROWSER, GETTING_CODE, MOVING_CONVERSATIONS,
  OPENED_NORMAL, OPEN_PAGE_AGAIN, OPEN_PAGE_HERE, opensAt, opensPrivately, SIGNED_IN_WORD, SIGN_IN_ANOTHER_WAY, SIGN_IN_DID_NOT_FINISH,
  STILL_NOT_SIGNED_IN, STILL_WAITING, STOPPING_WORD, TRY_AGAIN, filesLeftBehind, startingProvider, staysAsItIs,
} from '../words'
import { DetailsBlock } from './DetailsBlock'
import { KeyStep } from './KeyStep'
import { AccountHead, ActionRow, ShowButton, useSignInLook } from './parts'

export interface SignInRunViewProps {
  run: SignInRun
  providerName: string
  /** The account's name, under the mark. */
  name: string
  /** When another person signed in: the name of the account asked for. */
  staysName?: string
  /** Why "Try again" cannot go now, and Show where another sign-in stands in the way. */
  retryOff: { line: string; onShow?: () => void } | null
  /** A sign in again taken up from the list is asked again, never retried. */
  canTryAgain: boolean
  /** Why the address opened in a normal window, after a press; null otherwise. */
  note: string | null
  onCancel: () => void
  onRetry: () => void
  onOtherWay: () => void
  onKey: (field: HTMLInputElement | null) => void
  onField: (field: HTMLInputElement) => void
  onOpen: (url: string) => void
  /** "Close", after files were left behind. */
  onClose: () => void
  /** The step that names a signed-in account, under "Signed in". */
  named: ReactNode
}

/** A failed sign-in as it is said: a sign in again in its own words. */
function failureSentence(run: SignInRun): string {
  if (run.why) return run.kind === 'again' ? signInAgainFailureText(run.why) : run.why.message
  return run.kind === 'again' ? STILL_NOT_SIGNED_IN : SIGN_IN_DID_NOT_FINISH
}

/** What the output says beside the code and the address shown above it (a
 *  device code's): those two are taken out of its lines, a line left empty by it
 *  goes, and so do the two numbered lines that introduce them and the gaps this
 *  leaves at an end or one after another. A browser sign-in's output is shown
 *  whole: its address is nowhere else on the screen. */
function detailLines(lines: readonly string[], device: boolean, url?: string, code?: string): readonly string[] {
  if (!device) return lines
  const rest = lines.flatMap((line) => {
    if (/^\s*\d\.\s/.test(line)) return []
    const left = [url, code].reduce<string>((text, shown) => (shown ? text.split(shown).join('') : text), line)
    return left !== line && !left.trim() ? [] : [left]
  })
  const kept = rest.filter((line, i) => line.trim() !== '' || (i > 0 && rest[i - 1].trim() !== ''))
  return kept.length > 0 && !kept[kept.length - 1].trim() ? kept.slice(0, -1) : kept
}

// The three waits of a sign-in, one mount of the waiting part each (the places
// of tests/unit/renderer/waiting-places.test.tsx).

// Each is the part's centred form, so line and word stand in the same place in
// every state.

/** Running. `onUser`: the user's own step is what is waited for, so the late word comes later. `steady`: the word begins a
 *  sentence that goes on under it, so it stays on screen, and a reader alone is told that the wait goes on. */
function Line({ word, late, onUser, steady }: { word: string; late?: string; onUser?: boolean; steady?: boolean }) {
  return <WaitColumn word={word} late={steady ? `${STILL_WAITING}: ${word}` : onUser ? STILL_WAITING : late} lateAfterMs={onUser ? WAIT_LATE_USER_MS : undefined} lateOn={steady ? 'reader' : 'word'} appearAfterMs={0} testId="sign-in-wait" centred />
}
function Stopping() {
  return <WaitColumn word={STOPPING_WORD} appearAfterMs={0} testId="sign-in-stopping" centred />
}
function SignedIn() {
  return <WaitColumn word={SIGNED_IN_WORD} state="done" appearAfterMs={0} testId="sign-in-done" centred />
}

function QuietButton({ label, onClick, testId, autoFocus }: { label: string; onClick: () => void; testId: string; autoFocus?: boolean }) {
  const look = useSignInLook()
  return <DialogButton {...look('ghost')} onClick={onClick} testId={testId} data-autofocus={autoFocus ? '' : undefined}>{label}</DialogButton>
}

export function SignInRunView({ run, providerName, name, staysName, retryOff, canTryAgain, note, onCancel, onRetry, onOtherWay, onKey, onField, onOpen, onClose, named }: SignInRunViewProps) {
  const head = <AccountHead providerId={run.providerId} name={name} />
  const cancel = <QuietButton label={CANCEL} onClick={onCancel} testId="sign-in-cancel" autoFocus />
  const device = run.method === 'device'
  const url = signInAddress(run.lines, run.method)
  const code = signInCode(run.lines, run.method)
  const opens = signInAddressOpens(url)
  const shownId = useId()
  const look = useSignInLook()
  const details = (address: string | undefined, openFor?: boolean) => (run.lines.length > 0 ? (
    <DetailsBlock runId={run.id} lines={detailLines(run.lines, device, url, code)} address={address} openFor={openFor} />
  ) : null)

  const body = (): ReactNode => {
    switch (run.state) {
      case 'key':
        return (
          <>
            {head}
            <KeyStep key={run.id} providerName={providerName} sentence={run.why ? (run.kind === 'again' ? signInAgainFailureText(run.why) : run.why.message) : null} keyGone={run.keyGone} onKey={onKey} onField={onField} onCancel={onCancel} />
          </>
        )
      case 'starting':
        return (
          <>
            {head}
            <Line word={startingProvider(providerName)} />
            <ActionRow>{cancel}</ActionRow>
          </>
        )
      case 'waiting': {
        // Nothing printed yet: the program is starting (a run taken up from the list has no output to wait for).
        if (!run.lines.length && !run.takenUp && !device) {
          return (
            <>
              {head}
              <Line word={startingProvider(providerName)} />
              <ActionRow>{cancel}</ActionRow>
            </>
          )
        }
        const early = device && !code && !run.takenUp
        return (
          <>
            {head}
            {device && !run.takenUp && (
              <div className="w-[230px] mx-auto rounded-[9px] border pl-[13px] pr-2 py-3 flex items-center justify-between gap-3 h-[58px]" style={{ borderColor: 'var(--border-strong)', background: 'var(--surface-base)' }} data-testid="sign-in-code-box">
                {code && (
                  <>
                    <span className="font-mono text-[22px] font-semibold tracking-wider select-all truncate min-w-0" style={{ color: 'var(--text-primary)' }} title={CODE_LASTS} data-testid="sign-in-code">{code}</span>
                    <button type="button" onClick={() => { void navigator.clipboard?.writeText(code).catch(() => {}) }} className="h-6 px-2 rounded-[6px] border text-[12px] font-medium whitespace-nowrap transition-colors focus-ring hover:bg-[var(--surface-overlay)]" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }} data-testid="sign-in-copy">{COPY_WORD}</button>
                  </>
                )}
              </div>
            )}
            <Line word={early ? GETTING_CODE : device && !run.takenUp ? ENTER_IT_AT : run.method === 'apiKey' ? CHECKING_KEY : FINISH_IN_BROWSER} onUser={run.method !== 'apiKey'} steady={device && !run.takenUp && !early} />
            {/* The address keeps its place before the code has come, so the buttons stay put. */}
            {device && !run.takenUp && (
              <p className="min-h-5 text-center text-[13px] font-semibold break-all -mt-3" style={{ color: 'var(--text-primary)' }} data-testid="sign-in-address">{code && url ? url.replace(/^https:\/\//, '') : ''}</p>
            )}
            <ActionRow>
              {cancel}
              {early ? (
                <DialogButton {...look('secondary', { style: { opacity: 0.4 } })} aria-disabled testId="sign-in-open">{OPEN_PAGE_HERE}</DialogButton>
              ) : opens && url ? (
                <DialogButton {...look('secondary')} title={(note === null ? opensPrivately : opensAt)(signInHost(url))} onClick={() => onOpen(url)} testId="sign-in-open">{device ? OPEN_PAGE_HERE : OPEN_PAGE_AGAIN}</DialogButton>
              ) : null}
            </ActionRow>
            {note !== null && (
              <p className="text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }} title={note} data-testid="sign-in-window-note">{OPENED_NORMAL}</p>
            )}
            {details(opens ? url : undefined)}
          </>
        )
      }
      case 'checking':
        return (
          <>
            {head}
            <Line word={run.method === 'apiKey' && !run.adding ? CHECKING_KEY : ADDING_ACCOUNT} />
          </>
        )
      case 'stopping':
        return (
          <>
            {head}
            <Stopping />
          </>
        )
      case 'moving':
        return (
          <>
            {head}
            <div title={signInPhaseText(run.phase ?? 'carrying-history')} data-testid="sign-in-moving">
              <Line word={MOVING_CONVERSATIONS} late={MOVING_CONVERSATIONS} />
            </div>
          </>
        )
      case 'done':
        return (
          <>
            {head}
            <SignedIn />
          </>
        )
      case 'left':
        return (
          <>
            {head}
            <SignedIn />
            <p tabIndex={0} aria-describedby={shownId} title={notCarriedOverText(run.notCarriedOver)} className="text-center text-[12.5px] rounded focus-ring" style={{ color: 'var(--text-secondary)' }} data-testid="sign-in-left">
              {filesLeftBehind(run.notCarriedOver)}
            </p>
            <span id={shownId} className="sr-only" data-testid="sign-in-left-full">{notCarriedOverText(run.notCarriedOver)}</span>
            <ActionRow>
              <DialogButton {...look('secondary')} onClick={onClose} testId="sign-in-close" data-autofocus="">{CLOSE_WORD}</DialogButton>
            </ActionRow>
          </>
        )
      case 'failed': {
        const sentence = failureSentence(run)
        // A setup main would not remove takes no other sign-in: it stays listed.
        const again = canTryAgain && !run.removeRefused
        return (
          <>
            {head}
            <div className="flex flex-col gap-3" data-testid="sign-in-failed">
              <span className="block h-0.5 w-[230px] mx-auto rounded-full" style={{ background: 'var(--status-danger)' }} aria-hidden="true" />
              <p className="text-center text-balance text-[12.5px] font-medium leading-5" style={{ color: 'var(--status-danger)' }} role="alert" title={sentence} data-reason="" data-testid="sign-in-failed-why">{sentence}</p>
            </div>
            {retryOff && !run.removeRefused && (
              <div className="flex items-center justify-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                <span id={shownId} data-testid="sign-in-why">{retryOff.line}</span>
                {retryOff.onShow && <ShowButton onClick={retryOff.onShow} />}
              </div>
            )}
            <ActionRow>
              <QuietButton label={SIGN_IN_ANOTHER_WAY} onClick={onOtherWay} testId="sign-in-other-way" autoFocus={!again && !run.removeRefused} />
              {run.removeRefused && <DialogButton {...look('secondary')} onClick={onClose} testId="sign-in-close" data-autofocus="">{CLOSE_WORD}</DialogButton>}
              {again && (
                <DialogButton
                  {...look('primary', { style: retryOff ? { opacity: 0.4 } : undefined })}
                  aria-disabled={retryOff ? true : undefined}
                  aria-describedby={retryOff ? shownId : undefined}
                  onClick={() => { if (!retryOff) onRetry() }}
                  testId="sign-in-retry"
                  data-autofocus=""
                >
                  {TRY_AGAIN}
                </DialogButton>
              )}
            </ActionRow>
            {details(undefined, sentence.includes('Its output says why'))}
          </>
        )
      }
      case 'named':
        return (
          <>
            <AccountHead providerId={run.providerId} name={name}>
              {run.separate && (
                <p className="text-center text-[13px] font-medium" style={{ color: 'var(--text-primary)' }} title={staysName ? staysAsItIs(staysName) : undefined} data-testid="sign-in-another">{ANOTHER_ACCOUNT}</p>
              )}
            </AccountHead>
            <SignedIn />
            {named}
          </>
        )
    }
  }

  return <div className="flex flex-col gap-3" data-testid="sign-in-run" data-state={run.state}>{body()}</div>
}
