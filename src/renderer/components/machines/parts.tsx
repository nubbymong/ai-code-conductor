// The small parts the Machines page's cards and bar draw with (2.1.3-beta.32,
// lane L6; the approved mockup v3, canvas 0ea53e5e): the state dot, the
// session chips, the accounts count, the tool stamps and rows, the bar's tray
// of rows, its fold, its form rows, a reason's one line, and the toast.
//
// Text from data (a machine's or a session's name, a version, a time, a
// count) is marked `data-copy="data"`, and a reason's line `data-reason`
// ("code": one of the shared table's lines; "data": text the app cannot know
// in advance, held to one line with its whole text in the hover, but for the
// one that holds a setting's place, which wraps); a reason's whole line is
// `data-reason-line`, one per section at most. The page's own words are
// everything else (tests/unit/renderer/machines-words.test.tsx walks them).
import React, { useEffect, useRef, useState } from 'react'
import type { MachineReasonCode } from '../../../shared/machine-reason-words'
import { MACHINE_REASON_WORDS, machineReasonText, reasonDataText } from '../../../shared/machine-reason-words'
import type { MachineToolStamp } from '../../../shared/machine-tools'
import type { ProviderId } from '../../../shared/providers'
import { PROVIDER_NAMES } from '../../provider-names'
import { HarnessPill } from '../sidebar/Badges'
import type { DotTone, RunningRow } from './model'
import { toolName, toolOff, toolPips, toolRowWord } from './model'

/** The motion every change on the page eases by (the mockup's one motion
 *  spec); calm under reduced motion (styles.css drops transitions there). */
export const MOTION = '220ms cubic-bezier(0.2, 0, 0, 1)'

const DOT_STYLE: Readonly<Record<DotTone, React.CSSProperties>> = {
  green: { border: '1.5px solid var(--color-green)' },
  amber: { border: '1.5px solid var(--text-secondary)', backgroundImage: 'linear-gradient(180deg, transparent 0 50%, var(--text-secondary) 50% 100%)' },
  red: { border: '1.5px solid var(--color-red)', background: 'var(--color-red)', boxShadow: '0 0 0 2.5px color-mix(in srgb, var(--color-red) 22%, transparent)' },
  none: { border: '1.5px dashed var(--text-muted)' },
}

/** A state's dot: a ring, half, full, or dashed while not known. */
export function Dot({ tone, label, title, testId }: { tone: DotTone; label: string; title?: string; testId?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={title}
      className="inline-block w-[9px] h-[9px] rounded-full shrink-0"
      style={{ ...DOT_STYLE[tone], transition: `border-color ${MOTION}, background-color ${MOTION}` }}
      data-tone={tone}
      data-testid={testId}
    />
  )
}

/** A state's word in its tone's colour (the mockup's R2 rule, colour where it
 *  carries meaning): green, yellow or red with its dot; the secondary text's
 *  while it is not known. */
export const STATE_WORD_COLOURS: Readonly<Record<DotTone, string>> = Object.freeze({
  green: 'color-mix(in srgb, var(--color-green) 78%, var(--text-primary))',
  amber: 'var(--color-yellow)',
  red: 'var(--color-red)',
  none: 'var(--text-secondary)',
})

/** A state: its dot, then its word. */
export function StateTag({ tone, word, title, testId }: { tone: DotTone; word: string; title?: string; testId?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 shrink-0 ml-1 text-[12px] leading-5 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }} title={title} data-testid={testId}>
      <Dot tone={tone} label={word} />
      <span style={{ color: STATE_WORD_COLOURS[tone], transition: `color ${MOTION}` }} data-tone={tone} data-testid={testId ? `${testId}-word` : undefined}>{word}</span>
    </span>
  )
}

/** One chip per session, in its account's colour (muted with none): solid
 *  while a tab shows it, an outline without. */
export function SessionChips({ rows, testId }: { rows: readonly RunningRow[]; testId?: string }) {
  if (rows.length === 0) return null
  return (
    <span className="inline-flex items-center gap-[3px]" role="img" aria-label={String(rows.length)} data-testid={testId}>
      {rows.map((r) => {
        const c = r.account?.colour ?? 'var(--text-muted)'
        return (
          <i
            key={r.key}
            className="block w-2 h-2 rounded-full"
            style={r.inTab ? { background: c } : { boxShadow: `inset 0 0 0 1.5px ${c}` }}
            title={r.account ? `${r.name} ${String.fromCharCode(0xb7)} ${r.account.name}` : r.name}
            data-in-tab={r.inTab ? 'true' : 'false'}
          />
        )
      })}
    </span>
  )
}

