// The Memory page v2's tree (2.1.3-beta.34, lane MB; the approved "Memory
// page" mockup v2, canvas fd965bf6): a card for each machine, its global
// rules, one row for each project memory folder, and an opened project's
// files. memory-tree.ts decides what is shown; this draws it. Open, Reveal and
// Delete act on This computer only, through main (memory:open,
// memory:reveal, memory:delete, each checking the path again there); Copy
// path on every machine.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MachineMark } from '../MachineMark'
import { HarnessPill } from '../sidebar/Badges'
import { UsagePie } from '../accounts/UsagePie'
import { MEMORY_INDEX_BYTE_LIMIT, MEMORY_INDEX_LINE_LIMIT, type MemoryMachineRead, type MemoryProject } from '../../../shared/memory-map'
import {
  CONFIRM_MS, COPIED_MS, FOUND_FIRST, MEMORY_WORDS as W, NOTES_FIRST, NOTES_STEP, PROJECTS_FIRST,
  clockText, countText, fileRows, fillOf, mayDelete, notesOn, plural, projectOrder, searchMachine, sessionsByProject, shareText, sizeText, usedBy,
  type FileRow, type MachineFound, type TreeAccount, type TreeMachine, type TreeSession,
} from './memory-tree'

/** The pie beside a project's MEMORY.md, in pixels. */
export const INDEX_PIE_PX = 18

const NONE_OPENED: ReadonlyMap<string, boolean> = new Map()

export interface MemoryTreeProps {
  machines: readonly TreeMachine[]
  sessions: readonly TreeSession[]
  query: string
  /** Brings a session's tab forward. */
  onGoToSession: (id: string) => void
  /** This computer's reading again, after a Delete. */
  onDeleted: () => void
}

function Chev() {
  return (
    <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <path d="M3.5 1.5L7 5 3.5 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Chip({ account }: { account: TreeAccount }) {
  return <span className="mt-chip" role="img" aria-label={account.name} title={account.name} style={{ '--id': account.colour } as React.CSSProperties} data-testid="memory-account" />
}

/** A word that stands in for its button's own for a moment (Copied, Failed). */
function useFlash(): [string | null, (word: string) => void] {
  const [word, setWord] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // Its timer is let go when the page is hidden (PageHost): the word ends then too.
  useEffect(() => () => { clearTimeout(timer.current); setWord(null) }, [])
  const flash = useCallback((w: string) => {
    clearTimeout(timer.current)
    setWord(w)
    timer.current = setTimeout(() => setWord(null), COPIED_MS)
  }, [])
  return [word, flash]
}

function Act({ word, onPress, testId }: { word: string; onPress: () => Promise<string | null> | string | null; testId: string }) {
  const [shown, flash] = useFlash()
  return (
    <button
      type="button"
      className="mt-a"
      data-done={shown ? '' : undefined}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation()
        void Promise.resolve(onPress()).then((w) => { if (w) flash(w) }, () => flash(W.failed))
      }}
    >{shown ?? word}</button>
  )
}

/** Delete: a first press arms it (Confirm, for CONFIRM_MS); the second
 *  deletes. Leaving it disarms it. */
function DeleteAct({ onDelete, testId }: { onDelete: () => Promise<boolean>; testId: string }) {
  const [armed, setArmed] = useState(false)
  const [shown, flash] = useFlash()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // Its timer is let go when the page is hidden (PageHost): it is disarmed then too.
  useEffect(() => () => { clearTimeout(timer.current); setArmed(false) }, [])
  const disarm = () => { clearTimeout(timer.current); setArmed(false) }
  return (
    <button
      type="button"
      className="mt-a mt-a--danger"
      data-armed={armed ? '' : undefined}
      data-testid={testId}
      onBlur={disarm}
      onClick={(e) => {
        e.stopPropagation()
        if (!armed) {
          setArmed(true)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setArmed(false), CONFIRM_MS)
          return
        }
        disarm()
        void onDelete().then((ok) => { if (!ok) flash(W.failed) }, () => flash(W.failed))
      }}
    >{shown ?? (armed ? W.confirm : W.del)}</button>
  )
}

interface ActsOwn { path: string; open?: boolean; reveal?: boolean; onDelete?: () => Promise<boolean>; on?: boolean; onLight?: () => void; testId: string }

