import React, { useCallback, useState } from 'react'
import { useCanvasStore } from '../stores/canvasStore'
import { openAltPane } from '../stores/altPane'
import { useSessionStore } from '../stores/sessionStore'
import {
  dismissCanvas,
  dismissConfirmAriaLabel,
  dismissConfirmLabel,
  queueAge,
  resumeCanvas,
  resumeRefusalText,
  useCanvasQueueRows,
  useCanvasResumableRows,
} from '../lib/canvasQueue'
import { useCanvasTotalsStore, type CanvasQueueRow } from '../stores/canvasTotalsStore'
import { useArmedConfirm } from '../hooks/useArmedConfirm'
import { ItemMenu, menuBlock, menuLabel, type MenuEntry } from './ui/ItemMenu'
import { MENU_WHY, MENU_WORDS } from './ui/menuWords'
import { useCanvasDecisionNotices } from '../stores/canvasDecisionNoticeStore'
import { readResumeWarning } from '../lib/resumeWarning'
import type { ResumableRow } from '../../shared/canvas'

/**
 * The review queue (#364): click the Canvas button's count and this is the
 * owed list — one row per round, action first. A row opens THAT canvas: the
 * pane opens if it is closed, and a round on another of this session's
 * canvases switches to it through the same reclaim path the subject picker
 * uses (an index repoint of the session's own work, never an adoption).
 *
 * The list is the sweep's view (canvasTotalsStore.queueRows). The count on
 * the button mixes in the live mirrors for the on-screen canvas, so the two
 * can disagree by one for the ~150ms the sweep's debounce lasts — the list
 * refreshes on the same pushes and catches up on its own.
 *
 * Below it, a second section (M4): canvases nobody currently owns, on this
 * project, that this session may take over. Kept visibly apart from the owed
 * list because they are different obligations — the first is work you owe an
 * answer on, the second is work going spare. Rows for another LIVE session's
 * in-flight work never reach here at all: main applies that privacy rule and
 * the renderer does not second-guess it.
 */

interface Props {
  sessionId: string
  /** What it opens from: the Canvas button's count (the one menu part). */
  at: HTMLElement
  onClose: () => void
}

