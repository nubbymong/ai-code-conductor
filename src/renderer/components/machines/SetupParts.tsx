// The Setup section of a remote machine's bar (2.1.3-beta.42, lane MACP41, stage 8, #814; the approved mockup "Machine setup and
// Left running" v1, its section 3).
//
// One row for each setting the machine's last Check read as missing: what it is for (the label, in the bar's own 72 px track), its
// state, one action, then the exact place on that machine as a path in that system's own words, the last step strong. The action is
// Check again (it runs the machine's existing Check again and changes no setting there) or, where the place is a command,
// Copy command (it puts the table's text on the clipboard and nothing else). A row about what a Mac may ask before a paste, or
// a paste it refused, has no action: a Check reads neither. What works shares one quiet line, Works.
//
// Every word is a table's (shared/machine-reason-words.ts MACHINE_SETUP_WORDS, machines/words.ts); the model is
// shared/machine-setup-rows.ts. Nothing here names a user, an address or anything the machine printed.
import React, { useEffect, useRef } from 'react'
import { useOnChange } from '../../stores/paneOcclusionStore'
import { MACHINE_ACTIONS, type SetupNeedId } from '../../../shared/machine-reason-words'
import type { SetupModel, SetupPlace, SetupRow, SetupWork } from '../../../shared/machine-setup-rows'
import { LineButton } from '../rows/RowParts'
import { MACHINES_PAGE_WORDS as W } from './words'

/** The step between two steps of a path: a chevron to the eye, ", then" to a screen reader. Every step but the last stays on one line, as the mockup draws it. */
function Between() {
  return (
    <>
      <span className="sr-only">{W.afterStep}</span>
      <svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="inline-block mx-1 align-baseline" style={{ color: 'var(--text-muted)' }}>
        <path d="M3.5 1.5L7 5 3.5 8.5" />
      </svg>
    </>
  )
}

/** A place on the machine: when it applies, then its steps (the last strong) or its command. */
function Place({ place }: { place: SetupPlace }) {
  const steps = place.path ?? []
  return (
    <div className="mt-0.5" data-testid="machines-bar-setup-place">
      {place.lead !== undefined && (
        <p className="m-0 mt-1 text-[10px] leading-4" style={{ color: 'var(--text-muted)' }} data-testid="machines-bar-setup-lead">{place.lead}</p>
      )}
      {steps.length > 0 && (
        <p className="m-0 text-[11px] leading-[17px]" style={{ color: 'var(--text-secondary)' }} title={place.hover} data-testid="machines-bar-setup-path">
          {steps.map((s, i) => (
            <React.Fragment key={i}>
              {i > 0 && <Between />}
              <span className={i === steps.length - 1 ? undefined : 'whitespace-nowrap'} style={i === steps.length - 1 ? { color: 'var(--text-primary)', fontWeight: 600 } : undefined} data-reason="code" data-last={i === steps.length - 1 ? 'true' : 'false'} data-testid="machines-bar-setup-step">{s}</span>
            </React.Fragment>
          ))}
        </p>
      )}
      {place.command !== undefined && (
        <code className="block m-0 text-[11px] leading-[17px] font-mono break-words" style={{ color: 'var(--text-primary)' }} data-reason="code" data-testid="machines-bar-setup-command">{place.command}</code>
      )}
    </div>
  )
}

