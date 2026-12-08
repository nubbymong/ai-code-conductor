import React, { useCallback, useState } from 'react'
import { useCanvasDecisionNotices, useClosedTabDecisionNotices } from '../stores/canvasDecisionNoticeStore'
import {
  closedTabNoticeText,
  decisionNoticeFailed,
  decisionNoticeSendable,
  decisionNoticeText,
  decisionTabMarkText,
  type CanvasDecisionNotice,
  type ClosedTabDecisionNotice,
} from '../../shared/canvas-decision-notice'

/**
 * 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): the visible
 * failure. A canvas decision (a submitted review, an approval) that has not
 * reached the session's agent is said on the session's tab (the mark) and on
 * the Agent Canvas, its front page and an open canvas alike, with the line,
 * why in plain words, and what the user can do. Every one the app's record
 * has not delivered is shown (fix round 1, review MAJOR 1): one on its way
 * says why it waits (the route's reason, S21 and S25), one that did not get
 * through says what went wrong, and the tab's mark is in the danger colour
 * only for those.
 *
 *  - Send again: main hands the record's own line to the typing, after a
 *    claim, typed as soon as the prompt reads ready. Offered for an ENDED one
 *    too (its session, or the app's last run, ended first): only the user's
 *    word brings one of those back. Not offered while a reply that carries
 *    it is open (offered): it is on its way.
 *  - Copy: the line to the clipboard, to paste anywhere.
 *  - Dismiss, offered only once the line is copied: the decision leaves the
 *    app's record (decision-inbox.ts remove), so it is never typed later.
 *    Main claims one on its way first; one it cannot claim now stays, and
 *    the row says so.
 *
 * Everything shown is the app's own words and the marker line the app built.
 */

type SendState = 'sending' | 'sent' | 'not-sent'

const strip: React.CSSProperties = {
  background: 'color-mix(in srgb, var(--status-warning) 8%, var(--surface-stage))',
  borderBottom: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
}

const action = 'shrink-0 underline underline-offset-2 focus-ring rounded disabled:opacity-50'

function NoticeRow({ sessionId, notice }: { sessionId: string; notice: CanvasDecisionNotice }) {
  const [copied, setCopied] = useState(false)
  const [sending, setSending] = useState<SendState | null>(null)
  const [kept, setKept] = useState(false)

  const sendAgain = useCallback(async () => {
    setSending('sending')
    try {
      const res = await window.electronAPI.canvas.decisionSendAgain({ sessionId, key: notice.key })
      setSending(res?.sent ? 'sent' : 'not-sent')
    } catch {
      setSending('not-sent')
    }
  }, [sessionId, notice.key])

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(notice.line)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }, [notice.line])

  const dismiss = useCallback(async () => {
    try {
      const res = await window.electronAPI.canvas.decisionDismiss({ sessionId, key: notice.key })
      setKept(res?.dismissed !== true)
    } catch {
      // The notice stays; nothing was removed.
      setKept(true)
    }
  }, [sessionId, notice.key])

  return (
    <div
      className="flex items-center gap-2.5 px-3.5 py-1.5 text-[12px]"
      style={strip}
      data-testid="canvas-decision-notice"
      data-ended={notice.ended ? 'true' : undefined}
      data-failed={decisionNoticeFailed(notice) ? 'true' : undefined}
    >
      <span className="min-w-0 flex-1" style={{ color: 'var(--text-primary)' }} data-testid="canvas-decision-notice-text">
        {decisionNoticeText(notice)}
        {sending === 'sent' && <span data-testid="canvas-decision-notice-sent"> Sent again: it goes in as soon as the prompt is ready.</span>}
        {sending === 'not-sent' && <span data-testid="canvas-decision-notice-not-sent"> It could not be sent again from here; copy it instead.</span>}
        {kept && <span data-testid="canvas-decision-notice-kept"> It could not be dismissed now: it is on its way to the agent.</span>}
      </span>
      {decisionNoticeSendable(notice) && (
        <button
          className={action}
          style={{ color: 'var(--brand)' }}
          onClick={() => void sendAgain()}
          disabled={sending === 'sending'}
          data-testid="canvas-decision-notice-send-again"
          title="Give it to the agent again: typed as soon as its prompt is ready"
        >
          {sending === 'sending' ? 'Sending…' : 'Send again'}
        </button>
      )}
      <button
        className={action}
        style={{ color: 'var(--brand)' }}
        onClick={() => void copy()}
        data-testid="canvas-decision-notice-copy"
        title="Copy the line, to paste into the session yourself"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
      {copied && (
        <button
          className={action}
          style={{ color: 'var(--text-secondary)' }}
          onClick={() => void dismiss()}
          data-testid="canvas-decision-notice-dismiss"
          title="You have the line: the app forgets this decision and will not send it"
        >
          Dismiss
        </button>
      )}
    </div>
  )
}

