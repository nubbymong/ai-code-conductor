// Page 2 after an update, "Finish setting up", as a view (2.1.3-beta.45, the approved drawing): this computer at the left with its name to fill in and a
// session's header showing the name as typed, the assistants under it, and the other machines at the right, each joined to this computer by a line.
// Plain values in, calls out: no store, no bridge. Exactly one button on the page is blue: which one comes in as `blue`.
import React, { useLayoutEffect, useRef, useState } from 'react'
import { thisComputerKind } from '../../../shared/machine-kinds'
import { MAC_FILE_NAME } from '../../../shared/app-name'
import { MachineGlyph } from '../../components/MachineMark'
import { HarnessGlyph, harnessName } from '../../components/sidebar/Badges'
import { PROVIDER_NAMES } from '../../provider-names'
import SavedRowPart from '../../parts/SavedRowPart'
import SessionHeadPart from '../../parts/SessionHeadPart'
import { WaitEdge } from '../../components/ui/Waiting'
import {
  ALLOW, BLOCKED, CANCEL, COMPUTER_NAME_LABEL, DELETE, DELETED, DELETING, HELPER_LINE, LOGS_DONE, LOGS_LINE, LOGS_TITLE, MACHINE_NAME_LABEL, NAME_LINE, NAME_MAX,
  NOT_ALLOWED, OK, OPEN_SESSIONS, OPEN_SETTINGS, QUIT_REOPEN, SCREEN_LINE, SCREEN_TITLE, STOP, STOPPED, THIS_COMPUTER, TRANSCRIPTS_DONE, TRANSCRIPTS_LINE,
  TRANSCRIPTS_TITLE, deleteSize, deletingSize, savedConfig, screenHow,
} from '../update-words'
import { LookFrame } from './LookFrame'
import { HelperMark, MachineUnder, PlainMachine, ProgressLine, Tick, WaitCards, useMachineAnswer } from './MachineParts'
import { machineSays } from './machine-says'
import type { AssistantLook, Blue, MachineCalls, MachineLook, SubLook } from './types'

const isRow = (blue: Blue, id: string): boolean => typeof blue === 'object' && 'row' in blue && blue.row === id

/** One machine: its mark, its name to change, its line, its button, and the sessions that wait for it. */
function MachineCardLook({ m, calls, first, lead, blue }: { m: MachineLook; calls: MachineCalls; first: boolean; lead: boolean; blue: boolean }) {
  const says = machineSays(m, false)
  const answer = useMachineAnswer(m, calls)
  const s = m.state
  const kept = s.kind === 'done' || s.kind === 'unsupported'
  const lineId = `look-${m.id}-line`
  const note = s.kind === 'ready' ? (s.stopped ? STOPPED : first ? HELPER_LINE : '') : ''
  return (
    <div className="lk-tcard lk-mc lk-nrow" role="listitem" data-row={m.id} data-kind="machine" data-state={says.state} data-met={m.os ? '' : undefined} data-lead={lead ? '' : undefined} data-testid={`look-machine-${m.id}`}>
      <span className="lk-wire" aria-hidden="true" />
      {s.kind === 'working' && <ProgressLine className="lk-wire-run" value={m.progress ?? 0} testId="look-machine-progress" />}
      <HelperMark />
      <div className="lk-tc-head">
        <span className="lk-mmark" data-os={m.os ? '' : undefined} aria-hidden="true">{m.os ? <MachineGlyph kind={m.os} size={24} /> : <PlainMachine />}</span>
        <div className="lk-tc-t">
          {kept
            ? <div className="lk-nm" data-testid="look-machine-name-kept">{m.name}</div>
            : <input className="lk-field lk-nmf" type="text" value={m.name} maxLength={NAME_MAX} spellCheck={false} autoComplete="off" aria-label={MACHINE_NAME_LABEL} aria-describedby={lineId} onChange={(e) => calls.onName(m.id, e.target.value)} onBlur={() => { if (!m.name.trim() && m.fallback) calls.onName(m.id, m.fallback) }} data-testid="look-machine-name" />}
          <div className="lk-kind" role="status" id={lineId} data-testid="look-machine-line">{says.line}</div>
          {says.note && <div className="lk-sub-note" data-testid="look-machine-sent">{says.note}</div>}
          <MachineUnder m={m} says={says} answer={answer} calls={calls} />
        </div>
        <div className="lk-arow-act">
          {says.button && (
            <button type="button" className={`lk-act${blue && !says.busy ? ' lk-pri' : ''}${says.plain ? ' lk-plain' : ''}`} aria-disabled={says.busy || undefined} aria-describedby={lineId} onClick={says.busy ? undefined : answer.press} data-testid="look-machine-act">
              {says.button}
            </button>
          )}
          {m.canStop && <button type="button" className="lk-stopb" onClick={() => calls.onStop(m.id)} data-testid="look-machine-stop">{STOP}</button>}
          {s.kind === 'done' && <Tick testId="look-machine-done" />}
        </div>
      </div>
      {note && <div className="lk-mid-note" data-testid="look-machine-note">{note}</div>}
      <WaitCards m={m} says={says} />
    </div>
  )
}

