// The Feature Guide under its field (2.1.3-beta.45, GUIDE45): the list of
// features by topic and the open one. What is typed leaves the features that
// fit, and a request (the field's Enter, a link from elsewhere) opens a feature
// at a step. A guide chosen unfolds its topic. The first time a feature is
// opened it plays through by itself; after that a step chosen plays once and
// rests.
import React, { useMemo, useRef, useState } from 'react'
import './guide.css'
import { Feature } from './Feature'
import { Names } from './Names'
import { useGuideKeys } from './keys'
import { useGuide, type Open } from './usePlayer'
import type { GuideTheme } from './pictures'
import { guideListed } from '../../shared/guide/search'
import { GUIDE_NAMES, GUIDE_TOPICS, type GuideName, type GuideOpens, type GuideTopicId } from '../../shared/guide/types'
import { guideTopicOf } from '../../shared/guide'
import { useOnChangeLayout, useSurfaceOnScreen } from '../stores/paneOcclusionStore'

/** A feature to open, at a step; `n` counts the asks. With `through`, a first
 *  visit plays through (a link from elsewhere; a question's step plays once). */
export interface GuideAsk { name: GuideName; step: number; n: number; through?: boolean }

export interface GuideViewProps {
  theme: GuideTheme
  /** What the field holds. */
  query: string
  ask?: GuideAsk | null
  onShow: (opens: GuideOpens) => void
  onFocusField: () => void
}

export function GuideView({ theme, query, ask, onShow, onFocusField }: GuideViewProps) {
  const active = useSurfaceOnScreen()
  const seen = useRef<Set<GuideName>>(new Set())
  const [open, setOpen] = useState<Open>(() => {
    const name = ask?.name ?? GUIDE_NAMES[0]
    return { name, step: ask?.step ?? 0, through: ask ? !!ask.through : true, n: 0 }
  })
  const [unfolded, setUnfolded] = useState<GuideTopicId | null>(() => guideTopicOf(open.name))
  const [asked, setAsked] = useState(ask?.n ?? 0)
  const newAsk = ask && ask.n !== asked ? ask : null
  if (newAsk) {
    setAsked(newAsk.n)
    setOpen({ name: newAsk.name, step: newAsk.step, through: !!newAsk.through && !seen.current.has(newAsk.name), n: open.n + 1 })
    setUnfolded(guideTopicOf(newAsk.name))
  }
  const guide = useGuide(open, theme, active)

  const fits = useMemo(() => guideListed(query), [query])

  // The topics coming back after a search hold the open guide unfolded.
  const searching = fits !== null
  const [wasSearching, setWasSearching] = useState(searching)
  if (searching !== wasSearching) {
    setWasSearching(searching)
    if (!searching) setUnfolded(guideTopicOf(newAsk?.name ?? open.name))
  }

  const root = useRef<HTMLDivElement>(null)
  const focusName = useRef(false)
  /** Counts the asks to focus the open guide's row where it stays the open one. */
  const [refocus, setRefocus] = useState(0)
  useOnChangeLayout(() => { seen.current.add(open.name) }, [open.n])
  useOnChangeLayout(() => {
    if (focusName.current) root.current?.querySelector<HTMLElement>(`[data-testid="guide-name-${open.name}"]`)?.focus()
    focusName.current = false
  }, [open.n, refocus])

  const choose = (name: GuideName) => {
    setOpen((was) => ({ name, step: 0, through: !seen.current.has(name), n: was.n + 1 }))
    setUnfolded(guideTopicOf(name))
  }
  // The open topic folds; a folded one unfolds, with its first guide where the open guide is not already its own.
  const pressTopic = (id: GuideTopicId) => {
    if (unfolded === id) setUnfolded(null)
    else if (guideTopicOf(open.name) === id) setUnfolded(id)
    else choose(GUIDE_TOPICS.find((t) => t.id === id)!.guides[0])
  }
  useGuideKeys({
    step: (by) => guide.press(guide.step + by),
    feature: (by) => {
      const names = GUIDE_NAMES.filter((n) => !fits || fits.has(n))
      const at = names.indexOf(open.name)
      const next = names[Math.min(names.length - 1, Math.max(0, at < 0 ? 0 : at + by))]
      if (!next) return
      focusName.current = true
      if (next !== open.name) choose(next)
      else {
        setUnfolded(guideTopicOf(next))
        setRefocus((n) => n + 1)
      }
    },
    toggle: guide.toggle,
    field: onFocusField,
  })

  return (
    <div ref={root} className="fg-body" data-testid="guide-view">
      <Names fits={fits} open={open.name} step={guide.step} unfolded={unfolded} onTopic={pressTopic} onFeature={choose} onStep={guide.press} />
      <Feature guide={guide} active={active} onShow={() => onShow(guide.walk.button.opens)} />
    </div>
  )
}
