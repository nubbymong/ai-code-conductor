import { useMemo } from 'react'
import TerminalView from './TerminalView'
import type { Session } from '../stores/sessionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { partnerShellOf, partnerIsFar } from '../utils/partnerShell'
import { tabMachine, type WhereTab } from '../utils/tabWhere'
import type { HostMachineRef } from '../utils/hostAccounts'
import { useHomeFolder } from '../utils/homeFolder'
import { partnerPtyIdOf, type PartnerPlace } from '../../shared/multi-spawn-rule'
import { stripSpoofableText } from '../../shared/safe-text'
import { Cap, CapLogo, CapPart } from './ui/Cap'
import { CardGlyph } from './sidebar/Badges'

/** The words the header says, all of them (Command buttons v1). */
export const PARTNER_WORDS = Object.freeze({ partner: 'Partner', thisComputer: 'This computer', group: 'Partner terminal' })

type PaneSession = Pick<Session, 'id' | 'configId' | 'createdAt' | 'sessionType' | 'workingDirectory' | 'sshConfig' | 'partnerGeneration' | 'herePartnerGeneration' | 'remoteDid'>

interface Props {
  session: PaneSession
  /** The partner in view, or null while the agent is (the pane is hidden). */
  inView: PartnerPlace | null
  /** The partners opened in this run (usePartnerView): each stays mounted. */
  open: readonly PartnerPlace[]
  /** The assistant of the session the partners sit beside ("Claude"). */
  agentName: string
  /** The pane is on screen (its tab shown, the sessions view, nothing in front). */
  isActive: boolean
  /** Open a partner (once) and bring it into view. */
  onShow: (place: PartnerPlace) => void
  onBack: () => void
}

/** How each partner's terminal is mounted again: with the tab (createdAt: a
 *  Restart of the session, a Recover), or on its own, by its place's
 *  generation, when it is restarted or starts again by itself (ADR-040), so
 *  the session's view and the other partner stay. */
function generationOf(session: PaneSession, place: PartnerPlace): number {
  return (place === 'here' ? session.herePartnerGeneration : session.partnerGeneration) ?? 0
}

/**
 * The partner terminals of a session: the header and each partner's shell.
 *
 * Which terminal am I in? The header answers it (Command buttons v1, approved
 * 2026-12-11; ADR-040): one joined group, the PARTNER logo, then where the
 * terminal runs, then its folder and the way back. A session on another
 * machine has two partners, its machine's (named by the machine's own name)
 * and This computer's, and the group is the switch between them: a dot for
 * one that is open, a ring for one that is not, the one in view pressed;
 * pressing one that is not open opens it. A session on this computer has its
 * one partner, named This computer, which is no button.
 *
 * #86: the session's machine's partner is a plain shell on the session's host,
 * its own plain connection (utils/partnerShell.ts); a local session's is a
 * shell here in the session's folder. This computer's partner of a far session
 * is a shell here, at home (no ssh block, no folder: main starts it there).
 * Each partner is mounted once it is first opened and stays mounted.
 */
export default function PartnerTerminalPane({ session, inView, open, agentName, isActive, onShow, onBack }: Props) {
  // Kept while the session's type, folder and ssh block are the same objects:
  // the session record is replaced on every statusline tick, and a new ssh
  // block each render would make TerminalView drop and take again its
  // subscriptions keyed on it.
  const { id, sessionType, workingDirectory, sshConfig, remoteDid } = session
  const far = partnerIsFar({ sessionType, sshConfig })
  const shells = useMemo(() => ({
    session: partnerShellOf({ sessionType, workingDirectory, sshConfig }, 'session'),
    here: partnerShellOf({ sessionType, workingDirectory, sshConfig }, 'here'),
  }), [sessionType, workingDirectory, sshConfig])
  const machines = useHostAccountsStore((s) => s.machines)
  // The machine by its own name, as every surface names it (tabWhere.ts).
  const machine = far ? stripSpoofableText(tabMachine({ id, sessionType, sshConfig, remoteDid } as WhereTab, machines as readonly HostMachineRef[]), 120) : ''
  // A place only a far session has is never mounted on any other.
  const places = open.filter((p) => p === 'session' || far)
  const shown: PartnerPlace = inView ?? places[0] ?? 'session'
  // The folder each starts in: the session's machine's partner, the config's
  // remote folder (main takes it there); a local tab's, the session's folder;
  // a partner on this computer with none (this computer's of a far session,
  // an SSH tab with no ssh block), the home folder. That is asked of main
  // once, the first time such a partner is in view (utils/homeFolder.ts).
  const atHome = far ? shown === 'here' : sessionType !== 'local'
  const home = useHomeFolder(atHome && inView !== null)
  const folder = stripSpoofableText(
    atHome ? (home ?? '') : far ? (sshConfig?.remotePath ?? '') : (workingDirectory ?? ''),
    400,
  )
  const dot = (place: PartnerPlace) => (places.includes(place) ? 'ok' : 'off') as 'ok' | 'off'
  return (
    <>
      <div className="cb-phead" data-ux-id="cb-partner-header" data-testid="partner-header">
        <Cap label={PARTNER_WORDS.group} testId="partner-switch" uxId="cb-partner-switch">
          <CapLogo partner testId="partner-switch-logo">
            <CardGlyph name="h-shell" />
            <span>{PARTNER_WORDS.partner}</span>
          </CapLogo>
          {far ? (
            <>
              <CapPart name={machine} title={machine} s={dot('session')} pressed={inView === 'session'} onPress={() => onShow('session')} testId="partner-switch-machine" uxId="cb-partner-switch-remote" />
              <CapPart name={PARTNER_WORDS.thisComputer} title={PARTNER_WORDS.thisComputer} s={dot('here')} pressed={inView === 'here'} onPress={() => onShow('here')} testId="partner-switch-this-computer" uxId="cb-partner-switch-local" />
            </>
          ) : (
            <CapPart name={PARTNER_WORDS.thisComputer} title={PARTNER_WORDS.thisComputer} s="ok" testId="partner-switch-this-computer" uxId="cb-partner-switch-local" />
          )}
        </Cap>
        {/* A new folder fades in (keyed on its text). */}
        <span key={folder} className="cb-pcwd" title={folder || undefined} data-ux-id="cb-partner-folder" data-testid="partner-folder">{folder}</span>
        <button type="button" className="cb-back" onClick={onBack} title={`Back to ${agentName}`} data-ux-id="cb-partner-back" data-testid="partner-back">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M19 12H5M11 18l-6-6 6-6" />
          </svg>
          <span>{agentName}</span>
        </button>
      </div>
      {places.map((place) => {
        const ptyId = partnerPtyIdOf(id, place)
        const on = inView === place
        const shell = shells[place]
        return (
          <div
            key={place}
            className="cb-pterm flex-1 flex flex-col"
            style={{ display: on ? 'flex' : 'none', minHeight: 0 }}
            data-on={on ? '' : undefined}
            data-place={place}
            data-ux-id={far && place === 'session' ? 'cb-partner-terminal-remote' : 'cb-partner-terminal-local'}
          >
            <TerminalView
              key={ptyId + '-' + session.createdAt + '-' + generationOf(session, place)}
              sessionId={ptyId}
              configId={session.configId}
              cwd={shell.cwd}
              ssh={shell.ssh}
              shellOnly={true}
              isActive={isActive && on}
            />
          </div>
        )
      })}
    </>
  )
}
