// The clock of the Feature Guide (2.1.3-beta.45, GUIDE45): the open feature's
// pictures and steps as lines of times (player.ts), and the playing of them. It
// runs while the page is shown and not otherwise; with less motion nothing
// plays. What changes with the page's own values is settled while it is drawn,
// not in an effect, so a page shown again keeps what it held.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { GUIDE_WALKS } from '../../shared/guide'
import type { GuideName } from '../../shared/guide/types'
import { loadPack, type GuideTheme } from './pictures'
import { compileSteps, openStep, pressStep, tick, togglePlay, type GuidePack, type PlayState, type StepPlan } from './player'
import type { Stage as Size } from './view'

const LESS = '(prefers-reduced-motion: reduce)'

const media = () => window.matchMedia?.(LESS)
const onMedia = (changed: () => void) => {
  const m = media()
  m?.addEventListener?.('change', changed)
  return () => m?.removeEventListener?.('change', changed)
}
const asksLess = () => !!media()?.matches

/** Whether the system asks for less motion, as it is now. */
export const useCalm = (): boolean => useSyncExternalStore(onMedia, asksLess, () => false)

/** What to open: a feature, the step to start on, and whether it plays through by itself. `n` counts the opens. */
export interface Open { name: GuideName; step: number; through: boolean; n: number }

interface Held { n: number; plans: readonly StepPlan[] | null; active: boolean; state: PlayState | null }

const rest = (plans: readonly StepPlan[], step: number): PlayState => openStep(plans, step, { through: false, calm: true })

/** The same moment on lines of times made again (a window of another size, another theme). */
function refit(state: PlayState, old: readonly StepPlan[], plans: readonly StepPlan[]): PlayState {
  const step = Math.min(state.step, plans.length - 1)
  const rested = !state.playing && state.t >= old[state.step].h0
  return { ...state, step, t: rested ? plans[step].h0 : Math.min(state.t, plans[step].end) }
}

export function usePlayer(plans: readonly StepPlan[] | null, { active, calm, open }: { active: boolean; calm: boolean; open: { step: number; through: boolean; n: number } }) {
  const [held, setHeld] = useState<Held>(() => ({ n: open.n, plans: null, active, state: null }))
  let now = held
  if (now.n !== open.n) now = { n: open.n, plans: null, active, state: null }
  if (plans && now.plans !== plans) {
    now = { ...now, plans, state: now.state && now.plans ? refit(now.state, now.plans, plans) : openStep(plans, open.step, { through: open.through, calm }) }
  }
  // A page left stands still, at rest on the step it was at.
  if (now.active !== active) now = { ...now, active, state: !active && now.state && now.plans ? rest(now.plans, now.state.step) : now.state }
  if (now !== held) setHeld(now)

  // The clock runs only while there is a picture to move: not while another
  // theme's pictures are still coming.
  const playing = active && !!plans && !!now.state?.playing
  useEffect(() => {
    if (!playing) return
    let last: number | null = null
    let frame = requestAnimationFrame(function run(at: number) {
      const dt = last === null ? 0 : at - last
      last = at
      setHeld((h) => (h.state && h.plans ? { ...h, state: tick(h.plans, h.state, dt, calm) } : h))
      frame = requestAnimationFrame(run)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing, calm])

  const press = useCallback((step: number) => setHeld((h) => (h.plans ? { ...h, state: pressStep(h.plans, step, calm) } : h)), [calm])
  const toggle = useCallback(() => setHeld((h) => (h.plans && h.state ? { ...h, state: togglePlay(h.plans, h.state, calm) } : h)), [calm])
  return { state: now.state, press, toggle }
}

/** The pack of the open feature in the app's theme; `missing` where this build has none. */
function usePack(name: GuideName, theme: GuideTheme): { pack: GuidePack | null; missing: boolean } {
  const key = `${name} ${theme}`
  const steps = GUIDE_WALKS[name].steps.length
  const [loaded, setLoaded] = useState<{ key: string; pack: GuidePack | null } | null>(null)
  useEffect(() => {
    let live = true
    void loadPack(name, theme, steps).then((pack) => { if (live) setLoaded({ key: `${name} ${theme}`, pack }) })
    return () => { live = false }
  }, [name, theme, steps])
  const mine = loaded?.key === key ? loaded : null
  return { pack: mine?.pack ?? null, missing: steps === 0 || (!!mine && !mine.pack) }
}

/** The open feature: its walk, its pictures, the step shown and what moves it. */
export function useGuide(open: Open, theme: GuideTheme, active: boolean) {
  const walk = GUIDE_WALKS[open.name]
  const calm = useCalm()
  const { pack, missing } = usePack(open.name, theme)
  const [size, setSize] = useState<Size | null>(null)
  const onSize = useCallback((next: Size) => setSize((was) => (was && was.w === next.w && was.h === next.h ? was : next)), [])
  const plans = useMemo(
    () => (pack && size && pack.steps.length > 0 ? compileSteps(pack.steps, walk.steps, pack.views, size, pack.window) : null),
    [pack, size, walk],
  )
  // A step chosen is kept here too: a build without pictures shows its words.
  const [picked, setPicked] = useState<{ n: number; step: number } | null>(null)
  const chosen = picked?.n === open.n ? picked.step : open.step
  const player = usePlayer(plans, { active, calm, open: { step: chosen, through: open.through, n: open.n } })
  const last = Math.max(0, walk.steps.length - 1)
  // The player's own step where it has one (it keeps it while pictures come), and the one chosen where it has none.
  const step = Math.min(last, Math.max(0, player.state ? player.state.step : chosen))
  const { press: playStep } = player
  const press = useCallback((next: number) => {
    const to = Math.min(last, Math.max(0, next))
    setPicked({ n: open.n, step: to })
    playStep(to)
  }, [last, open.n, playStep])
  return { walk, pack, plans, missing, size, onSize, calm, state: player.state, step, press, toggle: player.toggle }
}
export type Guide = ReturnType<typeof useGuide>