/** The sessions pill: the running count, in the running colour. */
export function SessionsPill({ text, title, testId }: { text: string; title?: string; testId?: string }) {
  return (
    <span
      className="inline-flex items-center shrink-0 h-[18px] px-2 rounded-full text-[10px] leading-none font-semibold tracking-[.01em] whitespace-nowrap"
      style={{ color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 16%, transparent)' }}
      title={title}
      data-testid={testId}
    >
      {text}
    </span>
  )
}

/** The accounts count on a card: a button that opens the bar on its list. */
export function AccountsCount({ text, label, onClick, testId }: { text: string; label: string; onClick: () => void; testId?: string }) {
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 shrink-0 h-6 -mr-1.5 px-1.5 rounded-[6px] text-[12px] leading-4 whitespace-nowrap tabular-nums focus-ring transition-colors hover:bg-[var(--surface-overlay)] hover:text-[var(--text-primary)]"
      style={{ color: 'var(--text-secondary)' }}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); onClick() }}
      onKeyDown={(e) => e.stopPropagation()}
      data-testid={testId}
    >
      <span>{text}</span>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ color: 'var(--text-muted)' }}>
        <path d="M3.5 1.5L7 5 3.5 8.5" />
      </svg>
    </button>
  )
}

/** A tool's glyph: two windows for a VM host, a crate for a container
 *  engine, a prompt for WSL. One colour, its holder's (a stamp's sky, a bar
 *  row's muted text). */
export function ToolGlyph({ tool }: { tool: MachineToolStamp['tool'] }) {
  if (tool === 'wsl') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="1.8" y="2.5" width="12.4" height="11" rx="1.6" /><path d="M4.5 6.2l2 1.8-2 1.8M8 10h3.5" />
      </svg>
    )
  }
  if (tool === 'hyper-v' || tool === 'utm') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden>
        <rect x="5.6" y="2" width="8.4" height="8.4" rx="1.6" /><rect x="2" y="5.6" width="8.4" height="8.4" rx="1.6" style={{ fill: 'var(--glyph-bg, var(--surface-panel))' }} />
      </svg>
    )
  }
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden>
      <path d="M2 5.2L8 2.5l6 2.7v5.6L8 13.5l-6-2.7z" /><path d="M2 5.2L8 8l6-2.8M8 8v5.5" />
    </svg>
  )
}

/** A stamp's plate: a small surface raised by the marks' relief (its colour,
 *  its light and its shade). The Agent tools page's machine chips stand on it
 *  too (2.1.3-beta.38). */
export const PLATE_STYLE: Readonly<React.CSSProperties> = {
  color: 'var(--text-secondary)',
  background: 'var(--mark-figure)',
  boxShadow: '-1px -1px 0 var(--mark-light), 1px 1px 0 var(--mark-shade)',
  ['--glyph-bg' as string]: 'var(--mark-figure)',
}
/** A plate's box: 24 px high, 7 px before its glyph and 9 px after its text. */
export const PLATE_CLASS = 'inline-flex items-center gap-1.5 h-6 pl-[7px] pr-[9px] rounded-[6px] text-[12px] leading-4 whitespace-nowrap'

/** A card's tool stamps: a small plate each, raised by the marks' relief.
 *  The row keeps its height while the reading is on its way, so the stamps
 *  land without moving anything; a reading that failed reads its line.
 *  With `pending` (This computer's, read after the page: plan 3.5) the row
 *  reads that word until the reading lands, then the stamps fade in. A
 *  stamp's glyph is sky (the mockup's R2 rule), muted while its tool is not
 *  running or its machine does not answer (`down`). */
