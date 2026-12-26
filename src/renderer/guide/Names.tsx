// The Feature Guide's list (2.1.3-beta.45, GUIDE45): the 32 features in four
// groups, and under the open one its steps. Typing leaves the features that
// fit. The list goes by the wheel, with a chevron above and below while there
// is more (the sidebar's own, ListEdges), and keeps the open feature and step
// in view.
import React, { useRef } from 'react'
import { ListEdges } from '../components/sidebar/ListEdges'
import { GUIDE_GROUPS, GUIDE_NAMES, type GuideName, type Walk } from '../../shared/guide/types'
import { GUIDE_WALKS } from '../../shared/guide'
import { useOnChangeLayout } from '../stores/paneOcclusionStore'

export const NOTHING_FITS = 'Nothing here answers that.'

export interface NamesProps {
  /** The features that fit what is typed; null: all of them. */
  fits: ReadonlySet<GuideName> | null
  open: GuideName
  /** The step shown of the open feature, from 0. */
  step: number
  onFeature: (name: GuideName) => void
  onStep: (step: number) => void
}

export function Names({ fits, open, step, onFeature, onStep }: NamesProps) {
  const list = useRef<HTMLDivElement>(null)
  useOnChangeLayout(() => {
    const box = list.current
    const shown = box?.querySelector<HTMLElement>('[aria-current="step"]') ?? box?.querySelector<HTMLElement>('[aria-current="true"]')
    shown?.scrollIntoView?.({ block: 'nearest' })
  }, [open, step])

  const listed = GUIDE_NAMES.filter((n) => !fits || fits.has(n))
  return (
    <nav className="ledges fg-names-box" aria-label="Features">
      <div ref={list} className="slist fg-names" data-testid="guide-names">
        {GUIDE_GROUPS.map((group) => {
          const names = listed.filter((n) => GUIDE_WALKS[n].group === group.id)
          if (names.length === 0) return null
          return (
            <div key={group.id} role="group" aria-label={group.name}>
              <div className="fg-grp" data-ux-id={`guide-group-${group.id}`}>{group.name}</div>
              {names.map((name) => {
                const walk: Walk = GUIDE_WALKS[name]
                const current = name === open
                return (
                  <React.Fragment key={name}>
                    <button type="button" className="fg-nm focus-ring" data-testid={`guide-name-${name}`} data-ux-id={`guide-name-${name}`} aria-current={current ? 'true' : undefined} onClick={() => onFeature(name)}>
                      {walk.name}
                    </button>
                    {current && walk.steps.length > 0 && (
                      <ol className="fg-steps" data-ux-id="guide-steps">
                        {walk.steps.map((s, i) => (
                          <li key={i}>
                            <button type="button" className="fg-st focus-ring" data-testid={`guide-step-${name}-${i + 1}`} data-ux-id={`guide-step-${name}-${i + 1}`} aria-current={i === step ? 'step' : undefined} onClick={() => onStep(i)}>
                              <i>{i + 1}</i><span>{s.title}</span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}
                  </React.Fragment>
                )
              })}
            </div>
          )
        })}
        {listed.length === 0 && <p className="fg-none" data-testid="guide-no-match">{NOTHING_FITS}</p>}
      </div>
      <ListEdges listRef={list} card=".fg-nm" />
    </nav>
  )
}
