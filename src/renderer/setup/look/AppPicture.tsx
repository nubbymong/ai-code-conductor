// The picture of page 1 after an update (2.1.3-beta.45, the approved drawing): the app's window as it is today, large, running off the right edge of
// the page, everything stepped back but the one part the chosen line is about, which stands lifted and larger. The window is built from the app's own
// parts (src/renderer/parts and the components they stand for); the names in it are the drawing's examples (look/demo.ts). A view: no store, no bridge.
import React, { useLayoutEffect, useRef } from 'react'
import AskCardPart from '../../parts/AskCardPart'
import IconRowPart from '../../parts/IconRowPart'
import MachineCardPart from '../../parts/MachineCardPart'
import RestoringPart from '../../parts/RestoringPart'
import SessionCardPart from '../../parts/SessionCardPart'
import SessionHeadPart from '../../parts/SessionHeadPart'
import SideTopPart from '../../parts/SideTopPart'
import StatusLinePart from '../../parts/StatusLinePart'
import SwitchListPart from '../../parts/SwitchListPart'
import TabStripPart, { type TabPartItem } from '../../parts/TabStripPart'
import TitleBarPart from '../../parts/TitleBarPart'
import { cardStateLabel, harnessName } from '../../components/sidebar/Badges'
import { Chip, RowName, Tray, TrayRow } from '../../components/machines/parts'
import { MACHINES_PAGE_WORDS, machinesScopeText } from '../../components/machines/words'
import { MACHINE_ACTIONS, MACHINE_STATE_WORDS } from '../../../shared/machine-reason-words'
import { thisComputerKind } from '../../../shared/machine-kinds'
import { PAGE_TAB_META } from '../../page-tab-meta'
import type { PickId } from '../update-words'
import { ACCOUNT, CARDS, CHECKOUT_LINES, COMPUTER, EFFORT, MACHINE, MAC_COMPUTER, MAIN, MODEL, NOTES_LINES, NOTES_WORKING, OTHER, QUESTION, SAVED, SWITCH_FREE, SWITCH_USED, type DemoCard } from './demo'

type View = 'front' | 'away' | 'machines'
const viewOf = (on: PickId): View => (on === 'away' ? 'away' : on === 'machines' ? 'machines' : 'front')
/** The session each view has in front. */
const FRONT: Readonly<Record<View, string>> = { front: 'checkout', away: 'notes', machines: '' }
const RUNS_ON = { name: ACCOUNT.name, colour: ACCOUNT.color }
/** The account's name in a machine's list of sessions, as the Machines page writes it (BarParts.tsx META_STYLE). */
const ACCOUNT_WORD: React.CSSProperties = { fontFamily: "'JetBrains Mono', ui-monospace, monospace", color: 'var(--text-muted)' }
type Zoomed = HTMLElement & { currentCSSZoom?: number }
const zoomOf = (el: HTMLElement): number => (el as Zoomed).currentCSSZoom || 1

function Card({ c, current }: { c: DemoCard; current: boolean }) {
  return (
    <SessionCardPart
      name={c.name} state={c.state} conn={c.conn} machine={c.machine} harness={c.harness} color={c.color} contextPercent={c.percent} account={ACCOUNT}
      model={MODEL[c.harness]} effort={c.effort} current={current} label={`${c.name}, ${harnessName(c.harness)}, ${cardStateLabel(c.conn, c.state)}`}
    />
  )
}

function Question() {
  return (
    <span className="lk-t-ask">
      <span className="lk-tl lk-t-q">{QUESTION.ask}</span><span className="lk-tl lk-t-pick">{QUESTION.pick}</span>
      <span className="lk-tl lk-t-mut">{QUESTION.other}</span><span className="lk-tl lk-t-mut lk-t-hint">{QUESTION.hint}</span>
    </span>
  )
}

/** One session's view: its header, its conversation and its status line. */
function Shot({ c, computer, lines, children, figure, controls }: { c: DemoCard; computer: string; lines: readonly string[]; children: React.ReactNode; figure: string; controls: readonly string[] }) {
  return (
    <section className="lk-shot" data-pshot={c.id}>
      <SessionHeadPart name={c.name} color={c.color} where={c.far ? 'ssh' : 'local'} machine={c.far ? c.machine : computer} />
      <div className="lk-pane">
        <div className="lk-term">
          {lines.map((l, i) => <div key={i} className={`lk-tl${i === 0 || l.startsWith('\u203A') ? ' lk-t-mut' : ''}`}>{l}</div>)}
          {children}
        </div>
      </div>
      <div className="lk-app-strip">
        <StatusLinePart label="" account={ACCOUNT} figure={figure} contextPercent={c.percent} meters={[{ label: '5h', percent: 12 }, { label: 'Weekly', percent: 31 }]} controls={controls} />
      </div>
    </section>
  )
}

