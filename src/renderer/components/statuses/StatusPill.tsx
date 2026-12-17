import React from 'react'
import { CapWord } from '../ui/Cap'

export interface ComponentStatus {
  id: string
  label: string
  status: string
}

export const STATUS_COLORS: Record<string, string> = {
  operational: 'bg-green',
  under_maintenance: 'bg-blue',
  degraded_performance: 'bg-yellow',
  partial_outage: 'bg-peach',
  major_outage: 'bg-red',
}

/** Mockup v7: a part that is not operational is tinted in
 *  its tone and says its word in it (styles.css .cap-part[data-tone]). */
export const STATUS_TONES: Record<string, string> = {
  under_maintenance: 'info',
  degraded_performance: 'warn',
  partial_outage: 'partial',
  major_outage: 'down',
}

export const STATUS_LABELS: Record<string, string> = {
  operational: 'OK',
  under_maintenance: 'Maint.',
  degraded_performance: 'Degraded',
  partial_outage: 'Partial',
  major_outage: 'Outage',
}

export const STATUS_LONG_LABELS: Record<string, string> = {
  operational: 'Operational',
  under_maintenance: 'Under Maintenance',
  degraded_performance: 'Degraded Performance',
  partial_outage: 'Partial Outage',
  major_outage: 'Major Outage',
}

/** A status page's component state, as the fold counts it (lib/titleStatus.ts PartTone). */
export const STATUS_PART_TONE: Record<string, 'warn' | 'down'> = {
  under_maintenance: 'warn',
  degraded_performance: 'warn',
  partial_outage: 'down',
  major_outage: 'down',
}

/** A status that says nothing is wrong: operational, or not read yet. */
export const statusIsWell = (status: string | undefined): boolean => !status || status === 'operational'

/** The part's word, as the pill says it: one short word, or null while it is well. */
export const statusWord = (status: string | undefined): string | null => (statusIsWell(status) ? null : STATUS_LABELS[status as string] || (status as string))

export interface StatusPillProps {
  /** The part's name in its tooltip and test id ("Code", "Claude.ai"). */
  label: string
  /** What the part says, when it is not its name: the logo beside it says
   *  whose it is (a provider's CLI part says "CLI"). */
  word?: string
  status: string | undefined
  /** A part that is there only while it is not operational (an API): shut
   *  in its place while it is, and eased open when it is not (the approved
   *  mockup v8's API part, .jg-part[data-gone]). */
  onlyWhenNotWell?: boolean
  /** The part is folded away (2.1.3-beta.40, the title bar's fold): shut in its place, out of the Tab order and of
   *  assistive technology. */
  gone?: boolean
  /** Its test id, when it is not the bar's own (`status-pill-<label>`): the fly-out's copy of a part has its own. */
  testId?: string
  /** Its name in the approved screen's ids (data-ux-id). */
  uxId?: string
}

/**
 * One part of a provider's cap (the approved sidebar mockup
 * v7's title bar): a dot in its status's colour and its word. While it is
 * not operational it is tinted in its tone and says how (styles.css .cap);
 * the word eases in and out (CapWord).
 */
export function StatusPill({ label, word = label, status, onlyWhenNotWell = false, gone: folded = false, testId, uxId }: StatusPillProps) {
  const dot = status ? STATUS_COLORS[status] || 'bg-overlay0' : 'bg-overlay0'
  const say = status ? STATUS_LONG_LABELS[status] || status : 'status unknown'
  const well = statusIsWell(status)
  const gone = folded || (onlyWhenNotWell && well)
  return (
    <span
      className="cap-part"
      data-tone={status ? STATUS_TONES[status] : undefined}
      data-gone={gone ? '' : undefined}
      aria-hidden={gone || undefined}
      inert={folded || undefined}
      title={`${label}: ${say}`}
      data-testid={testId ?? `status-pill-${label}`}
      data-ux-id={uxId}
    >
      <span className={`cap-dot ${dot}`} />
      <span>{word}</span>
      <CapWord word={well ? null : STATUS_LABELS[status as string] || (status as string)} />
    </span>
  )
}