/** One assistant: its mark and name from its own entry, who uses it, its button, and under them what a press will run and what it printed. */
function AssistantCardLook({ a, lead, blue, onPress, onStop, onWay }: { a: AssistantLook; lead: boolean; blue: boolean; onPress: () => void; onStop: () => void; onWay: (way: string) => void }) {
  const notes = a.notes ?? []
  const printed = !!a.command || !!a.lines?.length
  const busy = !!a.action?.busy
  const lineId = `look-${a.id}-line`
  const name = (PROVIDER_NAMES as Readonly<Record<string, string | undefined>>)[a.id] ?? harnessName(a.id)
  return (
    <div className="lk-tcard lk-ac lk-nrow" role="listitem" data-row={a.id} data-kind="assistant" data-state={a.done ? 'done' : busy ? 'running' : 'open'} data-lead={lead ? '' : undefined} data-testid={`look-assistant-${a.id}`}>
      <div className="lk-tc-head">
        <span className="lk-pmark" data-harness={a.id} aria-hidden="true"><HarnessGlyph harness={a.id} size={24} /></span>
        <div className="lk-tc-t">
          <div className="lk-nm" data-testid="look-assistant-name">{name}</div>
          <div className="lk-kind" role="status" id={lineId} data-testid="look-assistant-line">{a.line}</div>
        </div>
        <div className="lk-arow-act">
          {a.action && !a.done && (
            <button type="button" className={`lk-act${blue && !busy ? ' lk-pri' : ''}`} aria-disabled={busy || undefined} aria-describedby={lineId} onClick={busy ? undefined : onPress} data-testid="look-assistant-act">{a.action.word}</button>
          )}
          {busy && a.action?.stop && <button type="button" className="lk-stopb" onClick={onStop} data-testid="look-assistant-stop">{a.action.stop}</button>}
          {a.done && <Tick testId="look-assistant-done" />}
        </div>
      </div>
      <div className="lk-ac-foot">
        <div className="lk-facts"><span className="lk-ver" data-testid="look-assistant-version">{a.version ?? ''}</span><span data-testid="look-assistant-fact">{a.fact ?? ''}</span></div>
        {a.uses && <span className="lk-ac-uses"><SavedRowPart name={a.uses.name} color={a.uses.color} harness={a.id} label={savedConfig(a.uses.name)} /></span>}
      </div>
      {(notes.length > 0 || printed || !!a.ways?.length) && (
        <div className="lk-ac-more">
          {notes.map((n) => <div key={n} className="lk-sub-note" data-testid="look-assistant-note">{n}</div>)}
          {printed && (
            // A sign-in's address is one line, cut at its end: the text stays whole for selecting and copying.
            <pre className="lk-ac-out" tabIndex={-1} data-testid="look-assistant-output">
              {a.command && <><span aria-hidden="true">&gt; </span><b>{a.command}</b></>}
              {!!a.lines?.length && <span className="lk-ac-lines">{a.lines.map((l, i) => `${i === 0 && !a.command ? '' : '\n'}${l}`).join('')}</span>}
            </pre>
          )}
          {!!a.ways?.length && (
            <div className="lk-ac-ways">
              {a.ways.map((w) => <button key={w.id} type="button" className="lk-stopb" onClick={() => onWay(w.id)} data-testid={`look-assistant-way-${w.id}`}>{w.title}</button>)}
            </div>
          )}
        </div>
      )}
      {busy && (a.progress !== undefined
        ? <ProgressLine value={a.progress} testId="look-assistant-progress" />
        : <div className="lk-arow-run"><WaitEdge word={a.action!.word} lineOnly appearAfterMs={0} testId="look-assistant-wait" /></div>)}
    </div>
  )
}