export function Stamps({ tools, failed, title, pending, down = false, testId }: { tools: readonly MachineToolStamp[] | null; failed?: MachineReasonCode | null; /** How old the reading is ("Checked yesterday"). */ title?: string; pending?: string; down?: boolean; testId?: string }) {
  return (
    <div className="flex flex-wrap gap-2 min-h-6 min-w-0" title={title} data-testid={testId} data-loaded={tools !== null || failed ? 'true' : 'false'}>
      {failed && <span className="text-[12px] leading-6" style={{ color: 'var(--text-muted)' }} data-reason="code" data-reason-line="" data-testid={testId ? `${testId}-not-read` : undefined}>{machineReasonText(failed)}</span>}
      {tools === null && !failed && pending && <span className="text-[12px] leading-6" style={{ color: 'var(--text-muted)' }} data-testid={testId ? `${testId}-reading` : undefined}>{pending}</span>}
      {tools?.filter((t) => t.installed).map((t) => (
        <span
          key={t.tool}
          className={`${PLATE_CLASS}${pending ? ' pane-fade-in' : ''}`}
          style={{ ...PLATE_STYLE, transition: `color ${MOTION}` }}
          title={toolName(t)}
          data-off={toolOff(t) ? 'true' : 'false'}
          data-testid={testId ? `${testId}-${t.tool}` : undefined}
        >
          <span className="flex" style={{ color: toolOff(t) || down ? 'var(--text-muted)' : 'var(--color-sky)', transition: `color ${MOTION}` }} data-testid={testId ? `${testId}-${t.tool}-glyph` : undefined}><ToolGlyph tool={t.tool} /></span>
          <span className="font-medium" style={{ color: toolOff(t) ? 'var(--text-muted)' : undefined }}>{toolName(t)}</span>
        </span>
      ))}
    </div>
  )
}

/** VMs and containers in the bar: a row per installed tool (glyph, name,
 *  then Not running, Not visible or its pips; the count past PIPS_MAX);
 *  `none` when the reading found none installed (a heading with nothing under
 *  it reads as broken). With `pending` (This computer's, read after the page:
 *  plan 3.5) the section reads that word until the reading lands, then its
 *  rows fade in. */
