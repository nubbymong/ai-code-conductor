import React from 'react'
import GroupHead from './GroupHead'

interface UngroupedConfigsHeaderProps {
  collapsed?: boolean
  onToggleCollapse: () => void
}

/**
 * The "Ungrouped" heading over the loose SAVED configs (phase 6, signed-off
 * replica): the counterpart of `UngroupedSessionsHeader` on the Running tab.
 * The one header (GroupHead), plain: nothing to rename and nothing to delete,
 * as mockup v8 draws it (its "Ungrouped", data-plain).
 *
 * Callers decide WHEN it shows: only when something organised sits above it, so
 * a sidebar of nothing but loose configs stays clean (the divider's own rule).
 */
export default function UngroupedConfigsHeader({ collapsed, onToggleCollapse }: UngroupedConfigsHeaderProps) {
  return (
    <GroupHead
      name="Ungrouped"
      plain
      collapsed={collapsed}
      onToggle={onToggleCollapse}
      foldLabel={collapsed ? 'Expand ungrouped configs' : 'Collapse ungrouped configs'}
      testId="ungrouped-configs-header"
      toggleTestId="ungrouped-configs-toggle"
      nameTestId="ungrouped-configs-name"
    />
  )
}