/** Whether the user asked the system for less motion: then no row is lit (styles.css su-arrive is off for them too). */
function motionOff(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** One missing setting: its label, its state and its one action, then its places. `lit`: the user was brought here for it. */
function Need({ row, busy, checking, onCheck, onCopy, lit, onLitDone }: { row: SetupRow; busy: boolean; checking: boolean; onCheck: () => void; onCopy: (text: string) => void; lit: boolean; onLitDone?: () => void }) {
  const command = row.places.find((p) => p.command !== undefined)?.command
  const ref = useRef<HTMLDivElement>(null)
  const done = useRef(onLitDone)
  done.current = onLitDone
  const arrived = lit && !motionOff()
  // Once per ask, never once per show of the page. With reduced motion nothing is drawn that could end, so it is over at once.
  useOnChange(() => {
    if (!lit) return
    ref.current?.scrollIntoView?.({ block: 'nearest' })
    if (motionOff()) done.current?.()
  }, [lit])
  // Lit once: when its animation ends, or is cancelled, the request is forgotten, so showing the page again does not play it again.
  useEffect(() => {
    const el = ref.current
    if (!lit || !el) return
    const ended = (e: Event) => { if (e.target === el) done.current?.() }
    el.addEventListener('animationend', ended)
    el.addEventListener('animationcancel', ended)
    return () => {
      el.removeEventListener('animationend', ended)
      el.removeEventListener('animationcancel', ended)
    }
  }, [lit])
  return (
    <div ref={ref} className="su-need grid grid-cols-[72px_minmax(0,1fr)] gap-x-3 items-start -mx-2 px-2 pt-0.5 pb-1.5 mb-0.5 rounded-[8px]" data-need={row.id} data-arrived={arrived ? '' : undefined} data-testid="machines-bar-setup-row">
      <span className="pt-1 text-[11px] leading-5 truncate" style={{ color: 'var(--text-muted)' }} title={row.hover} data-testid="machines-bar-setup-name">{row.name}</span>
      <div className="min-w-0" data-testid="machines-bar-setup-value">
        <div className="flex items-start gap-2 min-h-7 py-0.5 min-w-0">
          <span
            className="min-w-0 pt-0.5 text-[12px] leading-5 font-medium"
            style={{ color: row.tone === 'warn' ? 'var(--status-warning)' : 'var(--text-primary)' }}
            data-tone={row.tone}
            data-testid="machines-bar-setup-state"
          >
            {row.state}
          </span>
          <span className="ml-auto shrink-0">
            {command !== undefined
              ? <LineButton onClick={() => onCopy(command)} aria-label={`${MACHINE_ACTIONS.copyCommand}: ${row.name}`} testId="machines-bar-setup-copy">{MACHINE_ACTIONS.copyCommand}</LineButton>
              : row.noCheck ? null : <LineButton onClick={onCheck} disabled={busy || checking} aria-label={`${MACHINE_ACTIONS.checkAgain}: ${row.name}`} testId="machines-bar-setup-check">{checking ? W.checking : MACHINE_ACTIONS.checkAgain}</LineButton>}
          </span>
        </div>
        {row.places.map((p, i) => <Place key={i} place={p} />)}
      </div>
    </div>
  )
}

/** What works: one quiet line, its names apart by a small dot. */
function Works({ works }: { works: readonly SetupWork[] }) {
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-3 items-baseline mt-3 pt-2 border-t text-[11px] leading-5" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }} data-testid="machines-bar-setup-works">
      <span className="truncate">{W.works}</span>
      <span className="min-w-0">
        {works.map((w, i) => (
          <React.Fragment key={w.name}>
            {i > 0 && <><span className="sr-only">{W.betweenNames}</span><span className="inline-block w-[3px] h-[3px] rounded-full mx-1.5 align-middle" style={{ background: 'currentColor' }} aria-hidden /></>}
            <span title={w.hover} data-testid="machines-bar-setup-works-item">{w.name}</span>
          </React.Fragment>
        ))}
      </span>
    </div>
  )
}

/**
 * The section: it leads the bar of a machine that has something missing. Its heading takes the focus when the card's count opens
 * the bar here (headingRef). `onCheck` is the page's one Check of this machine, `onCopy` hands the table's command text to the page.
 */
export function SetupSection({ model, name, busy, checking, onCheck, onCopy, headingRef, lit, onLitDone }: {
  model: SetupModel
  /** The machine, as the page names it (for the buttons' names). */
  name: string
  busy: boolean
  checking: boolean
  onCheck: () => void
  onCopy: (text: string) => void
  headingRef?: React.Ref<HTMLHeadingElement>
  /** The need to light once, when a tab's notice brought the user here. */
  lit?: SetupNeedId
  onLitDone?: () => void
}) {
  return (
    <section className="px-4 pt-3 pb-4 border-t first:border-t-0 first:pt-4" style={{ borderColor: 'var(--border-subtle)' }} aria-label={`${W.setup}, ${name}`} data-testid="machines-bar-setup">
      <h3 ref={headingRef} tabIndex={-1} className="flex items-baseline gap-2 h-7 text-[12px] leading-5 font-medium whitespace-nowrap outline-none" style={{ color: 'var(--text-secondary)' }} data-testid="machines-bar-setup-title">
        <span>{W.setup}</span>
        {model.count > 0 && <span className="text-[11px] font-normal tabular-nums" style={{ color: 'var(--text-muted)' }} data-copy="data">{model.count}</span>}
      </h3>
      {model.rows.map((r) => <Need key={r.id} row={r} busy={busy} checking={checking} onCheck={onCheck} onCopy={onCopy} lit={lit === r.id} onLitDone={onLitDone} />)}
      {model.works.length > 0 && <Works works={model.works} />}
    </section>
  )
}