function Acts({ path, open, reveal, onDelete, on, onLight, testId }: ActsOwn) {
  const api = window.electronAPI?.memory
  const call = async (fn: ((p: string) => Promise<boolean>) | undefined): Promise<string | null> => {
    onLight?.()
    if (!fn) return W.failed
    return (await fn(path)) ? null : W.failed
  }
  const copy = async (): Promise<string | null> => {
    await navigator.clipboard.writeText(path)
    return W.copied
  }
  return (
    <span className="mt-acts" data-on={on ? '' : undefined} data-testid={`${testId}-actions`}>
      {open && <Act word={W.open} testId={`${testId}-open`} onPress={() => call(api?.open)} />}
      {reveal && <Act word={W.reveal} testId={`${testId}-reveal`} onPress={() => call(api?.reveal)} />}
      <Act word={W.copyPath} testId={`${testId}-copy`} onPress={copy} />
      {onDelete && <DeleteAct testId={`${testId}-delete`} onDelete={onDelete} />}
    </span>
  )
}

function IndexMeter({ p, testId }: { p: MemoryProject; testId: string }) {
  const f = fillOf(p)
  if (!f || !p.index) return <span className="mt-mem" data-testid={testId}><span className="mt-none">{W.none}</span></span>
  const text = `${p.index.lines} / ${MEMORY_INDEX_LINE_LIMIT} lines · ${(p.index.bytes / 1024).toFixed(1)} / 25 KB`
  return (
    <span className="mt-mem" title={text} data-testid={testId} data-band={f.band}>
      <UsagePie used={f.pct} band={f.band} size={INDEX_PIE_PX} label={`MEMORY.md ${f.pct}%: ${text}`} testId={`${testId}-pie`} />
      <span className="mt-pct">{f.pct}<i>%</i></span>
      {f.word && <span className="mt-word" data-tone="red" data-testid={`${testId}-word`}>{f.word}</span>}
    </span>
  )
}

function Rules({ p }: { p: MemoryProject }) {
  if (p.gone) return <span className="mt-rules" />
  const off = p.agents?.load === 'off'
  return (
    <span className="mt-rules">
      {p.claude && <span className="mt-file">CLAUDE.md</span>}
      {p.agents && <span className="mt-file" data-off={off ? '' : undefined}>AGENTS.md</span>}
      {off && <span className="mt-word" data-tone="amber" data-testid="memory-agents-off">{W.notLoaded}</span>}
      {!p.claude && !p.agents && <span className="mt-none">{W.none}</span>}
    </span>
  )
}

/** A project with the notes this page has just deleted taken out. */
function without(p: MemoryProject, deleted: ReadonlyMap<string, number>, sep: string): MemoryProject {
  if (!p.noteList || deleted.size === 0) return p
  const gone = p.noteList.filter((n) => deleted.has(`${p.memoryDir}${sep}${n.name}`))
  if (gone.length === 0) return p
  return {
    ...p,
    noteList: p.noteList.filter((n) => !gone.includes(n)),
    notes: Math.max(0, p.notes - gone.length),
    inIndex: Math.max(0, p.inIndex - gone.filter((n) => n.inIndex).length),
    noteBytes: Math.max(0, p.noteBytes - gone.reduce((b, n) => b + n.bytes, 0)),
  }
}

interface FilesProps {
  m: TreeMachine
  read: MemoryMachineRead
  p: MemoryProject
  /** The search, as typed (trimmed). */
  query: string
  narrow: ReadonlySet<string> | null
  lit: string | null
  setLit: (path: string | null) => void
  onDelete: (path: string) => Promise<boolean>
  testId: string
}

