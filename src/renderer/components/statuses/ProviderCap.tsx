import React from 'react'
import { HarnessGlyph } from '../sidebar/Badges'
import HarnessMark from '../sentinel/HarnessMark'
import type { SentinelProvider } from '../../../shared/sentinel-types'
import { StatusPill } from './StatusPill'

/** One part of a provider's cap: what its status page says of one component. */
export interface ProviderPartSpec {
  label: string
  word?: string
  status: string | undefined
  /** A part that is there only while it is not operational (an API). */
  onlyWhenNotWell?: boolean
}

/**
 * A provider's group, as DATA (2.1.3-beta.40, the title bar's fold): the title bar says which providers there are, and
 * this draws any of them, so the fold names none. `readAt` is when its status page was last read, null while it is off
 * or has not been read (it has no group then).
 */
export interface ProviderSpec {
  id: string
  label: string
  harness: SentinelProvider
  /** The logo's name, for a reader of the screen. */
  glyphLabel: string
  readAt: string | null
  tooltip: string
  parts: ProviderPartSpec[]
}

/** The group's logo, in the harness colour (styles.css [data-harness]), with Sentinel's mark on it (2.1.3-beta.36). */
export function ProviderLogo({ spec, mark = true, testId }: { spec: ProviderSpec; mark?: boolean; testId?: string }) {
  return (
    <span className="cap-logo" data-harness={spec.harness} data-testid={testId}>
      <span className="cap-glyph" role="img" aria-label={spec.glyphLabel} title={spec.glyphLabel}><HarnessGlyph harness={spec.harness} /></span>
      {mark && <HarnessMark harness={spec.harness} />}
    </span>
  )
}

const slug = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** The provider's parts. `onBar` says, for each part, whether it is on the bar. On the bar a part that is not is shut in its
 *  place; in the fly-out (`inFlyout`, with test ids of its own: each part is in one place, but both are in the page) it is the
 *  other way round: the part that is on the bar is shut in its row. */
export function ProviderParts({ spec, onBar, inFlyout = false }: { spec: ProviderSpec; onBar: (label: string) => boolean; inFlyout?: boolean }) {
  return (
    <>
      {spec.parts.map((p) => (
        <StatusPill
          key={p.label}
          label={p.label}
          word={p.word}
          status={p.status}
          onlyWhenNotWell={p.onlyWhenNotWell}
          gone={inFlyout ? onBar(p.label) : !onBar(p.label)}
          testId={inFlyout ? `status-${spec.id}-${slug(p.label)}` : undefined}
        />
      ))}
    </>
  )
}

/** The provider's group on the bar: one cap, its logo and its parts. Folded away, it is shut in its place and out of reach. */
export function ProviderCap({ spec, gone, onBar }: { spec: ProviderSpec; gone: boolean; onBar: (label: string) => boolean }) {
  return (
    <span
      className="cap"
      role="group"
      aria-label={spec.label}
      title={spec.tooltip}
      data-testid={`status-group-${spec.id}`}
      data-ux-id={`status-bar-${spec.id}`}
      data-gone={gone ? '' : undefined}
      aria-hidden={gone || undefined}
      inert={gone || undefined}
    >
      <ProviderLogo spec={spec} testId={`status-bar-${spec.id}-logo`} />
      <ProviderParts spec={spec} onBar={onBar} />
    </span>
  )
}