/** One lifted part: where it rises from in the picture, and how large it stands. */
function Rise({ from, at, zoom, zoomMin, fit, under, wrap, inside, keep, cls, children }: {
  from: string; at: 'tl' | 'bl' | 'above' | 'fill'; zoom?: number; zoomMin?: number; fit?: boolean; under?: boolean; wrap?: boolean; inside?: boolean; keep?: boolean; cls: string; children: React.ReactNode
}) {
  const flag = (on?: boolean): '' | undefined => (on ? '' : undefined)
  return (
    <span className="lk-rise" data-from={from} data-at={at} data-zoom={zoom} data-zoom-min={zoomMin} data-fit={flag(fit)} data-under={flag(under)} data-wrap={flag(wrap)} data-inside={flag(inside)} data-keep={flag(keep)}>
      <span className={at === 'fill' ? cls : `lk-lf-z ${cls}`}>{children}</span>
    </span>
  )
}

/** The app in the picture is drawn at its own size or larger; what is seen of it ends at the window's edge. */
function fitPicture(pic: HTMLElement, fit: HTMLElement): void {
  const h = pic.getBoundingClientRect().height
  if (!h) return
  const z = Math.max(1, Math.min(1.3, h / 582))
  fit.style.setProperty('--pz', (z / zoomOf(pic)).toFixed(4))
  fit.style.height = `${(h / z).toFixed(1)}px`
}

/** A lifted part rises from its own place in the picture and covers it, so nothing is seen twice; it never leaves what is seen of the app. A part that
 *  would lie on the part before it stands under it. (The drawing's own rule, line for line.) */
function placeLifts(pic: HTMLElement, fit: HTMLElement, on: string): void {
  pic.querySelectorAll('[data-risen], [data-risen-in]').forEach((n) => { n.removeAttribute('data-risen'); n.removeAttribute('data-risen-in') })
  const z = zoomOf(fit), f = fit.getBoundingClientRect(), p = pic.getBoundingClientRect()
  const VW = (Math.min(window.innerWidth, p.right) - f.left) / z, VH = (p.bottom - f.top) / z
  const TOP = 46, EDGE = 8
  let last: { right: number; bottom: number } | null = null
  pic.querySelectorAll<HTMLElement>(`[data-lift="${on}"] .lk-rise`).forEach((r) => {
    const inner = r.firstElementChild as HTMLElement | null
    if (!inner) return
    const at = r.dataset.at
    if (at === 'fill') {
      r.style.left = '0px'; r.style.top = '40px'; r.style.width = `${VW.toFixed(1)}px`; r.style.height = `${(VH - 40).toFixed(1)}px`
      inner.style.setProperty('--lz', '1')
      const one = inner.getBoundingClientRect()
      if (one.width && one.height) inner.style.setProperty('--lz', Math.min(1.56, (VW - 56) * z / one.width, (VH - 76) * z / one.height).toFixed(3))
      return
    }
    const src = pic.querySelector<HTMLElement>(r.dataset.from ?? '')
    if (!src) return
    const s = src.getBoundingClientRect()
    const sx = (s.left - f.left) / z, sy = (s.top - f.top) / z, sh = s.height / z
    let lz = Number(r.dataset.zoom) || 1.4
    r.style.left = '0px'; r.style.top = '0px'
    inner.style.maxWidth = ''
    if (r.hasAttribute('data-fit')) {
      inner.style.setProperty('--lz', '1')
      const w1 = r.getBoundingClientRect().width
      if (w1) lz = Math.max(Number(r.dataset.zoomMin) || 1, Math.min(lz, (VW - sx - EDGE) * z / w1))
    }
    inner.style.setProperty('--lz', lz.toFixed(3))
    if (r.hasAttribute('data-wrap')) inner.style.maxWidth = `${Math.floor((VW - sx - EDGE) / lz)}px`
    const box = r.getBoundingClientRect(), w = box.width / z, h = box.height / z
    const left = Math.max(EDGE, Math.min(sx, VW - w - EDGE))
    let top = at === 'bl' ? sy + sh - h : at === 'above' ? sy - h - 8 : sy
    if (r.hasAttribute('data-under') && last && left < last.right + EDGE) top = Math.max(top, last.bottom + EDGE)
    top = Math.max(TOP, Math.min(top, VH - h - EDGE))
    r.style.left = `${left.toFixed(1)}px`; r.style.top = `${top.toFixed(1)}px`
    last = { right: left + w, bottom: top + h }
    if (!r.hasAttribute('data-keep')) src.setAttribute(r.hasAttribute('data-inside') ? 'data-risen-in' : 'data-risen', '')
  })
}