function Files({ m, read, p, query, narrow, lit, setLit, onDelete, testId }: FilesProps) {
  const [shown, setShown] = useState(NOTES_FIRST)
  // The search whose found notes were all asked for ("N more"); another
  // search shows its first few again.
  const [allFor, setAllFor] = useState<string | null>(null)
  const foundAll = narrow !== null && allFor === query
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set())
  const rows = fileRows(read, p)
  const named = (r: FileRow) => !narrow || narrow.has(r.name.toLowerCase())
  const firstRows = rows.filter((r) => r.kind !== 'note' && r.kind !== 'folder' && named(r))
  const folders = rows.filter((r) => r.kind === 'folder' && named(r))
  const notes = rows.filter((r) => r.kind === 'note' && named(r))
  const take = narrow ? (foundAll ? notes.length : Math.min(notes.length, FOUND_FIRST)) : Math.min(notes.length, shown)
  const left = notes.length - take
  const out = p.notes - p.inIndex
  const here = m.here

  const row = (r: FileRow, i: number) => {
    const id = `${testId}-${r.kind}${r.kind === 'note' || r.kind === 'folder' ? `-${i}` : ''}`
    const light = () => setLit(r.path)
    const common = {
      className: 'mt-row mt-frow',
      'data-lit': lit === r.path ? '' : undefined,
      'data-testid': id,
      'data-path': r.path,
      onClick: light,
    }
    const name = (kind?: string) => (
      <span className="mt-fcell"><span className="mt-fname" title={r.path}>{r.name}</span>{kind && <span className="mt-kind">{kind}</span>}</span>
    )
    if (r.kind === 'rules' || r.kind === 'agents') {
      const size = r.kind === 'rules' ? p.claude! : p.agents!
      const off = r.kind === 'agents' && p.agents?.load === 'off'
      return (
        <div key={r.path} {...common}>
          {name()}
          <span className="mt-ffacts"><span>{plural(size.lines, 'line')}</span><i>{sizeText(size.bytes)}</i>{off && <span className="mt-word" data-tone="amber">{W.notLoaded}</span>}</span>
          <span className="mt-fnum" />
          <span className="mt-fstate" />
          <Acts path={r.path} open={here} reveal={here} onLight={light} testId={id} />
        </div>
      )
    }
    if (r.kind === 'index') {
      const ix = p.index!
      const red = (n: number, of: number) => (n / of >= 0.9 ? 'red' : undefined)
      return (
        <div key={r.path} {...common} data-wide="">
          {name(W.memoryIndex)}
          <span className="mt-ffacts" />
          <span className="mt-fnum" />
          <span className="mt-fstate" data-s="limit">
            <span><b data-tone={red(ix.lines, MEMORY_INDEX_LINE_LIMIT)}>{countText(ix.lines)}</b> <i>/ {MEMORY_INDEX_LINE_LIMIT} lines</i></span>
            <span><b data-tone={red(ix.bytes, MEMORY_INDEX_BYTE_LIMIT)}>{(ix.bytes / 1024).toFixed(1)}</b> <i>/ 25 KB</i></span>
          </span>
          <Acts path={r.path} open={here} reveal={here} onLight={light} testId={id} />
        </div>
      )
    }
    if (r.kind === 'folder') {
      return (
        <div key={r.path} {...common}>
          {name(sizeText(r.folder!.bytes))}
          <span className="mt-ffacts" />
          <span className="mt-fnum">{plural(r.folder!.files, 'file')}</span>
          <span className="mt-fstate" data-s="out"><span className="mt-in" aria-hidden="true" /><span>{W.notInIndex}</span></span>
          <Acts path={r.path} reveal={here} onLight={light} testId={id} />
        </div>
      )
    }
    const n = r.note!
    const del = mayDelete(m, r)
      ? async () => {
          const ok = await onDelete(r.path)
          if (ok) setLeaving((s) => new Set(s).add(r.path))
          return ok
        }
      : undefined
    return (
      <div key={r.path} {...common} data-enter={i >= NOTES_FIRST ? '' : undefined} data-leaving={leaving.has(r.path) ? '' : undefined}>
        {name()}
        <span className="mt-ffacts" />
        <span className="mt-fnum">{sizeText(n.bytes)}</span>
        <span className="mt-fstate" data-s={n.inIndex ? 'in' : 'out'}><span className="mt-in" aria-hidden="true" /><span>{n.inIndex ? W.inIndex : W.notInIndex}</span></span>
        <Acts path={r.path} open={here} reveal={here} onLight={light} onDelete={del} testId={id} />
      </div>
    )
  }

  return (
    <div className="mt-sub" data-testid={`${testId}-files`}>
      <div className="mt-row mt-frow mt-sum" data-testid={`${testId}-summary`} data-path={p.memoryDir}>
        <span className="mt-path" title={p.memoryDir}><bdi>{p.memoryDir}</bdi></span>
        <span className="mt-facts">
          {p.notes > 0
            ? <><span className="mt-fact"><b data-testid={`${testId}-in`}>{countText(p.inIndex)}</b> {W.inIndex}</span><span className="mt-fact"><b data-testid={`${testId}-out`}>{countText(out)}</b> {W.notInIndex}</span></>
            : <span className="mt-fact" data-quiet="">{W.noNotes}</span>}
        </span>
        <Acts path={p.memoryDir} reveal={here} on testId={`${testId}-summary`} />
      </div>
      {firstRows.map((r, i) => row(r, i))}
      {notes.slice(0, take).map((r, i) => row(r, i))}
      {folders.map((r, i) => row(r, i))}
      {left > 0 && (
        <div className="mt-row mt-frow mt-row--more">
          <button type="button" className="mt-more" data-testid={`${testId}-more`} onClick={() => (narrow ? setAllFor(query) : setShown((s) => s + NOTES_STEP))}>{countText(left)} {W.more}</button>
        </div>
      )}
    </div>
  )
}

