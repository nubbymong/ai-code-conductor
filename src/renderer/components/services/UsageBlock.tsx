import React, { useRef } from 'react'
import { usageTimeText, type UsageGroupModel } from './servicesModel'

// 2.1.3-beta.36 (lane SVB, the approved Services and Sentinel v4, canvas
// 2db7e0ab91292cecba6c3577): one usage read, where its subject is: the app's
// under the App head, a machine's on its card. The head: when it was read,
// then the two columns, CPU and Memory. Under it each group in its own block,
// its first line its label and its own figures, then its parts or sessions.
// Words: labels and names only (planning #565).

/** The chevron that opens a read: the app's own (accounts/bar/MachinesRow.tsx),
 *  pointing right, turned down while what it opens is open (CSS). */
export function UsageChevron({ open, controls, label, off, onToggle, testId }: {
  open: boolean
  controls: string
  label: string
  /** The machine cannot be read now: a closed read cannot be opened. */
  off?: boolean
  onToggle: () => void
  testId: string
}) {
  const disabled = !!off && !open
  return (
    <button
      type="button"
      className="svc-exp"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      aria-disabled={disabled ? 'true' : undefined}
      title="Usage"
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation()
        if (disabled) return
        onToggle()
      }}
    >
      <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg>
    </button>
  )
}

export function UsageBlock({ id, testId, open, at: openAt, groups: openGroups }: {
  id: string
  /** The read's place, as its ids name it: "svc-app-usage", "svc-helper-this-computer-usage". */
  testId: string
  open: boolean
  /** When the answer was read; null while the read is under way. */
  at: number | null
  groups: UsageGroupModel[]
}) {
  // Always mounted, so its fold eases open and shut (and shuts with the view's switch to Simple). Shut,
  // it keeps what it showed while it eases away, so nothing blanks as it goes; open, it is what it is told.
  const held = useRef({ at: openAt, groups: openGroups })
  if (open) held.current = { at: openAt, groups: openGroups }
  const { at, groups } = open ? { at: openAt, groups: openGroups } : held.current
  const reading = open && at === null
  return (
    <div className="svc-fold" data-open={open ? 'true' : 'false'} data-fold="usage">
      <div>
        <div
          className="svc-use"
          id={id}
          data-testid={testId}
          data-reading={reading ? '' : undefined}
          data-read={open && at !== null ? '' : undefined}
        >
          <div className="svc-use-head" data-testid={`${testId}-head`}>
            <span className="svc-kv-i" title="Read at">
              <span className="svc-k">Read</span>
              <span className="svc-v svc-use-at" data-testid={`${testId}-time`}>{at !== null ? usageTimeText(at) : ''}</span>
            </span>
            <span className="svc-k svc-use-h">CPU</span>
            <span className="svc-k svc-use-h">Memory</span>
          </div>
          <div className="svc-use-groups" data-testid={`${testId}-rows`}>
            {groups.map((g) => (
              <div key={g.key} className="svc-use-g" role="group" aria-label={g.label} data-testid={`${testId}-${g.key}`}>
                {g.rows.map((r) => (
                  <div
                    key={r.key}
                    className="svc-use-r"
                    data-total={r.kind === 'total' ? '' : undefined}
                    data-part={r.kind === 'part' ? '' : undefined}
                    data-session={r.kind === 'session' ? '' : undefined}
                    style={r.color ? ({ '--own': r.color } as React.CSSProperties) : undefined}
                    data-testid={`${testId}-${g.key}-${r.key}`}
                  >
                    <span className={r.kind === 'total' ? 'svc-use-l' : 'svc-use-n'} title={r.tip}>
                      {r.kind === 'session' && <span className="svc-use-dot" aria-hidden="true" />}
                      {r.name}
                    </span>
                    <span className="svc-v" data-cell="cpu">{r.cpu}</span>
                    <span className="svc-v" data-cell="mem">{r.mem}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
