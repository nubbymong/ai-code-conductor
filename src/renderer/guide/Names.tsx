// The Feature Guide's list (2.2.0): eight topics, always in view, one of them
// unfolded with its guides and, under the open guide, its steps. Typing leaves
// the guides that fit, under their topics' names. The open topic's guides and
// the found list go by the wheel, with a chevron above and below while there
// is more (the sidebar's own, ListEdges), and keep the open guide and step in
// view. Rows move when one is pressed: a row that comes to stand under a still
// pointer is not lit, and the second press of a double press does not open it.
import React, { useRef, useState } from 'react'
import { ListEdges } from '../components/sidebar/ListEdges'
import { GroupTwisty } from '../components/sidebar/GroupHead'
import { GUIDE_TOPICS, type GuideName, type GuideTopicId, type Walk } from '../../shared/guide/types'
import { GUIDE_WALKS, guideRowName, guideTopicOf } from '../../shared/guide'
import { useAskConductorBlocked } from '../lib/askConductorGate'
import { useOnChangeLayout } from '../stores/paneOcclusionStore'

export const NOTHING_FITS = 'Nothing here answers that.'
export const PRESS_ENTER = 'Press Enter to ask.'

export interface NamesProps {
  /** The guides that fit what is typed; null: the topics. */
  fits: ReadonlySet<GuideName> | null
  open: GuideName
  /** The step shown of the open guide, from 0. */
  step: number
  /** The unfolded topic, or null with all of them folded. */
  unfolded: GuideTopicId | null
  onTopic: (id: GuideTopicId) => void
  onFeature: (name: GuideName) => void
  onStep: (step: number) => void
}

function Row({ name, open, onFeature }: { name: GuideName; open: GuideName; onFeature: NamesProps['onFeature'] }) {
  return (
    <button type="button" className="fg-nm focus-ring" data-testid={`guide-name-${name}`} data-ux-id={`guide-name-${name}`} aria-current={name === open ? 'true' : undefined} onClick={() => onFeature(name)}>
      {guideRowName(name)}
    </button>
  )
}

/** The unfolded topic's guides, with the steps under the open one; they go by the wheel inside the topic. */
function TopicGuides({ topic, open, step, onFeature, onStep }: { topic: (typeof GUIDE_TOPICS)[number] } & Pick<NamesProps, 'open' | 'step' | 'onFeature' | 'onStep'>) {
  const list = useRef<HTMLDivElement>(null)
  useOnChangeLayout(() => {
    const box = list.current
    const shown = box?.querySelector<HTMLElement>('[aria-current="step"]') ?? box?.querySelector<HTMLElement>('[aria-current="true"]')
    shown?.scrollIntoView?.({ block: 'nearest' })
  }, [open, step])
  const walk: Walk = GUIDE_WALKS[open]
  return (
    <>
      <div ref={list} className="slist fg-gl" role="group" aria-label={topic.name} data-testid="guide-list" data-ux-id="guide-list">
        {topic.guides.map((name) => (
          <React.Fragment key={name}>
            <Row name={name} open={open} onFeature={onFeature} />
            {name === open && (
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
        ))}
      </div>
      <ListEdges listRef={list} card=".fg-nm" />
    </>
  )
}

export function Names({ fits, open, step, unfolded, ...asks }: NamesProps) {
  const box = useRef<HTMLDivElement>(null)
  const canAsk = !useAskConductorBlocked()
  const here = guideTopicOf(open)

  // What is found starts at its top, and so do the topics when they come back.
  const found = fits && [...fits].join(' ')
  useOnChangeLayout(() => { if (box.current) box.current.scrollTop = 0 }, [found])
  useOnChangeLayout(() => {
    if (fits) box.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [open])

  // A press moves rows under a pointer that has not moved. While the row there is not the one pressed, the list
  // lights nothing and the second press of a double press is not taken. The press is noted on its way down and
  // counted with what the row asks for: the count's effect then finds the rows where they moved to.
  const pressed = useRef<{ id: string; x: number; y: number } | null>(null)
  const [presses, setPresses] = useState(0)
  const resting = useRef<{ x: number; y: number } | null>(null)
  const [still, setStill] = useState(false)
  useOnChangeLayout(() => {
    const press = pressed.current
    pressed.current = null
    if (!press) return
    const row = box.current?.querySelector(`[data-ux-id="${press.id}"]`)?.getBoundingClientRect()
    if (row && press.y >= row.top - 1 && press.y <= row.bottom + 1) return
    resting.current = { x: press.x, y: press.y }
    setStill(true)
  }, [presses])
  const counted = <A,>(ask: (what: A) => void) => (what: A) => {
    ask(what)
    if (pressed.current) setPresses((n) => n + 1)
  }
  const onTopic = counted(asks.onTopic)
  const onFeature = counted(asks.onFeature)
  const onStep = counted(asks.onStep)
  const stir = () => {
    resting.current = null
    setStill(false)
  }

  return (
    <nav className="ledges fg-names-box" aria-label="Features">
      <div
        ref={box}
        className={fits ? 'slist fg-names' : 'fg-names'}
        data-testid="guide-names"
        data-ux-id={fits ? 'guide-results' : 'guide-topics'}
        data-still={still ? '1' : undefined}
        // Seen on the way down, before the row's own press: the box itself is pressed by nothing.
        onClickCapture={(e) => {
          if (resting.current && e.detail > 1) {
            e.stopPropagation()
            return
          }
          // A key's press has no count and moves no pointer.
          const row = e.detail ? (e.target as Element).closest<HTMLElement>('button[data-ux-id]') : null
          if (!row) return
          stir()
          pressed.current = { id: row.dataset.uxId!, x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          const at = resting.current
          if (at && (Math.abs(e.clientX - at.x) > 1.5 || Math.abs(e.clientY - at.y) > 1.5)) stir()
        }}
        onWheel={() => { if (resting.current) stir() }}
      >
        {!fits && GUIDE_TOPICS.map((topic) => {
          const shown = topic.id === unfolded
          return (
            <div key={topic.id} className="fg-tp" data-open={shown ? '1' : '0'}>
              <button type="button" className="fg-th focus-ring" data-testid={`guide-topic-${topic.id}`} data-ux-id={`guide-group-${topic.id}`} aria-expanded={shown} data-here={topic.id === here ? '1' : '0'} onClick={() => onTopic(topic.id)}>
                <span className="fg-tw"><GroupTwisty /></span>
                <span>{topic.name}</span>
              </button>
              {shown && <TopicGuides topic={topic} open={open} step={step} onFeature={onFeature} onStep={onStep} />}
            </div>
          )
        })}
        {fits && GUIDE_TOPICS.map((topic) => {
          const names = topic.guides.filter((n) => fits.has(n))
          if (names.length === 0) return null
          return (
            <div key={`found-${topic.id}`} className="fg-tp fg-rs" role="group" aria-label={topic.name}>
              <div className="fg-rh" data-ux-id={`guide-group-${topic.id}`}>{topic.name}</div>
              <div className="fg-gl">
                {names.map((name) => <Row key={name} name={name} open={open} onFeature={onFeature} />)}
              </div>
            </div>
          )
        })}
        {fits?.size === 0 && <p className="fg-none" data-testid="guide-no-match">{NOTHING_FITS}</p>}
        {fits?.size === 0 && canAsk && <p className="fg-none" data-testid="guide-ask-hint">{PRESS_ENTER}</p>}
      </div>
      {fits && <ListEdges listRef={box} card=".fg-nm" />}
    </nav>
  )
}