/** The small rows' marks, as the drawing has them. */
const ICONS: Readonly<Record<SubLook['kind'], React.ReactNode>> = {
  transcripts: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="16" y2="17" /><line x1="8" y1="9" x2="10" y2="9" /></svg>,
  logs: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="16" y2="17" /></svg>,
  screen: <svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4.5" width="18" height="13" rx="2.2" /><path d="M8.5 21h7" /></g><circle cx="12" cy="11" r="2.7" fill="currentColor" /></svg>,
}

export interface SubCalls { onTranscriptsOk: () => void; onLogsDelete: () => void; onScreen: (step: 'allow' | 'settings' | 'reopen') => void }

/** A row under this computer's name: Transcripts, the old terminal logs (Delete asks once more, in its place), or a Mac's screen recording. */
function SubRowLook({ sub, calls }: { sub: SubLook; calls: SubCalls }) {
  const [asking, setAsking] = useState(false)
  const lineId = `look-${sub.kind}-line`
  let state = 'open', title = '', line = '', fact = '', spill = '', word: string | null = null, busy = false
  let press: () => void = () => {}
  /** Deleting, with no figure for how far: the app's own line says it runs. */
  const unmeasured = sub.kind === 'logs' && sub.state === 'deleting' && sub.progress === undefined
  if (sub.kind === 'transcripts') {
    title = TRANSCRIPTS_TITLE
    if (sub.done) { state = 'done'; line = TRANSCRIPTS_DONE } else { line = TRANSCRIPTS_LINE; word = OK; press = calls.onTranscriptsOk }
  } else if (sub.kind === 'logs') {
    title = LOGS_TITLE
    if (sub.state === 'done') { state = 'done'; line = LOGS_DONE; fact = DELETED }
    else if (sub.state === 'deleting') { state = 'deleting'; line = deletingSize(sub.size); fact = sub.size; word = DELETING; busy = true }
    else if (asking) { state = 'confirm'; line = LOGS_LINE; fact = sub.size; word = deleteSize(sub.size); press = () => { setAsking(false); calls.onLogsDelete() } }
    else { line = LOGS_LINE; fact = sub.size; word = DELETE; press = () => setAsking(true) }
  } else {
    title = SCREEN_TITLE
    if (sub.state === 'done') { state = 'done'; line = SCREEN_LINE }
    else if (sub.state === 'open') { line = SCREEN_LINE; spill = NOT_ALLOWED; word = ALLOW; press = () => calls.onScreen('allow') }
    else if (sub.state === 'blocked') { state = 'blocked'; line = SCREEN_LINE; spill = BLOCKED }
    else { state = sub.state; line = screenHow(MAC_FILE_NAME, !!sub.olderMac); spill = NOT_ALLOWED; word = sub.state === 'how' ? OPEN_SETTINGS : QUIT_REOPEN; press = () => calls.onScreen(sub.state === 'how' ? 'settings' : 'reopen') }
  }
  return (
    <div className="lk-nrow lk-sub" role="listitem" data-row={sub.kind} data-state={state} onKeyDown={(e) => { if (e.key === 'Escape' && state === 'confirm') { e.stopPropagation(); setAsking(false) } }} data-testid={`look-sub-${sub.kind}`}>
      <span className="lk-sub-ic" aria-hidden="true">{ICONS[sub.kind]}</span>
      <div className="lk-t">
        <div className="lk-nm">{title}</div>
        <div className="lk-kind" id={lineId} data-testid="look-sub-line">{line}</div>
        {fact && <div className="lk-facts"><span data-testid="look-sub-fact">{fact}</span></div>}
        {spill && <span className="lk-spill" data-testid="look-sub-state">{spill}</span>}
      </div>
      <div className="lk-arow-act">
        {word && <button type="button" className="lk-act lk-sm" aria-disabled={busy || undefined} aria-describedby={lineId} onClick={busy ? undefined : press} data-testid="look-sub-act">{word}</button>}
        {state === 'confirm' && <button type="button" className="lk-stopb" onClick={() => setAsking(false)} data-testid="look-sub-cancel">{CANCEL}</button>}
        {state === 'done' && <Tick testId="look-sub-done" />}
      </div>
      {sub.kind === 'logs' && sub.state === 'deleting' && sub.progress !== undefined && <ProgressLine value={sub.progress} testId="look-sub-progress" />}
      {unmeasured && <div className="lk-arow-run"><WaitEdge word="Deleting" lineOnly appearAfterMs={0} testId="look-sub-wait" /></div>}
    </div>
  )
}

