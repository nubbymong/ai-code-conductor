// Page 1 of "after an update" (2.1.3-beta.45, the approved drawing): the app's new name to a person who had it under
// another, a few lines beside one large picture of the app, and the way to the full list. One page, one button on.
import React, { useEffect, useRef, useState } from 'react'
import lockupDark from '../assets/ai-dev-conductor-lockup-dark.png'
import lockupLight from '../assets/ai-dev-conductor-lockup-light.png'
import { APP_NAME } from '../../shared/app-name'
import { useResolvedTheme } from '../hooks/useThemeController'
import { FullListDialog, fullListFor } from './FullListDialog'
import { SetupPage } from './SetupPage'
import { UpdatePicture } from './UpdatePicture'
import { CONTINUE, FULL_LIST_LINK, OPEN_SESSIONS, SAME_APP, WHATS_NEW, oldNameFor, picksFor, type PickId } from './update-words'
import type { Road } from './update-due'
import './update.css'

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
  const picks = picksFor(road, seen)
  const [lit, setLit] = useState<PickId | undefined>(picks[0]?.id)
  const [full, setFull] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const theme = useResolvedTheme()
  const oldName = oldNameFor(seen)
  useEffect(() => { headingRef.current?.focus() }, [])
  return (
    <>
      <SetupPage id="new" heading={WHATS_NEW} headless focusRef={headingRef} step={step} steps={steps} wide
        nextWord={steps > 1 ? CONTINUE : OPEN_SESSIONS} busy={busy} onNext={onNext}>
        <div className="up-new" data-testid="update-new">
          <div className="up-side-col">
            <h1 ref={headingRef} className="up-h" id="setup-h-new" tabIndex={-1} data-testid="setup-heading">
              {oldName && <span className="up-old" data-testid="update-old-name">{oldName} is now</span>}
              <img className="up-lock" alt={APP_NAME} src={theme === 'light' ? lockupLight : lockupDark} />
            </h1>
            {oldName && <p className="up-sub">{SAME_APP}</p>}
            {picks.length > 0 && <h2 className="up-lab" id="up-changes">{WHATS_NEW}</h2>}
            <div className="up-picks" role="group" aria-labelledby="up-changes" data-testid="update-picks">
              {picks.map((p) => (
                <button key={p.id} type="button" className="up-pick" aria-pressed={lit === p.id} data-testid={`update-pick-${p.id}`}
                  onClick={() => setLit(p.id)} onMouseEnter={() => setLit(p.id)} onFocus={() => setLit(p.id)}>
                  <b>{p.title}</b><span>{p.words}</span>
                </button>
              ))}
            </div>
            <div className="up-more">
              <button type="button" className="setup-quiet" data-testid="update-full-list" onClick={() => setFull(true)}>{FULL_LIST_LINK}</button>
            </div>
          </div>
          <UpdatePicture pick={picks.find((p) => p.id === lit)} />
        </div>
      </SetupPage>
      {full && <FullListDialog list={fullListFor({ road, seen, current })} onClose={() => setFull(false)} />}
    </>
  )
}