interface ProjectProps {
  m: TreeMachine
  read: MemoryMachineRead
  p: MemoryProject
  running: readonly TreeSession[]
  open: boolean
  onToggle: () => void
  query: string
  narrow: ReadonlySet<string> | null
  lit: string | null
  setLit: (path: string | null) => void
  onDelete: (path: string) => Promise<boolean>
  onGoToSession: (id: string) => void
}

function Project({ m, read, p, running, open, onToggle, query, narrow, lit, setLit, onDelete, onGoToSession }: ProjectProps) {
  const testId = `memory-project-${m.id}-${p.key}`
  const drawn = useRef(false)
  if (open) drawn.current = true
  const by = usedBy(running)
  return (
    <div className="mt-proj" data-open={open ? '' : undefined} data-testid={testId}>
      <div className="mt-row mt-row--proj mt-cols" onClick={onToggle} data-testid={`memory-project-${m.id}-${p.key}-row`}>
        <button type="button" className="mt-tw" aria-expanded={open} aria-label={p.name} onClick={(e) => { e.stopPropagation(); onToggle() }}><Chev /></button>
        <span className="mt-name" title={p.path}><span>{p.name}</span>{p.gone && <span className="mt-word" data-tone="amber" data-testid={`${testId}-gone`}>{W.leftBehind}</span>}</span>
        <Rules p={p} />
        <span className="mt-num" data-testid={`${testId}-notes`}>{countText(p.notes)}</span>
        <IndexMeter p={p} testId={`${testId}-meter`} />
        <span className="mt-sess" data-testid={`${testId}-sessions`}>
          {running.map((s) => (
            <button
              key={s.id}
              type="button"
              className="mt-go"
              title={s.name}
              aria-label={s.name}
              data-testid={`memory-session-${s.id}`}
              onClick={(e) => { e.stopPropagation(); onGoToSession(s.id) }}
            >
              <HarnessPill harness={s.harness} decorative><span className="mt-go-name">{s.name}</span></HarnessPill>
            </button>
          ))}
        </span>
        <span className="mt-accts" data-testid={`${testId}-used-by`}>{by.map((a) => <Chip key={`${a.name}\u0000${a.colour}`} account={a} />)}</span>
      </div>
      <div className="mt-fold" data-open={open ? '' : undefined}>
        <div>
          {drawn.current && <Files m={m} read={read} p={p} query={query} narrow={narrow} lit={lit} setLit={setLit} onDelete={onDelete} testId={testId} />}
        </div>
      </div>
    </div>
  )
}

interface MachineProps {
  m: TreeMachine
  /** Its projects' running sessions, by key (sessionsByProject). */
  running: ReadonlyMap<string, readonly TreeSession[]>
  found: MachineFound
  /** The search, trimmed ('' for none). */
  query: string
  opened: ReadonlyMap<string, boolean>
  setOpened: (key: string, open: boolean) => void
  /** Projects opened or closed by hand during this search. */
  searchOpened: ReadonlyMap<string, boolean>
  setSearchOpened: (key: string, open: boolean) => void
  lit: string | null
  setLit: (path: string | null) => void
  deleted: ReadonlyMap<string, number>
  onDelete: (path: string) => Promise<boolean>
  onGoToSession: (id: string) => void
}