export function ToolRows({ tools, failed, none, pending, testId }: { tools: readonly MachineToolStamp[] | null; failed?: MachineReasonCode | null; none?: string; pending?: string; testId?: string }) {
  if (failed) return <p className="text-[12px] leading-5 min-h-6" style={{ color: 'var(--text-muted)' }} data-reason="code" data-reason-line="" data-testid={testId ? `${testId}-not-read` : undefined}>{machineReasonText(failed)}</p>
  if (tools === null) {
    return (
      <div className="min-h-6" data-testid={testId} data-loaded="false">
        {pending && <p className="text-[12px] leading-6" style={{ color: 'var(--text-muted)' }} data-testid={testId ? `${testId}-reading` : undefined}>{pending}</p>}
      </div>
    )
  }
  const shown = tools.filter((t) => t.installed)
  const fade = pending ? ' pane-fade-in' : ''
  if (shown.length === 0 && none) return <p className={`text-[12px] leading-5 min-h-6${fade}`} style={{ color: 'var(--text-muted)' }} data-testid={testId ? `${testId}-none` : undefined}>{none}</p>
  return (
    <div className="flex flex-col gap-1" data-testid={testId} data-loaded="true">
      {shown.map((t) => {
        const word = toolRowWord(t)
        const pips = word === null ? toolPips(t) : null
        return (
          <div key={t.tool} className={`grid grid-cols-[14px_minmax(0,1fr)_auto] gap-x-2 items-center min-h-6${fade}`} data-testid={testId ? `${testId}-${t.tool}` : undefined}>
            <span className="flex" style={{ color: 'var(--text-muted)' }}><ToolGlyph tool={t.tool} /></span>
            <span className="text-[12.5px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }}>{toolName(t)}</span>
            {word !== null && <span className="text-[12px] leading-5" style={{ color: 'var(--text-muted)' }}>{word}</span>}
            {pips !== null && (
              <span className="inline-flex items-center gap-[3px]" role="img" aria-label={`${t.runningCount ?? 0} / ${t.count ?? 0}`} data-testid={testId ? `${testId}-${t.tool}-pips` : undefined}>
                {pips.map((on, i) => (
                  <i key={i} className="block w-1.5 h-1.5 rounded-[1.5px]" style={on ? { background: 'var(--text-secondary)' } : { boxShadow: 'inset 0 0 0 1px var(--text-muted)', opacity: 0.7 }} data-on={on ? 'true' : 'false'} />
                ))}
              </span>
            )}
            {word === null && pips === null && t.counted && (
              <span className="text-[12px] leading-5 tabular-nums" style={{ color: 'var(--text-muted)' }} data-copy="data">{`${t.runningCount ?? 0} / ${t.count ?? 0}`}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** A tray of rows in the bar (the sidebar's Quick Start row): its rows on one
 *  raised surface. */
export function Tray({ label, id, testId, children }: { label: string; id?: string; testId?: string; children: React.ReactNode }) {
  return (
    <div
      role="list"
      aria-label={label}
      id={id}
      className="flex flex-col gap-px p-[3px] rounded-[9px] border"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-panel)' }}
      data-testid={testId}
    >
      {children}
    </div>
  )
}

/** One row of a tray: name first, then what it runs on, then its menu. */
export function TrayRow({ testId, children, ...rest }: { testId?: string; children: React.ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, 'className' | 'role'>) {
  return (
    <div
      role="listitem"
      className="relative flex items-center gap-[7px] min-w-0 min-h-7 pl-2 pr-0.5 rounded-[6px] transition-colors hover:bg-[color-mix(in_srgb,var(--text-primary)_8%,var(--surface-overlay))] focus-within:bg-[color-mix(in_srgb,var(--text-primary)_8%,var(--surface-overlay))]"
      data-testid={testId}
      {...rest}
    >
      {children}
    </div>
  )
}

/** A row's name: 12 px, 600, cut with an ellipsis, its whole text in the hover. */
export function RowName({ text, testId }: { text: string; testId?: string }) {
  return <span className="min-w-0 truncate text-[12px] leading-[18px] font-semibold" style={{ color: 'var(--text-primary)' }} title={text} data-copy="data" data-testid={testId}>{text}</span>
}

/** An account's colour chip. */
export function Chip({ colour, off, label, title, testId }: { colour?: string; off?: boolean; label?: string; title?: string; testId?: string }) {
  const c = colour ?? 'var(--text-muted)'
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={title}
      className="inline-block w-2 h-2 rounded-full shrink-0"
      style={off ? { boxShadow: `inset 0 0 0 1.5px ${c}` } : { background: c }}
      data-testid={testId}
    />
  )
}

/** The harness mark on the Machines page: the one shared harness pill
 *  (sidebar/Badges.tsx HarnessPill, the owner's R1 rule, every page), as the
 *  logo alone in a flat dark round pill named for a screen reader and the
 *  hover. */
export function HarnessMark({ provider }: { provider: ProviderId }) {
  return <HarnessPill harness={provider} label={PROVIDER_NAMES[provider] ?? String(provider)} mark data-testid="machines-harness" data-provider={provider} />
}

/** The in-use pill: how many sessions run on an account there. */
export function InUsePill({ n, label, title, testId }: { n: number; label: string; title?: string; testId?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={title}
      className="inline-flex items-center h-[18px] px-[7px] rounded-full text-[10px] leading-none font-semibold tabular-nums shrink-0"
      style={{ color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 16%, transparent)' }}
      data-testid={testId}
    >
      <span data-copy="data">{n}</span>
    </span>
  )
}

/** A form row of the bar: an 11 px quiet label in a 72 px track, then its value. */
export function FormRow({ label, labelTitle, htmlFor, input, wrap, testId, children }: { label: React.ReactNode; labelTitle?: string; htmlFor?: string; input?: boolean; wrap?: boolean; testId?: string; children: React.ReactNode }) {
  const Label = htmlFor ? 'label' : 'span'
  return (
    <div className={`grid grid-cols-[72px_minmax(0,1fr)] gap-x-3 items-start ${input ? 'mb-1' : ''}`} data-testid={testId}>
      <Label htmlFor={htmlFor} title={labelTitle} className={`${input ? 'pt-1.5' : 'pt-1'} text-[11px] leading-5 ${wrap ? '' : 'truncate'}`} style={{ color: 'var(--text-muted)' }}>{label}</Label>
      <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 ${input ? 'min-h-8' : 'min-h-7 py-0.5'} text-[12px] leading-5`} style={{ color: 'var(--text-secondary)' }}>
        {children}
      </div>
    </div>
  )
}

/** A reason's one line: a code's line, then the data after it, if any. The
 *  data is held to one line with an ellipsis, its whole text in the hover,
 *  unless it `wrap`s (a setting's place, read with no hover). */
export function ReasonLine({ code, data, fallback, tone = 'muted', bare = false, wrap = false, testId }: {
  code?: MachineReasonCode | null
  /** The code's line alone, where its row's name already stands beside it. */
  bare?: boolean
  wrap?: boolean
  data?: string | null
  /** Text with no code (main's sentence), drawn as data. */
  fallback?: string | null
  tone?: 'muted' | 'danger' | 'secondary'
  testId?: string
}) {
  const line = code ? (bare ? MACHINE_REASON_WORDS[code].line : machineReasonText(code)) : null
  const raw = data ?? (line === null ? fallback : null)
  const shown = raw ? reasonDataText(raw) : ''
  if (line === null && shown === '') return null
  const color = tone === 'danger' ? 'var(--status-danger)' : tone === 'secondary' ? 'var(--text-secondary)' : 'var(--text-muted)'
  return (
    <span className="flex items-center gap-1.5 min-w-0 text-[12px] leading-5" style={{ color }} data-reason-line="" data-testid={testId}>
      {line !== null && <span className="shrink-0" data-reason="code">{line}</span>}
      {shown !== '' && <span className={wrap ? 'min-w-0 break-words py-0.5' : 'min-w-0 truncate'} title={String(raw).replace(/\s+/g, ' ').trim()} data-reason="data">{shown}</span>}
    </span>
  )
}

/** One toast at a time, from the page's foot at the left (the status line's
 *  top left), over the page: role=status, so it is read out. It goes by
 *  itself after a few seconds: it fades out first, then leaves. */
export interface Toast {
  id: number
  ok: boolean
  text: string
  code?: MachineReasonCode
  data?: string
  name?: string
  /** The machine a refusal came from, when its bar is not the open one. */
  from?: string
}

export const TOAST_MS = 4000
/** How long its exit fade runs before it leaves (MOTION's 220 ms, and a little). */
export const TOAST_FADE_MS = 240

/** The page's toast, as the approved mockup v3 draws it (`.toast`; lane V2,
 *  review finding 19): one 28 px line, 12 px words at 500, a blurred
 *  overlay with the card line for its edge. */
export const TOAST_CLASS = 'flex items-center gap-2 min-w-0 h-7 pl-2.5 pr-3 rounded-[8px] border text-[12px] leading-4 font-medium whitespace-nowrap overflow-hidden backdrop-blur-[8px]'

export function PageToast({ toast, onGone, testId = 'machines-toast' }: { toast: Toast | null; onGone: () => void; testId?: string }) {
  const [shown, setShown] = useState(false)
  // When this toast first showed. A hidden page has its timers let go and set up
  // again when it is shown (PageHost): the toast then keeps the rest of its time,
  // and one that has had all of it is gone, not shown again for another four seconds.
  const since = useRef<{ id: number; at: number } | null>(null)
  useEffect(() => {
    if (!toast) { setShown(false); return }
    if (since.current?.id !== toast.id) since.current = { id: toast.id, at: Date.now() }
    const left = TOAST_MS - (Date.now() - since.current.at)
    if (left <= 0) { setShown(false); onGone(); return }
    setShown(true)
    let leave: ReturnType<typeof setTimeout> | undefined
    const fade = setTimeout(() => {
      setShown(false)
      leave = setTimeout(onGone, TOAST_FADE_MS)
    }, left)
    return () => { clearTimeout(fade); if (leave !== undefined) clearTimeout(leave) }
  }, [toast, onGone])
  return (
    <div role="status" aria-live="polite" className="pointer-events-none absolute left-3 bottom-3 z-[5] max-w-[420px]" data-testid={testId}>
      {toast && (
        <p
          key={toast.id}
          className={TOAST_CLASS}
          style={{
            background: 'color-mix(in srgb, var(--surface-overlay) 88%, transparent)',
            borderColor: 'var(--card-line)',
            boxShadow: 'var(--highlight-inset), 0 10px 22px -10px rgba(0,0,0,.7)',
            color: toast.ok ? 'var(--text-primary)' : 'var(--status-danger)',
            opacity: shown ? 1 : 0,
            transform: shown ? 'translateY(0)' : 'translateY(6px)',
            transition: `opacity ${MOTION}, transform ${MOTION}`,
          }}
          data-ok={toast.ok ? 'true' : 'false'}
        >
          {toast.from && <span className="shrink-0 max-w-[160px] truncate" data-copy="data">{toast.from}</span>}
          {toast.code || toast.data
            ? <ReasonLine code={toast.code} data={toast.data} fallback={toast.text} tone={toast.ok ? 'secondary' : 'danger'} />
            : toast.name
              ? <span className="flex gap-1 min-w-0" title={`${toast.name} ${toast.text}`}><span className="min-w-0 truncate" data-copy="data">{toast.name}</span> <span className="shrink-0">{toast.text}</span></span>
              : <span className="min-w-0 truncate" title={toast.text}>{toast.text}</span>}
        </p>
      )}
    </div>
  )
}
