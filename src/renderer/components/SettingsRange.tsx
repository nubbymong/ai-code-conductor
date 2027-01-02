import React, { useEffect, useRef, useState } from 'react'

/**
 * 2.1.3-beta.37 (UXS1, item 2; the owner, 2026-12-12: "these slifders cause UI
 * jerkyness - they work but the way they are actioned with dragging is
 * horrible"): one range for Settings' size sliders (Font & Size: the global Size,
 * each region's Size, the terminal's Font Size and Line Height).
 *
 * While a pointer drags it, the range holds a draft: the range, its label and
 * whatever the page previews by `onDraft` follow the draft at once, and nothing
 * is saved, so the app does not rescale (and the Settings page does not move
 * under the pointer) until the drag ends. It commits once on release: pointer
 * up (on the range, or anywhere, heard on the window), a cancelled pointer, its
 * lost pointer capture, or a blur during the drag. A keyboard step (arrows,
 * Page Up, Page Down, Home, End) commits at once, one step one save. A value
 * equal to the stored one commits nothing.
 *
 * `value` is the stored value in the range's own units; `onCommit` gets a
 * value in the same units, and saves it as the page always did.
 */
export function SettingsRange({ value, min, max, step, onCommit, format, onDraft, className, labelClassName, ariaLabel, testId }: {
  value: number
  min: number
  max: number
  step?: number
  onCommit: (v: number) => void
  /** The label beside the range: the draft's while it drags, else the stored value's. */
  format: (v: number) => string
  /** The draft while a pointer drags (null once it ends), for a preview beside the range. */
  onDraft?: (v: number | null) => void
  className?: string
  labelClassName?: string
  ariaLabel?: string
  testId?: string
}) {
  const [draft, setDraftState] = useState<number | null>(null)
  // The drag lives in refs: a release heard on the window must read the last
  // draft, not the one its listener was made with.
  const draftRef = useRef<number | null>(null)
  const dragging = useRef(false)
  const offWindow = useRef<(() => void) | null>(null)
  const latest = useRef({ value, onCommit, onDraft })
  latest.current = { value, onCommit, onDraft }

  const setDraft = (v: number | null) => {
    draftRef.current = v
    setDraftState(v)
    latest.current.onDraft?.(v)
  }
  const commit = (v: number) => {
    if (v !== latest.current.value) latest.current.onCommit(v)
  }
  /** The drag ends: its draft, if it moved, is committed once. */
  const release = () => {
    if (!dragging.current) return
    dragging.current = false
    offWindow.current?.()
    offWindow.current = null
    const v = draftRef.current
    if (v === null) return
    setDraft(null)
    commit(v)
  }
  const releaseRef = useRef(release)
  releaseRef.current = release
  useEffect(() => () => { offWindow.current?.() }, [])

  const onPointerDown = () => {
    dragging.current = true
    if (offWindow.current) return
    // A pointer let go outside the range still ends the drag.
    const end = () => releaseRef.current()
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    offWindow.current = () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }

  const shown = draft ?? value
  return (
    <>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        aria-label={ariaLabel}
        data-testid={testId}
        onPointerDown={onPointerDown}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onBlur={release}
        onChange={(e) => {
          const v = parseFloat(e.target.value)
          if (!Number.isFinite(v)) return
          if (dragging.current) setDraft(v)
          else commit(v)
        }}
        className={className}
      />
      <span className={labelClassName}>{format(shown)}</span>
    </>
  )
}