export interface FinishLookProps {
  /** "Finish setting up", or "You're all set". */
  heading: string
  mac?: boolean
  /** This computer's system, for its mark; from `mac` where it is left out. */
  platform?: string
  windowControls?: React.ReactNode
  computer: {
    /** The name as typed so far. */
    name: string
    /** The name it has when the field is left empty. */
    own: string
    /** The name is asked for on this page. */
    askName: boolean
    /** The session whose header shows the name as typed. */
    sample?: { name: string; color: string }
    subs: readonly SubLook[]
  }
  machines: readonly MachineLook[]
  assistants: readonly AssistantLook[]
  blue: Blue
  /** The card that leads the page (its edge is lit): a row's id, or `name`. */
  lead?: string
  dots?: { at: number; of: number }
  calls: MachineCalls & SubCalls & {
    onComputerName: (name: string) => void
    onAssistant: (id: string) => void
    onAssistantStop: (id: string) => void
    /** Another way to sign in, by its id. */
    onAssistantWay: (id: string, way: string) => void
    onSetUpAll: () => void
    onOpen: () => void
    /** Left out where there is no page before. */
    onBack?: () => void
  }
}

/** More than five rows, or three machines and more: the same cards, closer (the drawing's rule). */
export function isMany(p: Pick<FinishLookProps, 'machines' | 'assistants' | 'computer'>): boolean {
  return p.machines.length > 2 || p.machines.length + p.assistants.length + (p.computer.askName ? 1 : 0) + p.computer.subs.length > 5
}

