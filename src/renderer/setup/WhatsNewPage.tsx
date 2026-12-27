// Page 1 of "after an update" (2.1.3-beta.45, the approved drawing): the app's new name to a person who had it under
// another, a few lines beside one large picture of the app, and the way to the full list. One page, one button on.
// The page's look is look/WhatsNewLook.tsx.
import React, { useState } from 'react'
import { WindowControls } from '../components/WindowControls'
import { useSettingsStore } from '../stores/settingsStore'
import { FullListDialog, fullListFor } from './FullListDialog'
import { WhatsNewLook } from './look/WhatsNewLook'
import { CONTINUE, OPEN_SESSIONS, SAME_APP, isNow, oldNameFor, picksFor } from './update-words'
import type { Road } from './update-due'

export interface WhatsNewPageProps {
  road: Road
  seen?: string
  current: string
  step: number
  steps: number
  /** The button was pressed while a read is open. */
  busy?: boolean
  onNext: () => void
}

export function WhatsNewPage({ road, seen, current, step, steps, busy, onNext }: WhatsNewPageProps) {
  const [full, setFull] = useState(false)
  const computer = useSettingsStore((s) => s.settings.localMachineName)
  const oldName = oldNameFor(seen)
  return (
    <>
      <WhatsNewLook
        oldLine={oldName ? isNow(oldName) : undefined}
        sub={oldName ? SAME_APP : undefined}
        picks={picksFor(road, seen)}
        mac={window.electronPlatform === 'darwin'}
        platform={window.electronPlatform}
        computer={computer.trim() || undefined}
        windowControls={<WindowControls />}
        dots={{ at: step, of: steps }}
        main={{ word: steps > 1 ? CONTINUE : OPEN_SESSIONS, onPress: onNext, busy }}
        onFullList={() => setFull(true)}
      />
      {full && <FullListDialog list={fullListFor({ road, seen, current })} onClose={() => setFull(false)} />}
    </>
  )
}
