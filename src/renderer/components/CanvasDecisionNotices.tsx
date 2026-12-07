import React, { useCallback, useState } from 'react'
import { useCanvasDecisionNotices } from '../stores/canvasDecisionNoticeStore'
import { decisionNoticeText, decisionTabMarkText, type CanvasDecisionNotice } from '../../shared/canvas-decision-notice'

/**
 * 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): the visible
 * failure. A canvas decision (a submitted review, an approval) that has not
 * reached the session's agent is said on the session's tab (the mark) and on
 * the Agent Canvas, its front page and an open canvas alike, with the line,
 * why in plain words, and what the user can do:
 *
 *  - Send again: main hands the record's own line to the typing, after a
 *    claim, typed as soon as the prompt reads ready. Offered for an ENDED one
 *    too (its session, or the app's last run, ended first): only the user's
 *    word brings one of those back.
 *  - Copy: the line to the clipboard, to paste anywhere.
 *  - Dismiss, offered only once the line is copied: the decision leaves the
 *    app's record (decision-inbox.ts remove), so it is never typed later.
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
      await window.electronAPI.canvas.decisionDismiss({ sessionId, key: notice.key })
    } catch {
      /* the notice stays; nothing was removed */
    }
  }, [sessionId, notice.key])

  return (
    <div
      className="flex items-center gap-2.5 px-3.5 py-1.5 text-[12px]"
      style={strip}
      data-testid="canvas-decision-notice"
      data-ended={notice.ended ? 'true' : undefined}
    >
      <span className="min-w-0 flex-1" style={{ color: 'var(--text-primary)' }} data-testid="canvas-decision-notice-text">
        {decisionNoticeText(notice)}
        {sending === 'sent' && <span data-testid="canvas-decision-notice-sent"> Sent again: it goes in as soon as the prompt is ready.</span>}
        {sending === 'not-sent' && <span data-testid="canvas-decision-notice-not-sent"> It could not be sent again from here; copy it instead.</span>}
      </span>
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

/** The session tab's mark while any of its decisions has not reached its agent. */
export function CanvasDecisionTabMark({ sessionId }: { sessionId: string }) {
  const notices = useCanvasDecisionNotices(sessionId)
  if (notices.length === 0) return null
  const words = decisionTabMarkText(notices.length)
  return (
    <span
      className="shrink-0 w-[7px] h-[7px] rounded-full relative z-10"
      style={{ background: 'var(--status-danger)' }}
      title={words}
      aria-label={words}
      data-testid="tab-canvas-decision-mark"
    />
  )
}