export function FinishLook(p: FinishLookProps) {
  const { computer, machines, assistants, blue, lead, calls } = p
  const inner = useRef<HTMLDivElement>(null)
  const many = isMany(p)
  const kind = thisComputerKind(undefined, p.platform ?? (p.mac ? 'darwin' : 'win32'))
  const shown = computer.name.trim() || computer.own
  const rows = [...machines.map((m) => m.id), ...assistants.map((a) => a.id), computer.askName ? 'name' : '', ...computer.subs.map((s) => s.kind)].join(' ')
  const joined = machines.map((m) => (m.state.kind === 'done' ? '1' : '0')).join('')

  // The page is placed once, from its cards at rest: a card that grows, grows downward.
  useLayoutEffect(() => {
    const nd = inner.current
    const p2 = nd?.parentElement
    if (!nd || !p2) return
    const place = (): void => {
      const z = (nd as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1
      nd.style.marginTop = ''
      nd.setAttribute('data-rest', '')
      const gap = nd.getBoundingClientRect().top - p2.getBoundingClientRect().top + p2.scrollTop - parseFloat(getComputedStyle(p2).paddingTop || '0')
      nd.removeAttribute('data-rest')
      nd.style.marginTop = `${Math.max(0, Math.min(gap, 2 * gap - 28) / z)}px`
    }
    place()
    // The app's own font can arrive after the first drawing: the page is placed again from the same rest.
    let here = true
    void document.fonts?.ready.then(() => { if (here) place() })
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    seen?.observe(p2)
    return () => { here = false; seen?.disconnect() }
  }, [rows, many])

  // The line from this computer goes down as far as the last machine, and is drawn through as far as the last one that is joined.
  useLayoutEffect(() => {
    const nd = inner.current
    const there = nd?.querySelector<HTMLElement>('.lk-sc-there')
    if (!nd || !there) return
    const cards = Array.from(there.querySelectorAll<HTMLElement>('.lk-mc'))
    const z = (nd as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1
    const down = (c: HTMLElement): number => (c.getBoundingClientRect().top - cards[0].getBoundingClientRect().top) / z
    const done = cards.filter((c) => c.dataset.state === 'done')
    there.style.setProperty('--trunk', `${cards.length > 1 ? down(cards[cards.length - 1]) : 0}px`)
    there.style.setProperty('--trunk-on', `${done.length ? down(done[done.length - 1]) : 0}px`)
  })

  return (
    <LookFrame
      page="needs" mac={p.mac} windowControls={p.windowControls} onBack={calls.onBack} dots={p.dots}
      all={typeof blue === 'object' && 'all' in blue ? { word: blue.all, onPress: calls.onSetUpAll } : undefined}
      main={{ word: OPEN_SESSIONS, onPress: calls.onOpen, second: blue !== 'open' }}
    >
      <div className="lk-p2">
        <div ref={inner} className="lk-p2-inner lk-xw lk-nd" data-many={many ? '' : undefined} data-testid="look-finish">
          <h1 className="lk-h2" id="look-finish-h" tabIndex={-1} data-testid="look-finish-heading">{p.heading}</h1>
          <div className="lk-sc" role="list" aria-labelledby="look-finish-h" data-solo={machines.length === 0 ? '' : undefined} data-any-joined={joined.includes('1') ? '' : undefined}>
            {machines.length > 0 && (
              <div className="lk-sc-there">
                {machines.map((m, i) => <MachineCardLook key={m.id} m={m} calls={calls} first={i === 0} lead={lead === m.id} blue={isRow(blue, m.id)} />)}
              </div>
            )}
            {assistants.length > 0 && (
              <div className="lk-sc-aux">
                {assistants.map((a) => <AssistantCardLook key={a.id} a={a} lead={lead === a.id} blue={isRow(blue, a.id)} onPress={() => calls.onAssistant(a.id)} onStop={() => calls.onAssistantStop(a.id)} onWay={(way) => calls.onAssistantWay(a.id, way)} />)}
              </div>
            )}
            <div className="lk-sc-here">
              <div className="lk-tcard lk-here" data-lead={lead === 'name' ? '' : undefined} data-testid="look-this-computer">
                <span className="lk-mmark" data-os="" aria-hidden="true"><MachineGlyph kind={kind} size={27} /></span>
                <b className="lk-tc-name" data-testid="look-this-computer-name">{shown}</b>
                {computer.askName && (
                  <div className="lk-nrow lk-nm-row" role="listitem" data-row="name">
                    <input
                      className="lk-field lk-nmf" type="text" value={computer.name} maxLength={NAME_MAX} spellCheck={false} autoComplete="off"
                      aria-label={COMPUTER_NAME_LABEL} aria-describedby="look-name-line"
                      onChange={(e) => calls.onComputerName(e.target.value)}
                      onBlur={() => { if (computer.name.trim() === '') calls.onComputerName(computer.own) }}
                      onKeyDown={(e) => { if (e.key === 'Enter' && blue === 'open') { e.preventDefault(); calls.onOpen() } }}
                      data-testid="look-computer-name"
                    />
                    <div className="lk-kind" id="look-name-line">{NAME_LINE}</div>
                  </div>
                )}
                <div className="lk-tc-tag">{THIS_COMPUTER}</div>
                {computer.askName && computer.sample && (
                  <div className="lk-here-ses" aria-hidden="true" data-testid="look-name-shown">
                    <div className="lk-here-strip"><SessionHeadPart name={computer.sample.name} color={computer.sample.color} where="local" machine={shown} folder="" /></div>
                  </div>
                )}
                {computer.subs.map((sub) => <SubRowLook key={sub.kind} sub={sub} calls={calls} />)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </LookFrame>
  )
}
