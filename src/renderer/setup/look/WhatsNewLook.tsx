// Page 1 after an update, "What's new", as a view (2.1.3-beta.45, the approved drawing): at the left the old name's line, the brand label, one sentence
// and the lines of what is new; at the right the picture of the app, with the chosen line's part lifted. Resting the pointer on a line, moving the keys to
// it or pressing it chooses it; nothing chooses for the person. Plain values in, calls out.
import React, { useEffect, useRef, useState } from 'react'
import { APP_NAME } from '../../../shared/app-name'
import { FULL_LIST_LINK, WHATS_NEW, type Pick, type PickId } from '../update-words'
import { AppPicture } from './AppPicture'
import { LookFrame, useLockup, type FootButton } from './LookFrame'

/** How long the pointer rests on a line before it is chosen: a pointer that only passes over chooses nothing. */
export const REST_MS = 120

export interface WhatsNewLookProps {
  /** The line over the brand label ("AI Code Conductor is now"); left out for a person who already had the new name. */
  oldLine?: string
  /** The sentence under the label. `warn`: it says something went wrong. */
  sub?: { text: string; warn?: boolean }
  /** A second, quiet sentence (nothing is lost). */
  safe?: string
  /** The lines of what is new, the first one chosen. */
  picks: readonly Pick[]
  /** The line chosen at first; the first one when left out. */
  first?: PickId
  mac?: boolean
  /** This computer's name as the picture shows it. */
  computer?: string
  windowControls?: React.ReactNode
  dots?: { at: number; of: number }
  /** The way on: Continue, Open my sessions, or Finish the update. */
  main: FootButton & { busy?: boolean }
  onBack?: () => void
  onFullList: () => void
  onPick?: (id: PickId) => void
}

export function WhatsNewLook(p: WhatsNewLookProps) {
  const [on, setOn] = useState<PickId>(p.first ?? p.picks[0]?.id ?? 'needs')
  const lockup = useLockup()
  const aim = useRef<ReturnType<typeof setTimeout> | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const still = (): void => { if (aim.current) { clearTimeout(aim.current); aim.current = null } }
  useEffect(() => still, [])
  const pick = (id: PickId): void => { still(); if (id !== on) { setOn(id); p.onPick?.(id) } }
  const chosen = p.picks.find((x) => x.id === on) ?? p.picks[0]
  const step = (e: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const all = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
    const to = all[all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]
    if (to) { e.preventDefault(); to.focus() }
  }
  return (
    <LookFrame page="new" mac={p.mac} windowControls={p.windowControls} onBack={p.onBack} dots={p.dots} main={p.main}>
      <div className="lk-p2">
        <div className="lk-p2-inner lk-xw lk-wn" data-testid="look-whats-new">
          <div className="lk-wn-side">
            <h1 className="lk-wn-h" id="look-new-h" tabIndex={-1} data-testid="look-new-heading">
              {p.oldLine && <span className="lk-wn-old" data-testid="look-old-name">{p.oldLine}</span>}
              <img className="lk-wn-lock" alt={APP_NAME} src={lockup} />
            </h1>
            {p.sub && <p className={`lk-wn-sub${p.sub.warn ? ' lk-why' : ''}`} role={p.sub.warn ? 'status' : undefined} data-testid="look-new-sub">{p.sub.text}</p>}
            {p.safe && <p className="lk-wn-safe" role="status" data-testid="look-new-safe">{p.safe}</p>}
            <h2 className="lk-wn-lab" id="look-new-changes">{WHATS_NEW}</h2>
            <div ref={list} className="lk-wn-list" role="group" aria-labelledby="look-new-changes" data-few={p.picks.length <= 3 ? '' : undefined}>
              {p.picks.map((x) => (
                <button
                  key={x.id} type="button" className="lk-wn-item" aria-pressed={x.id === on} data-pick={x.id}
                  onPointerEnter={() => { still(); aim.current = setTimeout(() => pick(x.id), REST_MS) }} onPointerLeave={still}
                  onFocus={() => pick(x.id)} onClick={() => pick(x.id)} onKeyDown={step} data-testid={`look-pick-${x.id}`}
                >
                  <b>{x.title}</b><span>{x.words}</span>
                </button>
              ))}
            </div>
            <div className="lk-wn-more"><button type="button" className="lk-quiet" onClick={p.onFullList} data-testid="look-full-list">{FULL_LIST_LINK}</button></div>
          </div>
          <div className="lk-wn-stage">
            {chosen && <AppPicture on={chosen.id} say={chosen.say} mac={p.mac} computer={p.computer} />}
          </div>
        </div>
      </div>
    </LookFrame>
  )
}
