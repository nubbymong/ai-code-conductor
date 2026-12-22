import React from 'react'
import { goToSession } from '../lib/goToSession'
import { partSessionText, partSessionTitle, reconnectPart, type MachinePart } from '../lib/linkRetry'
import { useMachineParts } from './statuses/useMachineParts'
import { MachineGlyph } from './MachineMark'

/** A machine's state, by its dot and tint: Unreachable is down (red), every other word amber (Needs Check too, as the fold, the toast and the header draw it). */
const TONE: Record<MachinePart['state'], 'down' | 'warn'> = { 'needs-check': 'warn', unreachable: 'down', checking: 'warn', reconnecting: 'warn', 'not-reporting': 'warn' }

/** The session beside the machine: one button. It opens its tab; when only cards wait on the machine there is no tab to go to, so it is switched off
 *  (aria-disabled, out of the tab order, no action) and reads as a label. One intrinsic element in both cases, which is what the feature map counts. */
function SessionName({ title, onClick, text }: { title: string; onClick?: () => void; text: string }) {
  const off = onClick === undefined
  return (
    <button
      type="button"
      className={off ? 'cap-go' : 'cap-go titlebar-no-drag'}
      title={title}
      aria-disabled={off ? true : undefined}
      tabIndex={off ? -1 : undefined}
      onClick={onClick}
      data-testid="status-out-session-name"
    >
      {text}
    </button>
  )
}

interface Props {
  /** Opens (or closes) Services; `from` is the button that asked, which Escape gives focus back to. */
  onOpenServices: (from?: HTMLElement | null) => void
  /** Services is open (the machine part is one of the buttons that opens it). */
  servicesOpen?: boolean
}

/**
 * 2.1.3-beta.40 (lane STAT40; the approved "Title bar statuses" v1): a machine
 * whose link is news, in front of Services and Sentinel in the title bar's AI
 * Code Conductor group, while a session of the user's is open on it. The machine
 * (its dot, its mark, its name, one word: Reconnecting, Checking, Unreachable,
 * Needs Check or Not reporting) opens Services; beside it the session (its name,
 * or "2 sessions") opens that tab, and Reconnect, only while the machine is
 * Unreachable or needs a Check, asks for it again. No sentence: a reason is the hover. What is news, and for which
 * machines, is lib/linkRetry.ts machinePartsOf; this draws it. Two machines or
 * more are one part ("2 machines"), and the part gives way to Services and
 * Sentinel when the group is full (styles.css .cap-lost), its names ending in an
 * ellipsis, so those two are never pushed out of the capsule.
 */
export default function MachineOutPart({ onOpenServices, servicesOpen = false }: Props) {
  const parts = useMachineParts()
  if (parts.length === 0) return null
  return (
    <>
      {parts.map((part) => {
        const tone = TONE[part.state]
        const sessionText = partSessionText(part)
        return (
          <React.Fragment key={part.key}>
            <button
              type="button"
              className="cap-part cap-lost titlebar-no-drag"
              data-s={tone}
              data-tone={tone}
              title={part.title}
              aria-label={part.title}
              aria-haspopup="dialog"
              aria-expanded={servicesOpen}
              onClick={(e) => onOpenServices(e.currentTarget)}
              data-testid="status-out-machine"
              data-ux-id="status-out-machine"
              data-services-opener=""
            >
              <span className="cap-dot" aria-hidden data-testid="status-out-machine-dot" />
              {part.kind !== null && (
                <span className="cap-machine-mark" aria-hidden data-testid="status-out-machine-mark"><MachineGlyph kind={part.kind} size={10} /></span>
              )}
              <span className="cap-name" data-testid="status-out-machine-name">{part.name}</span>
              <span className="cap-word" data-on="" data-testid="status-out-machine-state">{part.word}</span>
            </button>
            <span className="cap-part cap-sess cap-lost" data-testid="status-out-session" data-ux-id="status-out-session">
              {/* Cards alone (REACH41 PR 7): no tab to go to, so the button is switched off and reads as a label. */}
              <SessionName
                title={partSessionTitle(part)}
                onClick={part.tabs.length > 0 ? () => goToSession(part.tabs[0].id) : undefined}
                text={sessionText}
              />

              {(part.state === 'unreachable' || part.state === 'needs-check') && (
                <button
                  type="button"
                  className="cap-act titlebar-no-drag"
                  aria-label={`Reconnect ${part.name}`}
                  onClick={() => reconnectPart(part)}
                  data-testid="status-out-reconnect"
                >
                  Reconnect
                </button>
              )}
            </span>
          </React.Fragment>
        )
      })}
    </>
  )
}
