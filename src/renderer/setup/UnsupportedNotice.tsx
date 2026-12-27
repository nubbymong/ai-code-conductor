// A machine the session helper has no build for (2.1.3-beta.45, the approved drawing): a notice with one button that
// opens a new public issue holding only the system and the processor. Add a machine draws it; the set-up after an update says the same words in its own look.
import React, { useState } from 'react'
import { DialogButton } from '../components/ui/Dialog'
import { ASK_ON_GITHUB, GITHUB_NOTE, GITHUB_OPENED, unsupportedIssueUrl, unsupportedLine, type UnsupportedSystem } from '../../shared/unsupported-machine'

export function UnsupportedNotice({ machine, lineClass }: { machine: UnsupportedSystem; lineClass?: string }) {
  const [opened, setOpened] = useState(false)
  return (
    <div data-testid="unsupported-machine">
      <p className={lineClass} data-testid="unsupported-line">{unsupportedLine(machine)}</p>
      <div>
        <DialogButton testId="unsupported-ask" onClick={() => { void window.electronAPI.shell.openExternal(unsupportedIssueUrl(machine)); setOpened(true) }}>
          {ASK_ON_GITHUB}
        </DialogButton>
        <span className={lineClass} data-testid="unsupported-note">{opened ? GITHUB_OPENED : GITHUB_NOTE}</span>
      </div>
    </div>
  )
}
