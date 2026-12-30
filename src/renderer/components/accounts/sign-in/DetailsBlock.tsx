// What the sign-in program printed, folded under "Details", with the address
// to copy. Open or shut is kept for as long as the run is, so that a panel
// closed and opened again shows it as it was left.
import React, { useRef, useState } from 'react'
import { useOnChange, useOnChangeLayout } from '../../../stores/paneOcclusionStore'
import { COPY_ADDRESS, DETAILS_WORD } from '../words'

/** Runs whose Details the user (or a failure) left open. */
const open = new Set<string>()

export interface DetailsBlockProps {
  runId: string
  lines: readonly string[]
  /** The address to copy; none: no button (a key step, a failed sign-in). */
  address?: string
  /** Open by itself, with the last line in view ("Its output says why"). */
  openFor?: boolean
}

export function DetailsBlock({ runId, lines, address, openFor }: DetailsBlockProps) {
  const [shown, setShown] = useState(() => open.has(runId) || openFor === true)
  const pre = useRef<HTMLPreElement>(null)
  useOnChange(() => { if (openFor) { open.add(runId); setShown(true) } }, [openFor, runId])
  useOnChangeLayout(() => {
    if (shown && openFor && pre.current) {
      pre.current.scrollTop = pre.current.scrollHeight
      pre.current.scrollIntoView?.({ block: 'nearest' })
    }
  }, [shown, openFor, lines.length])
  const toggle = () => {
    if (shown) open.delete(runId)
    else open.add(runId)
    setShown(!shown)
  }
  const copy = () => { if (address) void navigator.clipboard?.writeText(address).catch(() => {}) }
  return (
    <div className="border-t pt-2.5 -mx-4 px-4" style={{ borderColor: 'var(--border-subtle)' }}>
      <button
        type="button"
        aria-expanded={shown}
        onClick={toggle}
        className="inline-flex items-center gap-1.5 text-[12px] rounded focus-ring"
        style={{ color: shown ? 'var(--text-secondary)' : 'var(--text-muted)' }}
        data-testid="sign-in-details"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: shown ? 'rotate(90deg)' : undefined }}>
          <path d="M3.5 1.5 7 5 3.5 8.5" />
        </svg>
        {DETAILS_WORD}
      </button>
      {shown && (
        <div className="mt-2 rounded-[8px] border" style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-sunken)' }} data-testid="sign-in-output-box">
          {/* One line each, cut at the edge: the whole line is its hover. With nothing printed, the address to copy stands alone. */}
          {(lines.length > 0 || !address) && (
            <pre
              ref={pre}
              className="max-h-40 overflow-y-auto overflow-x-hidden px-2.5 py-2 text-[11px] leading-snug font-mono select-text"
              style={{ color: 'var(--text-secondary)' }}
              data-testid="sign-in-output"
            >
              {lines.map((line, i) => (
                <span key={i} className="block truncate whitespace-pre!" title={line} data-testid="sign-in-output-line">{i < lines.length - 1 ? `${line}\n` : line}</span>
              ))}
            </pre>
          )}
          {address && (
            <div className={`flex justify-end px-2.5 pb-1.5${lines.length > 0 ? '' : ' pt-1.5'}`}>
              <button type="button" onClick={copy} className="text-[12px] rounded focus-ring hover:underline" style={{ color: 'var(--brand)' }} data-testid="sign-in-copy-address">{COPY_ADDRESS}</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** A test's way back to a window where nothing was opened. */
export function _resetSignInDetailsForTest(): void {
  open.clear()
}
