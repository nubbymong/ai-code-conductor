import React, { useEffect, useState } from 'react'
import type { Session } from '../stores/sessionStore'
import { useRestartSession } from '../hooks/useRestartSession'
import { RowMenu } from './ui/RowMenu'
import { readSessionScreen } from './terminal/screenRegistry'
import { RestartWord, isRestarting, useIsRestarting } from './RestartWord'
import { markRestarting, useTabLinkStore } from '../stores/tabLinkStore'
import {
  REMOTE_RESTART_TITLE,
  restartProgramLabel,
  restartProgramOnMachine,
  restartProgramTitle,
  updateInstalledOnScreen,
  updateOfferLabel,
} from '../lib/remoteProgramRestart'

/** How often the shown tab's screen is read for its CLI's update notice. */
export const UPDATE_NOTICE_POLL_MS = 3000

/**
 * planning #498: the status strip's Restart for a tab that runs Claude Code
 * (or Codex) on another machine through the session helper: a menu of
 * "Restart" (the tab's Restart, as before: a session its machine keeps is
 * attached again) and "Restart Claude Code on <machine>" (lib/remoteProgramRestart.ts:
 * the CLI there is ended and started again on this conversation). While the
 * tab's screen shows its CLI's "Update installed ... restart to apply"
 * notice, that action is offered in one click beside it. A refusal is said
 * through `onNote` (the strip's note), and nothing is restarted.
 */
export function RemoteRestartControl({ session, machine, onNote, pillClass }: {
  session: Session
  /** The machine's name for the label; absent until its record is read. */
  machine: string | undefined
  onNote: (text: string | null) => void
  /** The strip's control pill class, so this sits with Compact. */
  pillClass: string
}) {
  const { restart } = useRestartSession(session, false)
  const restarting = useIsRestarting(session.id)
  // While the tab is not live (re-attaching, or its link off) the strip holds
  // its controls back and takes no press (SessionStatusStrip.tsx); the menu
  // says so to assistive technology too, as the plain Restart does.
  const linked = !!useTabLinkStore((s) => s.links[session.id])
  const [updateShown, setUpdateShown] = useState(false)
  const provider = session.provider
  useEffect(() => {
    const read = () => setUpdateShown(updateInstalledOnScreen(provider, readSessionScreen(session.id)))
    read()
    const t = setInterval(read, UPDATE_NOTICE_POLL_MS)
    return () => { clearInterval(t); setUpdateShown(false) }
  }, [session.id, provider])
  const run = () => {
    // The CLI is starting again already (lane V1 review, MINOR 2): a second
    // restart would end it.
    if (isRestarting(session.id)) return
    onNote(null)
    void restartProgramOnMachine(session).then((r) => { if (!r.ok) onNote(r.message) })
  }
  return (
    <>
      {/* Not drawn while the tab restarts (lane V1 recheck, NIT): the press
          would be refused, and a live-looking button that does nothing is
          worse than none. It is back, with the notice still on screen, once
          the tab is. */}
      {updateShown && !restarting && (
        <button
          onClick={run}
          className={pillClass}
          style={{ background: 'color-mix(in srgb, var(--brand) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 42%, transparent)', color: 'var(--brand)' }}
          title={restartProgramTitle(provider)}
          data-testid="remote-update-offer"
        >
          {updateOfferLabel(provider)}
        </button>
      )}
      <RowMenu
        label="Restart this session"
        testId="remote-restart"
        itemTestId={(key) => `remote-restart-${key}`}
        width={280}
        held={restarting}
        inert={linked && !restarting}
        trigger={<><RestartWord key={session.id} sessionId={session.id} /><span aria-hidden className="inline-block w-0 h-0 ml-1" style={{ borderLeft: '4px solid transparent', borderRight: '4px solid transparent', borderTop: '5px solid var(--text-muted)' }} /></>}
        items={[
          // 2.1.3-beta.33 (lane V1): the tab's Restart reads Restarting on
          // the trigger until the new start's first output (RestartWord).
          { key: 'tab', label: 'Restart', detail: REMOTE_RESTART_TITLE, onSelect: () => { if (isRestarting(session.id)) return; if (restart()) markRestarting(session.id) } },
          { key: 'program', label: restartProgramLabel(provider, machine), detail: restartProgramTitle(provider), onSelect: run },
        ]}
      />
    </>
  )
}