function Machine({ m, running, found, query, opened, setOpened, searchOpened, setSearchOpened, lit, setLit, deleted, onDelete, onGoToSession }: MachineProps) {
  const [open, setOpen] = useState(true)
  const [all, setAll] = useState(false)
  const read = m.read
  const testId = `memory-machine-${m.id}`
  const order = useMemo(() => (read ? projectOrder(read.projects, running) : []), [read, running])
  if (!found.shown) return null
  const notRead = !read
  const state = read
    ? <span className="mt-mstate" data-read="yes" data-testid={`${testId}-state`}><span className="mt-dot" data-rag="green" role="img" aria-label={W.read} /><span>{W.read} {clockText(read.at)}</span></span>
    : m.state === 'pending'
      ? null
      : <span className="mt-mstate" data-read="no" data-testid={`${testId}-state`}><span className="mt-dot" role="img" aria-label={W.notRead} /><span>{W.notRead}</span></span>
  const visible = query ? order.filter((p) => found.projects.has(p.key)) : all ? order : order.slice(0, PROJECTS_FIRST)
  const more = query ? 0 : order.length - visible.length
  return (
    <section className="mt-mach" data-read={notRead ? 'no' : 'yes'} aria-label={m.name} data-testid={testId}>
      <MachineMark kind={m.kind} dim={notRead} />
      <div className="mt-mhead" data-toggle={read ? '' : undefined} onClick={read ? () => setOpen((o) => !o) : undefined}>
        <div className="mt-mh">
          <div className="mt-m1">
            <h2 className="mt-mname">{m.name}</h2>
            {state}
            {read?.truncated && <span className="mt-word" data-tone="amber" title={W.partial} data-testid={`${testId}-partial`}>{W.partial}</span>}
          </div>
          <div className="mt-facts" data-testid={`${testId}-facts`}>
            {read
              ? <>
                  {!m.here && <span className="mt-fact">{W.helper}</span>}
                  <span className="mt-fact">{plural(read.projects.length, 'project')}</span>
                  <span className="mt-fact">{plural(notesOn(read), 'note')}</span>
                </>
              : m.state === 'pending'
                ? null
                : <>
                    <span className="mt-fact" data-quiet="">{m.state === 'not-connected' ? W.notConnected : W.noAnswer}</span>
                    {m.lastReadAt !== undefined && <span className="mt-fact" data-quiet="">{W.lastRead} {clockText(m.lastReadAt)}</span>}
                  </>}
          </div>
        </div>
        {read && (
          <>
            <span className="mm-sp" />
            {m.accounts.length > 0 && (
              <span className="mt-maccts">
                <span className="mt-chips" role="img" aria-label={plural(m.accounts.length, 'account')}>{m.accounts.map((a) => <Chip key={`${a.name}\u0000${a.colour}`} account={a} />)}</span>
                <span className="mt-acount" data-testid={`${testId}-accounts`}>{plural(m.accounts.length, 'account')}</span>
              </span>
            )}
            <button type="button" className="mt-tw" aria-expanded={open} aria-label={m.name} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }}><Chev /></button>
          </>
        )}
      </div>
      {read && (
        <div className="mt-fold" data-open={open ? '' : undefined}>
          <div>
            <div className="mt-kids">
              {found.global && (
                <div className="mt-row mt-row--global mt-cols" data-testid={`${testId}-global`} data-path={read.globalPath}>
                  <span />
                  <span className="mt-name" title={read.globalPath}><span>{W.globalRules}</span></span>
                  <span className="mt-rules">
                    {read.global
                      ? <><span className="mt-file">CLAUDE.md</span><span className="mt-size">{sizeText(read.global.bytes)}</span></>
                      : <span className="mt-none">{W.none}</span>}
                  </span>
                  <span />
                  {read.global ? <Acts path={read.globalPath} open={m.here} reveal={m.here} testId={`${testId}-global`} /> : <span />}
                  <span className="mt-share" data-testid={`${testId}-share`}>{shareText(m.accounts.length)}</span>
                </div>
              )}
              {visible.map((p0) => {
                const p = without(p0, deleted, read.sep)
                const k = `${m.id}\u0000${p.key}`
                const narrow = found.projects.get(p.key) ?? null
                // Found by a file in it: open, as the mockup's search opens
                // it, unless opened or closed by hand during this search.
                const byFile = query !== '' && narrow !== null
                const isOpen = byFile ? (searchOpened.get(k) ?? true) : (opened.get(k) ?? false)
                return (
                  <Project
                    key={p.key}
                    m={m}
                    read={read}
                    p={p}
                    running={running.get(p.key) ?? []}
                    open={isOpen}
                    onToggle={() => (byFile ? setSearchOpened(k, !isOpen) : setOpened(k, !isOpen))}
                    query={query}
                    narrow={query ? narrow : null}
                    lit={lit}
                    setLit={setLit}
                    onDelete={onDelete}
                    onGoToSession={onGoToSession}
                  />
                )
              })}
              {more > 0 && (
                <div className="mt-row mt-cols mt-row--more">
                  <span />
                  <button type="button" className="mt-more" data-testid={`${testId}-more`} onClick={() => setAll(true)}>{more} {W.more}</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

export function MemoryTree({ machines, sessions, query, onGoToSession, onDeleted }: MemoryTreeProps) {
  const [opened, setOpenedMap] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [lit, setLit] = useState<string | null>(null)
  // Each note deleted here, with when its Delete was done.
  const [deleted, setDeleted] = useState<ReadonlyMap<string, number>>(new Map())
  const here = machines.find((m) => m.here)
  const hereAt = here?.read?.at
  // A reading of This computer that began after a Delete has that note out
  // already; one that began before it (still running then) may list it yet,
  // so the note stays out until a later reading lands.
  useEffect(() => {
    if (hereAt === undefined) return
    setDeleted((was) => {
      const keep = new Map([...was].filter(([, t]) => t > hereAt))
      return keep.size === was.size ? was : keep
    })
  }, [hereAt])
  // First paint: the first project of This computer open, so its files show.
  const first = useRef(false)
  useEffect(() => {
    if (first.current || !here?.read) return
    first.current = true
    const running = sessionsByProject(here.read, here.id, sessions)
    const top = projectOrder(here.read.projects, running)[0]
    if (top) setOpenedMap((was) => (was.size ? was : new Map([[`${here.id}\u0000${top.key}`, true]])))
  }, [here, sessions])

  const setOpened = useCallback((k: string, on: boolean) => setOpenedMap((was) => new Map(was).set(k, on)), [])
  const q = query.trim()
  const [bySearch, setBySearch] = useState<{ q: string; opened: ReadonlyMap<string, boolean> }>({ q: '', opened: new Map() })
  const searchOpened = bySearch.q === q ? bySearch.opened : NONE_OPENED
  const setSearchOpened = useCallback((k: string, on: boolean) => setBySearch((was) => ({ q, opened: new Map(was.q === q ? was.opened : []).set(k, on) })), [q])
  const onDelete = useCallback(async (path: string): Promise<boolean> => {
    const api = window.electronAPI?.memory
    if (!api) return false
    try {
      await api.delete(path)
    } catch {
      return false
    }
    const at = Date.now()
    setTimeout(() => {
      setDeleted((s) => new Map(s).set(path, at))
      onDeleted()
    }, 240)
    return true
  }, [onDeleted])

  // Each machine's running sessions by project, once for the search and the rows.
  const running = useMemo(() => machines.map((m) => (m.read ? sessionsByProject(m.read, m.id, sessions) : new Map<string, TreeSession[]>())), [machines, sessions])
  const found = machines.map((m, i) => searchMachine(m, q, running[i]))
  const any = found.some((f) => f.shown)
  return (
    <div className="mt" data-testid="memory-tree">
      {any && (
        <div className="mt-head mt-cols">
          <span data-col="lead" />
          {(['project', 'rules', 'notes', 'memory', 'sessions', 'accounts'] as const).map((c, i) => <span key={c} data-col={c}>{W.columns[i]}</span>)}
        </div>
      )}
      {machines.map((m, i) => (
        <Machine
          key={m.id}
          m={m}
          running={running[i]}
          found={found[i]}
          query={q}
          opened={opened}
          setOpened={setOpened}
          searchOpened={searchOpened}
          setSearchOpened={setSearchOpened}
          lit={lit}
          setLit={setLit}
          deleted={deleted}
          onDelete={onDelete}
          onGoToSession={onGoToSession}
        />
      ))}
      {!any && <p className="mt-empty" role="status" data-testid="memory-no-match">{W.noMatch}</p>}
    </div>
  )
}
