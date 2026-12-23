import { useCallback, useState } from 'react'
import { upgradeMoveDue } from '../stores/upgradeMoveStore'

/**
 * The arm of the release-notes-only run (App's whatsNewOnly) and, read once when it is armed, whether that run stays ahead of the restored sessions:
 * it does while an upgrade's machines page is due, which is part of that run and decides how a session starts (onboarding/setup-handoff.ts harnessRun).
 *
 * Once, and not at every render: passing that page marks the plan done in the middle of the run, and App renders again meanwhile. A run that then
 * moved behind the restore would be unmounted where it stands and start again at its first page after the sessions (2.1.3-beta.42, #825).
 */
export function useNotesRunArm(): { whatsNewOnly: boolean; notesRunAhead: boolean; setWhatsNewOnly: (on: boolean) => void } {
  const [arm, setArm] = useState({ on: false, ahead: false })
  const setWhatsNewOnly = useCallback((on: boolean) => setArm({ on, ahead: on && upgradeMoveDue() }), [])
  return { whatsNewOnly: arm.on, notesRunAhead: arm.ahead, setWhatsNewOnly }
}
