import React, { useMemo } from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { useConfigStore } from '../stores/configStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useHeldLinkStore } from '../utils/heldLink'
import { goToSession } from '../lib/goToSession'
import { sidebarSessionOrder } from '../lib/sessionOrder'
import { machinePartsOf, partSessionText, reconnectPart, useLinkRetryStore, type MachinePart } from '../lib/linkRetry'
import { useLatestHelperCards } from './services/latestHelperCards'
import { MachineGlyph } from './MachineMark'

/** A machine's state, by its dot and tint: Unreachable is down (red), the other two amber. */
const TONE: Record<MachinePart['state'], 'down' | 'warn'> = { unreachable: 'down', reconnecting: 'warn', 'not-reporting': 'warn' }

/**
 * 2.1.3-beta.40 (lane STAT40; the approved "Title bar statuses" v1): a machine
 * whose link is news, in front of Services and Sentinel in the title bar's AI
 * Code Conductor group, while a session of the user's is open on it. The machine
 * (its dot, its mark, its name, one word: Reconnecting, Unreachable or Not
 * reporting) opens Services; beside it the session (its name, or "2 sessions")
 * opens that tab, and Reconnect, only while the machine is Unreachable, asks
 * for it again. No sentence: a reason is the hover. What is news, and for which
 * machines, is lib/linkRetry.ts machinePartsOf; this draws it.
 */
export default function MachineOutPart({ onOpenServices }: { onOpenServices: () => void }) {
  const incidents = useLinkRetryStore((s) => s.incidents)
  const sessions = useSessionStore((s) => s.sessions)
  const configs = useConfigStore((s) => s.configs)
  const groups = useConfigStore((s) => s.groups)
  const sections = useConfigStore((s) => s.sections)
  const machines = useHostAccountsStore((s) => s.machines)
  const heldLinks = useHeldLinkStore((s) => s.tabs)
  const cards = useLatestHelperCards((s) => s.cards)
  const parts = useMemo(
    () => machinePartsOf({
      incidents,
      // The tabs in the order of the tab bar, so the first of a machine's is the first on the bar.
      sessions: sidebarSessionOrder(sessions, { configs, groups, sections }),
      machines,
      heldLinks,
      cards,
      platform: window.electronPlatform,
    }),
    [incidents, sessions, configs, groups, sections, machines, heldLinks, cards],
  )
  if (parts.length === 0) return null
  return (
    <>
      {parts.map((part) => {
        const tone = TONE[part.state]
        const title = `${part.name}: ${part.word.toLowerCase()}`
        const sessionText = partSessionText(part)
        return (
          <React.Fragment key={part.key}>
            <button
              type="button"
              className="cap-part titlebar-no-drag"
              data-s={tone}
              data-tone={tone}
              title={title}
              aria-label={title}
              aria-haspopup="dialog"
              onClick={onOpenServices}
              data-testid="status-out-machine"
              data-ux-id="status-out-machine"
            >
              <span className="cap-dot" aria-hidden data-testid="status-out-machine-dot" />
              <span className="cap-machine-mark" aria-hidden data-testid="status-out-machine-mark"><MachineGlyph kind={part.kind} size={10} /></span>
              <span className="cap-name" data-testid="status-out-machine-name">{part.name}</span>
              <span className="cap-word" data-on="" data-testid="status-out-machine-state">{part.word}</span>
            </button>
            <span className="cap-part cap-sess" data-testid="status-out-session" data-ux-id="status-out-session">
              <button
                type="button"
                className="cap-go titlebar-no-drag"
                title={`Open ${sessionText}`}
                onClick={() => goToSession(part.tabs[0].id)}
                data-testid="status-out-session-name"
              >
                {sessionText}
              </button>
              {part.state === 'unreachable' && (
                <button type="button" className="cap-act titlebar-no-drag" onClick={() => reconnectPart(part)} data-testid="status-out-reconnect">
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