export default function CanvasQueuePopover({ sessionId, at, onClose }: Props) {
  const rows = useCanvasQueueRows(sessionId)
  const resumables = useCanvasResumableRows(sessionId)
  const unknown = useCanvasTotalsStore((s) => s.bySessionId[sessionId]?.unknown ?? 0)
  const refreshTotals = useCanvasTotalsStore((s) => s.refresh)
  const activeCanvasId = useCanvasStore((s) => s.bySessionId[sessionId]?.canvasId ?? null)
  const openSessionIds = useSessionStore((s) => s.sessions.map((x) => x.id).join(','))
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmingDismiss, setConfirmingDismiss] = useState<string | null>(null)
  // #456: the confirm swaps into the Dismiss button's footprint, so a
  // double-click would otherwise arm and fire in one gesture.
  const dismissConfirm = useArmedConfirm(confirmingDismiss)
  // 2.1.3-beta.31 (planning #536 fix 3; fix round 1, review MAJOR 4): Resume
  // warns here as it does on the canvas front page, while this tab has a
  // canvas in flight or a decision that has not reached its agent: the
  // conversation running here has not seen the picked canvas. Resume anyway
  // (behind the same double-click guard) or Cancel.
  const decisionNotices = useCanvasDecisionNotices(sessionId)
  const [resumeWarn, setResumeWarn] = useState<{ canvasId: string; text: string } | null>(null)
  const resumeConfirm = useArmedConfirm(resumeWarn?.canvasId ?? null)

  // Re-read the tiles at CLICK time, not at list time: main applies the same
  // liveness rule on both calls and the truth may have changed in between.
  const openTiles = useCallback(
    () => (openSessionIds ? openSessionIds.split(',') : []),
    [openSessionIds],
  )

  const onResume = useCallback(
    async (row: ResumableRow) => {
      setResumeWarn(null)
      setBusy(row.canvasId)
      setError(null)
      const res = await resumeCanvas(sessionId, row, openTiles())
      if (res.ok) {
        await useCanvasStore.getState().refresh(sessionId)
        await refreshTotals(sessionId)
        setBusy(null)
        openAltPane(sessionId, 'canvas') // one surface at a time: evict browser/logs
        onClose()
        return
      }
      // Refused — someone else got there first, or it is gone. One plain line,
      // then a refresh: the row must not linger offering an action that cannot
      // run.
      setError(resumeRefusalText(res.reason))
      await refreshTotals(sessionId)
      setBusy(null)
    },
    [sessionId, openTiles, refreshTotals, onClose],
  )

  /** Resume asked: the warning first when anything is in flight here. */
  const askResume = useCallback(
    async (row: ResumableRow) => {
      setError(null)
      const text = await readResumeWarning(sessionId, row.title, decisionNotices.length)
      if (text) {
        setConfirmingDismiss(null)
        setResumeWarn({ canvasId: row.canvasId, text })
        return
      }
      await onResume(row)
    },
    [sessionId, decisionNotices.length, onResume],
  )

  const onDismiss = useCallback(
    async (row: ResumableRow) => {
      setBusy(row.canvasId)
      setError(null)
      const res = await dismissCanvas(sessionId, row.canvasId, openTiles())
      if (!res.ok) setError(resumeRefusalText(res.reason))
      await refreshTotals(sessionId)
      setBusy(null)
      setConfirmingDismiss(null)
    },
    [sessionId, openTiles, refreshTotals],
  )

  const openRow = useCallback(
    async (row: CanvasQueueRow) => {
      setError(null)
      if (row.canvasId !== activeCanvasId) {
        setBusy(row.canvasId)
        // The subject picker's switch: announce before the round-trip so the
        // change is not reported as a filing, and cancel the announcement on
        // any refusal so it cannot swallow a real one. Announced ONLY when the
        // mirror holds a canvas to switch FROM — with none (the row opens a
        // canvas onto an empty session), the change event carries no identity
        // change, nothing would consume the expectation, and the leaked count
        // would silence the next genuine filing notice.
        const announced = activeCanvasId !== null
        if (announced) useCanvasStore.getState().expectSwitch(sessionId)
        try {
          const res = await window.electronAPI.canvas.reclaim({
            sessionId,
            canvasId: row.canvasId,
            openTileSessionIds: openSessionIds ? openSessionIds.split(',') : [],
          })
          if (!res?.ok) {
            if (announced) useCanvasStore.getState().cancelExpectedSwitch(sessionId)
            setError('That canvas could not be opened here.')
            setBusy(null)
            return
          }
        } catch {
          if (announced) useCanvasStore.getState().cancelExpectedSwitch(sessionId)
          setError('That canvas could not be opened here.')
          setBusy(null)
          return
        }
        setBusy(null)
      }
      openAltPane(sessionId, 'canvas') // one surface at a time: evict browser/logs
      onClose()
    },
    [sessionId, activeCanvasId, openSessionIds, onClose],
  )

  const resumeRow = (row: ResumableRow) => (
                <div
                  className="w-[296px] px-[9px] py-1.5"
                  data-testid="canvas-queue-resume-row"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="cqp-resume-dot" aria-hidden="true" />
                    <span className="min-w-0 flex-1 block text-[11.5px] truncate" style={{ color: 'var(--text-primary)' }}>
                      {row.title}
                    </span>
                    <span className="shrink-0 text-[9.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {queueAge(row.lastRenderedAt)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                    {row.kind === 'pack' ? 'test pack' : row.kind} · {row.noteCount} note
                    {row.noteCount === 1 ? '' : 's'}
                    {row.configName ? ` · ${row.configName}` : ''}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {resumeWarn?.canvasId === row.canvasId ? (
                      <>
                        <button
                          type="button"
                          ref={resumeConfirm.confirmRef}
                          onClick={resumeConfirm.guarded(() => void onResume(row))}
                          disabled={busy !== null}
                          data-testid="canvas-queue-resume-anyway"
                          className="cqp-resume-btn rounded px-2 py-1 text-[11px] font-semibold focus-ring disabled:opacity-50"
                          title="Take this canvas over in this session all the same"
                        >
                          {busy === row.canvasId ? 'Resuming…' : 'Resume anyway'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setResumeWarn(null)}
                          disabled={busy !== null}
                          data-testid="canvas-queue-resume-cancel"
                          className="cqp-dismiss-btn rounded px-2 py-1 text-[11px] focus-ring disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void askResume(row)}
                        disabled={busy !== null}
                        data-testid="canvas-queue-resume-action"
                        className="cqp-resume-btn rounded px-2 py-1 text-[11px] font-semibold focus-ring disabled:opacity-50"
                        title="Take this canvas over in this session, with its versions and notes"
                      >
                        {busy === row.canvasId && confirmingDismiss !== row.canvasId ? 'Resuming…' : 'Resume'}
                      </button>
                    )}
                    {confirmingDismiss === row.canvasId ? (
                      <button
                        type="button"
                        ref={dismissConfirm.confirmRef}
                        onClick={dismissConfirm.guarded(() => void onDismiss(row))}
                        disabled={busy !== null}
                        data-testid="canvas-queue-dismiss-confirm"
                        aria-label={dismissConfirmAriaLabel(row.title, row.noteCount)}
                        className="cqp-dismiss-confirm rounded px-2 py-1 text-[11px] font-semibold focus-ring disabled:opacity-50"
                      >
                        {busy === row.canvasId ? 'Discarding…' : dismissConfirmLabel(row.noteCount)}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setConfirmingDismiss(row.canvasId); setResumeWarn(null); setError(null) }}
                        disabled={busy !== null}
                        data-testid="canvas-queue-dismiss"
                        className="cqp-dismiss-btn rounded px-2 py-1 text-[11px] focus-ring disabled:opacity-50"
                        title="Discard this canvas — its versions, notes and evidence go with it"
                      >
                        {MENU_WORDS.dismiss}
                      </button>
                    )}
                  </div>
                  {resumeWarn?.canvasId === row.canvasId && (
                    <p className="m-0 mt-1.5 text-[10.5px]" style={{ color: 'var(--text-secondary)' }} role="alert" data-testid="canvas-queue-resume-warning">
                      {resumeWarn.text}
                    </p>
                  )}
                </div>
  )

  // The menu (38): what is waiting on you, a row per review (refused while
  // one is being opened), Nothing waiting when there is none; then the
  // canvases this session may take over, each a row with its own buttons; a
  // line for an error, and one for the canvases that could not be read.
  const items: MenuEntry[] = [
    menuLabel('waiting', 'Waiting on you'),
    // "Could not tell" is never presented as "nothing owed": the error stays.
    ...(error ? [menuBlock('error', () => <div className="w-[296px] px-[9px] py-1 text-[11px]" style={{ color: 'var(--status-danger)' }} data-testid="canvas-queue-error">{error}</div>)] : []),
    ...(rows.length === 0 ? [menuLabel('nothing', 'Nothing waiting')] : rows.map((row) => ({
      id: `${row.canvasId}:${row.kind}`,
      label: row.title || 'Untitled canvas',
      // A row opens its canvas and closes the list itself, or stays with its error.
      run: () => void openRow(row),
      keepOpen: true,
      ...(busy !== null ? { why: MENU_WHY.busy } : {}),
      testId: 'canvas-queue-row',
      attrs: { kind: row.kind },
      content: (
        <span className="flex items-center gap-2 w-[278px] min-w-0">
          {/* C1 left `review` as the only queue kind, so the second arm of
              this badge ("Verdict") had become unreachable. */}
          <span
            className="shrink-0 text-[9px] font-bold uppercase tracking-[0.05em] rounded px-1.5 py-0.5"
            style={{ color: 'var(--status-warning)', background: 'color-mix(in srgb, var(--status-warning) 14%, transparent)' }}
          >
            Review
          </span>
          <span className="min-w-0 flex-1">
            <span className="svc-mi-l block text-[11.5px] truncate">{row.title || 'Untitled canvas'}</span>
            <span className="block text-[9.5px] font-normal truncate" style={{ color: 'var(--text-muted)' }}>
              {`ready for review${row.onActive ? ' · this canvas' : ''}`}
            </span>
          </span>
          <span className="shrink-0 text-[9.5px] font-normal tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {queueAge(row.at)}
          </span>
        </span>
      ),
    }))),
    ...(resumables.length > 0 ? [
      menuLabel('resume', 'Can be resumed', undefined, 'canvas-queue-resume-section'),
      ...resumables.map((row) => menuBlock(`resume-${row.canvasId}`, () => resumeRow(row))),
    ] : []),
    ...(unknown > 0 ? [menuBlock('unknown', () => (
      <div className="w-[296px] px-[9px] py-1 text-[9.5px]" style={{ color: 'var(--text-muted)' }} data-testid="canvas-queue-unknown">
        {unknown} canvas{unknown === 1 ? '' : 'es'} could not be read — verdict rounds there are not counted.
      </div>
    ))] : []),
  ]

  return <ItemMenu label="Canvas review queue" items={items} at={at} onClose={onClose} testId="canvas-queue-popover" />
}
