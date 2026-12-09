import React from 'react'
import SessionGroupHeader from './SessionGroupHeader'
import type { GroupFlags } from './Badges'

interface UngroupedSessionsHeaderProps {
  collapsed?: boolean
  onToggleCollapse: () => void
  flags?: GroupFlags
}

/** The "Ungrouped" pseudo-group heading over the loose running sessions (#363).
 *  Same look as a group heading, so the loose tail stops reading as the last
 *  group's tail; only the wording differs. As mockup v8 draws it, it is
 *  plain: a fold and a name, no Close and no menu of its own (each card has
 *  its own Close, and Select closes several). Callers decide WHEN it shows
 *  — only when something organised (a group or a section) sits above the
 *  loose rows, so a sidebar of nothing but loose sessions stays clean. */
export default function UngroupedSessionsHeader(props: UngroupedSessionsHeaderProps) {
  return (
    <SessionGroupHeader
      {...props}
      name="Ungrouped"
      plain
      collapseLabel="Collapse ungrouped sessions"
      expandLabel="Expand ungrouped sessions"
      testId="ungrouped-sessions-header"
    />
  )
}
