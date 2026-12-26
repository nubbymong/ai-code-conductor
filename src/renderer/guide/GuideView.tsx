// The Feature Guide under its field (2.1.3-beta.45, GUIDE45): the list of
// features and the open one. What is typed leaves the features that fit, and a
// request (the field's Enter, a link from elsewhere) opens a feature at a step.
// The first time a feature is opened it plays through by itself; after that a
// step chosen plays once and rests.
import React, { useMemo, useRef, useState } from 'react'
import './guide.css'
import { Feature } from './Feature'
import { Names } from './Names'
import { useGuideKeys } from './keys'
import { useGuide, type Open } from './usePlayer'
import type { GuideTheme } from './pictures'
import { guideFind } from '../../shared/guide/search'
import { GUIDE_GROUPS, GUIDE_NAMES, type GuideName, type GuideOpens } from '../../shared/guide/types'
import { GUIDE_WALKS } from '../../shared/guide'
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

/** The features in the order the list shows them: by group, then as listed. */
const LISTED: readonly GuideName[] = GUIDE_GROUPS.flatMap((g) => GUIDE_NAMES.filter((n) => GUIDE_WALKS[n].group === g.id))

export function GuideView({ theme, query, ask, onShow, onFocusField }: GuideViewProps) {
  const active = useSurfaceOnScreen()
  const seen = useRef<Set<GuideName>>(new Set())
  const [open, setOpen] = useState<Open>(() => {
    const name = ask?.name ?? LISTED[0]
    return { name, step: ask?.step ?? 0, through: ask ? !!ask.through : true, n: 0 }
  })
  const [asked, setAsked] = useState(ask?.n ?? 0)
  if (ask && ask.n !== asked) {
    setAsked(ask.n)
    setOpen({ name: ask.name, step: ask.step, through: !!ask.through && !seen.current.has(ask.name), n: open.n + 1 })
  }
  const guide = useGuide(open, theme, active)

  const fits = useMemo(() => {
    const hits = guideFind(query)
    return hits && new Set(hits.map((h) => h.name))
  }, [query])

  const root = useRef<HTMLDivElement>(null)
  const focusName = useRef(false)
  useOnChangeLayout(() => {
    seen.current.add(open.name)
    if (focusName.current) root.current?.querySelector<HTMLElement>(`[data-testid="guide-name-${open.name}"]`)?.focus()
    focusName.current = false
  }, [open.n])

  const choose = (name: GuideName) => setOpen((was) => ({ name, step: 0, through: !seen.current.has(name), n: was.n + 1 }))
  useGuideKeys({
    step: (by) => guide.press(guide.step + by),
    feature: (by) => {
      const names = LISTED.filter((n) => !fits || fits.has(n))
      const at = names.indexOf(open.name)
      const next = names[Math.min(names.length - 1, Math.max(0, at < 0 ? 0 : at + by))]
      if (!next) return
      focusName.current = true
      if (next !== open.name) choose(next)
      else root.current?.querySelector<HTMLElement>(`[data-testid="guide-name-${next}"]`)?.focus()
    },
    toggle: guide.toggle,
    field: onFocusField,
  })

  return (
    <div ref={root} className="fg-body" data-testid="guide-view">
      <Names fits={fits} open={open.name} step={guide.step} onFeature={choose} onStep={guide.press} />
      <Feature guide={guide} active={active} onShow={() => onShow(guide.walk.button.opens)} />
    </div>
  )
}