/** The session's notices, one row each; nothing when there are none. */
export function CanvasDecisionNotices({ sessionId }: { sessionId: string }) {
  const notices = useCanvasDecisionNotices(sessionId)
  if (notices.length === 0) return null
  return (
    <div className="flex-none flex flex-col" role="status" data-testid="canvas-decision-notices">
      {notices.map((n) => (
        <NoticeRow key={n.key} sessionId={sessionId} notice={n} />
      ))}
    </div>
  )
}

/**
 * Fix round 1 (review MAJOR 3; plan section 3.4, "If that tab has ended, the
 * canvas says so and offers Copy"): a closed tab's decision that never reached
 * its agent, on the canvas front page of this project's other tabs. Copy, and
 * Dismiss once it is copied (it leaves the app's record); no Send again: no
 * session of that conversation runs any more, and this tab's agent is another
 * conversation.
 */
function ClosedNoticeRow({ notice }: { notice: ClosedTabDecisionNotice }) {
  const [copied, setCopied] = useState(false)
  const [kept, setKept] = useState(false)

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(notice.line)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }, [notice.line])

  const dismiss = useCallback(async () => {
    try {
      const res = await window.electronAPI.canvas.decisionDismiss({ sessionId: notice.sessionId, key: notice.key })
      setKept(res?.dismissed !== true)
    } catch {
      setKept(true)
    }
  }, [notice.sessionId, notice.key])

  return (
    <div className="flex items-center gap-2.5 px-3.5 py-1.5 text-[12px]" style={strip} data-testid="canvas-closed-decision-notice">
      <span className="min-w-0 flex-1" style={{ color: 'var(--text-primary)' }} data-testid="canvas-closed-decision-notice-text">
        {closedTabNoticeText(notice)}
        {kept && <span data-testid="canvas-closed-decision-notice-kept"> It could not be dismissed now.</span>}
      </span>
      <button
        className={action}
        style={{ color: 'var(--brand)' }}
        onClick={() => void copy()}
        data-testid="canvas-closed-decision-notice-copy"
        title="Copy the line, to paste into a session yourself"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
      {copied && (
        <button
          className={action}
          style={{ color: 'var(--text-secondary)' }}
          onClick={() => void dismiss()}
          data-testid="canvas-closed-decision-notice-dismiss"
          title="You have the line: the app forgets this decision"
        >
          Dismiss
        </button>
      )}
    </div>
  )
}

/** Closed tabs' decisions not reached, for this session's canvas front page;
 *  nothing when there are none. */
export function ClosedTabDecisionNotices({ sessionId }: { sessionId: string }) {
  const notices = useClosedTabDecisionNotices(sessionId)
  if (notices.length === 0) return null
  return (
    <div className="flex-none flex flex-col" role="status" data-testid="canvas-closed-decision-notices">
      {notices.map((n) => (
        <ClosedNoticeRow key={`${n.sessionId}/${n.key}`} notice={n} />
      ))}
    </div>
  )
}

/** The session tab's mark while any of its decisions has not reached its
 *  agent: the danger colour when one did not get through, the warning colour
 *  while every one is on its way. */
export function CanvasDecisionTabMark({ sessionId }: { sessionId: string }) {
  const notices = useCanvasDecisionNotices(sessionId)
  if (notices.length === 0) return null
  const failed = notices.some(decisionNoticeFailed)
  const words = decisionTabMarkText(notices.length, failed)
  return (
    <span
      className="shrink-0 w-[7px] h-[7px] rounded-full relative z-10"
      style={{ background: failed ? 'var(--status-danger)' : 'var(--status-warning)' }}
      title={words}
      aria-label={words}
      data-testid="tab-canvas-decision-mark"
      data-failed={failed ? 'true' : undefined}
    />
  )
}