export interface AppPictureProps {
  /** The line that is chosen: its part stands lifted. */
  on: PickId
  /** What a screen reader hears of the picture. */
  say: string
  mac?: boolean
  /** This computer's system, for its mark; from `mac` where it is left out. */
  platform?: string
  /** This computer's name as the picture shows it. */
  computer?: string
}

export function AppPicture({ on, say, mac = false, platform, computer = mac ? MAC_COMPUTER : COMPUTER }: AppPictureProps) {
  const kind = thisComputerKind(undefined, platform ?? (mac ? 'darwin' : 'win32'))
  const pic = useRef<HTMLDivElement>(null)
  const fit = useRef<HTMLDivElement>(null)
  const view = viewOf(on)
  const cards = CARDS.filter((c) => !c.only || c.only === view)
  const byId = (id: string): DemoCard => CARDS.find((c) => c.id === id) ?? CARDS[0]
  const checkout = byId('checkout'), notes = byId('notes')
  const tabs: TabPartItem[] = [
    ...cards.slice(0, view === 'away' ? 2 : 1).map((c) => ({ id: c.id, name: c.name, color: c.color, state: c.state })),
    ...(view === 'machines' ? [{ id: 'machines', name: MACHINES_PAGE_WORDS.title, page: 'machines' as const }] : []),
    ...cards.slice(view === 'away' ? 2 : 1).map((c) => ({ id: c.id, name: c.name, color: c.color, state: c.state })),
  ]
  const there = CARDS.filter((c) => c.far && !c.only)
  const here = CARDS.filter((c) => !c.far)

  useLayoutEffect(() => {
    const p = pic.current, f = fit.current
    if (!p || !f) return
    const place = (): void => { fitPicture(p, f); placeLifts(p, f, on) }
    place()
    // The app's own font can arrive after the first drawing: the lifted parts are placed again.
    let here = true
    void document.fonts?.ready.then(() => { if (here) place() })
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    seen?.observe(p)
    return () => { here = false; seen?.disconnect() }
  }, [on, mac, computer])

  return (
    <div ref={pic} className="lk-pic" role="img" aria-label={say} data-on={on} data-pv={view} data-testid="look-picture">
      <div ref={fit} className="lk-pic-fit" aria-hidden="true" inert>
        <div className="lk-pic-app">
          <TitleBarPart mac={mac} />
          <div className="lk-app-row">
            <div className="side lk-side flex flex-col border-r border-surface0 shrink-0 select-none relative" data-search="">
              <IconRowPart lit={view === 'machines' ? 'machines' : undefined} />
              <SideTopPart saved={SAVED} running={cards.length} shown="running" />
              <div className="lk-pdiv" />
              <div className="lk-slist">
                {cards.map((c) => <span key={c.id} className="lk-pc" data-pc={c.id}><Card c={c} current={FRONT[view] === c.id} /></span>)}
              </div>
              <AskCardPart />
            </div>
            <div className="lk-main">
              <TabStripPart tabs={tabs} open={FRONT[view] || view} />
              {view === 'front' && (
                <Shot c={checkout} computer={computer} lines={CHECKOUT_LINES} figure="380k / 1.0m" controls={[MODEL[checkout.harness], EFFORT.high, 'Compact', 'Restart']}><Question /></Shot>
              )}
              {view === 'away' && (
                <Shot c={notes} computer={computer} lines={NOTES_LINES} figure="240k / 1.0m" controls={['Default', MODEL[OTHER], EFFORT.medium, 'Compact', 'Restart']}>
                  <div className="lk-tl lk-t-work">{NOTES_WORKING}</div>
                </Shot>
              )}
              {view === 'machines' && (
                <section className="lk-mpage" data-pshot="machines">
                  <div className="lk-mp-head"><span className="lk-mp-ico">{PAGE_TAB_META.machines?.icon}</span><b>{MACHINES_PAGE_WORDS.title}</b><span className="lk-mp-ctx">{machinesScopeText(2, here.length + there.length)}</span></div>
                  <div className="lk-mp-list">
                    <MachineCardPart name={MACHINES_PAGE_WORDS.thisComputer} kind={kind} account={RUNS_ON} accounts={1} tone="green" word={MACHINE_STATE_WORDS.ready} facts={mac ? ['macOS 26', 'arm64'] : kind === 'linux' ? ['Ubuntu 24.04', 'x86-64'] : ['Windows 11', 'x64']} sessions={here.map((c) => c.name)} />
                    <div className="lk-mp-sec"><b>{MACHINES_PAGE_WORDS.otherMachines}</b><span className="lk-mp-add"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M6 2.5v7M2.5 6h7" /></svg>{MACHINE_ACTIONS.addMachine}</span></div>
                    <div className="lk-mp-grid">
                      <span data-mc="build"><MachineCardPart name={MACHINE} kind="linux" account={RUNS_ON} accounts={1} tone="green" word={MACHINE_STATE_WORDS.reachable} facts={['Ubuntu 24.04', 'x86-64']} sessions={there.map((c) => c.name)} /></span>
                    </div>
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      <span className="lk-pic-dim" aria-hidden="true" />
      <span className="lk-lift" data-lift="needs" data-up={on === 'needs' ? '' : undefined} aria-hidden="true">
        <Rise from='[data-pc="checkout"]' at="tl" zoom={1.42} cls="lk-lf-card"><Card c={checkout} current /></Rise>
        <Rise from='[data-pshot="checkout"] .lk-t-ask' at="tl" zoom={1.26} under wrap cls="lk-lf-ask"><Question /></Rise>
      </span>
      <span className="lk-lift" data-lift="machines" data-up={on === 'machines' ? '' : undefined} aria-hidden="true">
        <Rise from='[data-mc="build"]' at="tl" zoom={1.5} zoomMin={1.2} fit cls="lk-lf-mach">
          <MachineCardPart name={MACHINE} kind="linux" tone="green" word={MACHINE_STATE_WORDS.reachable} facts={['Ubuntu 24.04', 'x86-64']} sessions={there.map((c) => c.name)} account={RUNS_ON} accounts={1}>
            <Tray label={MACHINE}>
              {there.map((c) => <TrayRow key={c.id}><i className="lk-lf-bar" style={{ background: c.color }} /><RowName text={c.name} /><span className="flex items-center gap-[5px] min-w-0 ml-auto overflow-hidden whitespace-nowrap"><Chip colour={ACCOUNT.color} /><span className="min-w-0 truncate text-[10px] leading-[14px]" style={ACCOUNT_WORD}>{ACCOUNT.name}</span></span></TrayRow>)}
            </Tray>
          </MachineCardPart>
        </Rise>
      </span>
      <span className="lk-lift" data-lift="away" data-up={on === 'away' ? '' : undefined} aria-hidden="true">
        <Rise from='[data-pc="notes"]' at="tl" zoom={1.42} cls="lk-lf-card"><Card c={notes} current /></Rise>
        <Rise from='[data-pshot="notes"] [data-strip]' at="bl" zoom={1.36} zoomMin={1.12} fit inside cls="lk-lf-strip">
          <StatusLinePart label="" account={ACCOUNT} figure="" contextPercent={notes.percent} meters={[]} controls={[MODEL[OTHER], EFFORT.medium]} />
        </Rise>
      </span>
      <span className="lk-lift" data-lift="switch" data-up={on === 'switch' ? '' : undefined} aria-hidden="true">
        <Rise from='[data-pshot="checkout"] [data-strip] > span' at="above" zoom={1.4} zoomMin={1.1} fit keep cls="lk-lf-switch"><SwitchListPart free={SWITCH_FREE} used={SWITCH_USED} /></Rise>
      </span>
      <span className="lk-lift" data-lift="back" data-up={on === 'back' ? '' : undefined} aria-hidden="true">
        <Rise from="window" at="fill" cls="lk-lf-cover">
          <RestoringPart chips={[...here, ...there].map((c) => ({ name: c.name, machine: c.far ? c.machine : MACHINES_PAGE_WORDS.thisComputer, color: c.color, provider: MAIN }))} width="100%" />
        </Rise>
      </span>
      <span className="lk-lift" data-lift="here" data-up={on === 'here' ? '' : undefined} aria-hidden="true">
        <Rise from='[data-pshot="checkout"] [data-testid="session-head-part"]' at="tl" zoom={1.7} inside cls="lk-lf-head"><SessionHeadPart name={checkout.name} color={checkout.color} where="local" machine={computer} /></Rise>
      </span>
      </div>
    </div>
  )
}
