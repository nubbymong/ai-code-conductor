// One row of the setup's page of assistants, the same for each (2.1.3-beta.45, the approved drawing): the mark, the
// name and maker, two facts, one button or the tick, and under them what a press will run and what it printed.
import React, { type CSSProperties } from 'react'
import type { ProviderInstallationView, SignInMethod } from '../../shared/providers'
import { HarnessGlyph } from '../components/sidebar/Badges'
import { methodCopy } from '../components/settings/accounts/AddProviderAccountDialog'
import type { AssistantRowModel } from './useAssistants'

export interface AssistantRowProps {
  row: AssistantRowModel
  provider?: ProviderInstallationView
  onPress: () => void
  /** The quiet Sign in of a row whose check could not tell. */
  onSignIn: () => void
  onStop: () => void
  onWay: (method: SignInMethod) => void
}

export function AssistantRow({ row, provider, onPress, onSignIn, onStop, onWay }: AssistantRowProps) {
  const { id, name, publisher, view } = row
  const nameId = `setup-name-${id}`
  const under = view.note || view.extra || view.command || view.bar || view.lines.length > 0 || view.otherWays.length > 0 || view.signInLink
  return (
    <div className="setup-arow" data-testid={`assistant-row-${id}`} data-state={view.state}>
      <div className="setup-arow-main">
        <span className="setup-pmark" data-harness={id} aria-hidden="true"><HarnessGlyph harness={id} /></span>
        <div>
          <div className="setup-arow-name" id={nameId}>{name}</div>
          {publisher && <div className="setup-arow-kind">{publisher}&apos;s coding assistant</div>}
        </div>
        <div className="setup-facts">
          <span data-testid={`assistant-version-${id}`} className={/^\d/.test(view.f1) ? 'ver' : undefined}>{view.f1}</span>
          <span data-testid={`assistant-account-${id}`}>{view.f2}</span>
        </div>
        <div className="setup-arow-act">
          {view.action && (
            <button
              type="button" className="setup-act" aria-describedby={nameId} aria-disabled={view.action.busy ? true : undefined}
              data-testid={`assistant-action-${id}`} onClick={() => { if (!view.action?.busy) onPress() }}
            >{view.action.word}</button>
          )}
          {view.state === 'ready' && (
            <span className="setup-badge" role="img" aria-label="Ready" data-testid={`assistant-ready-${id}`}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.5l5 5 10-11" /></svg>
            </span>
          )}
        </div>
      </div>
      {under && (
        <div className="setup-arow-run" data-testid={`assistant-run-${id}`}>
          {view.note && <div className="setup-run-note" role="status" data-testid={`assistant-note-${id}`}>{view.note}</div>}
          {view.extra && <div className="setup-run-note">{view.extra}</div>}
          {(view.command || view.lines.length > 0) && (
            // A sign-in's address is one line, cut at its end: the text stays whole for selecting and copying.
            <pre className={view.state === 'signing-in' ? 'setup-tbox one' : 'setup-tbox'} tabIndex={-1} data-testid={`assistant-output-${id}`}>
              {view.command && <><span className="pr">&gt;</span> <b>{view.command}</b></>}
              {view.lines.map((l, i) => `${i === 0 && !view.command ? '' : '\n'}${l}`).join('')}
            </pre>
          )}
          {view.bar && (
            <div className="setup-run-bar">
              <span className="setup-pline" data-testid={`assistant-progress-${id}`}><i style={{ '--f': view.lines.length / (view.lines.length + 3) } as CSSProperties} /></span>
              {view.bar.stopWord && <button type="button" className="setup-stopb" data-testid={`assistant-stop-${id}`} onClick={onStop}>{view.bar.stopWord}</button>}
            </div>
          )}
          {view.signInLink && (
            <div className="setup-run-bar">
              <button type="button" className="setup-stopb" aria-describedby={nameId} data-testid={`assistant-signin-link-${id}`} onClick={onSignIn}>Sign in</button>
            </div>
          )}
          {view.otherWays.length > 0 && provider && (
            <div className="setup-run-bar">
              {view.otherWays.map((m) => (
                <button key={m} type="button" className="setup-stopb" data-testid={`assistant-way-${m}-${id}`} onClick={() => onWay(m)}>{methodCopy(provider, m).title}</button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
