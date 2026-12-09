import React from 'react'
import { ConfigSection } from '../../stores/configStore'
import GroupHead from './GroupHead'

interface SectionHeaderProps {
  section: ConfigSection
  isRenaming: boolean
  renameValue: string
  renameRef: React.RefObject<HTMLInputElement | null>
  onRenameChange: (val: string) => void
  onRenameFinish: () => void
  onRenameCancel: () => void
  onToggleCollapse: () => void
  onStartRename: () => void
  onLaunchAll: () => void
  onDelete: () => void
}

/** A section's header in Saved: the same one header as a group's (GroupHead;
 *  no capitals, no wider letters: the owner's note of 2026-12-09), with the
 *  same two actions. */
export default function SectionHeader({ section, isRenaming, renameValue, renameRef, onRenameChange, onRenameFinish, onRenameCancel, onToggleCollapse, onStartRename, onLaunchAll, onDelete }: SectionHeaderProps) {
  return (
    <GroupHead
      name={section.name}
      collapsed={section.collapsed}
      onToggle={onToggleCollapse}
      nameTestId="section-header-name"
      nameTitle={section.name}
      onNameDoubleClick={onStartRename}
      onNameContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onStartRename() }}
      renaming={isRenaming ? (
        <input
          ref={renameRef}
          value={renameValue}
          onChange={(e) => onRenameChange(e.target.value)}
          onBlur={onRenameFinish}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onRenameFinish()
            if (e.key === 'Escape') onRenameCancel()
          }}
          className="grp-edit"
          aria-label="Name"
        />
      ) : undefined}
      actions={[
        { label: 'Start all', ariaLabel: 'Start all in section', glyph: 'start', onPress: onLaunchAll, testId: 'section-header-start-all' },
        { label: 'Delete', ariaLabel: 'Delete section (items move to root)', glyph: 'delete', onPress: onDelete, testId: 'section-header-delete' },
      ]}
    />
  )
}
