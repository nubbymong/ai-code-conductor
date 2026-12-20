// The five groups under More (2.1.3-beta.39; the approved mockup's group
// tray): Permissions, Secrets, Startup, Session behaviour and Organise. Each
// is a fold whose row says what is set in one line (summaries.ts) and opens to
// its rows; a group with no row for the harness and the place is not drawn.
// Every row's value and refusal is the old dialog's, carried; the help hints
// are hover titles on their rows (hints.ts), never a line on the editor. A
// group whose rows hold a refusal says its state on its own line, so it is
// found with the group shut.
import React, { useEffect, useId, useRef, useState } from 'react'
import { AddButton, ArgChip, InlineAdd, MoreRow, NativeSelect, Switch } from '../ui/DialogFormParts'
import { getRendererProvider } from '../../providers/core'
import { useConfigStore } from '../../stores/configStore'
import { generateId } from '../../utils/id'
import { MULTI_SPAWN_MAX_COUNT, MULTI_SPAWN_MIN_COUNT, resolveMultiSpawnCount } from '../../utils/multiSpawn'
import { machineLabel } from '../../utils/hostAccounts'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import { GROUP_NAMES, groupOf, type GroupId } from './places'
import { copiesShown, keepsPassword, keepsSudo, persistent, type Draft, type Problem } from './draft'
import { argChips, joinChips } from './args'
import { DOT, type LinePart } from './summaries'
import { HINTS } from './hints'
import { Pill, toneOf } from './Pill'
import { slug } from './notes'

export interface GroupsProps {
  d: Draft
  update: (f: (d: Draft) => Draft) => void
  /** The rows this harness draws here (places.ts rowsFor). */
  rows: ReadonlySet<string>
  groups: readonly GroupId[]
  lines: Readonly<Record<GroupId, readonly LinePart[]>>
  problems: readonly Problem[]
  /** The machine the config is on, when it is an added one. */
  machine: RemoteMachineView | undefined
  /** The target as a name, for a machine that is not added. */
  target: string
  /** An edit with a change not saved yet: the doors that leave the editor are held. */
  held: boolean
  onOpenMachine: (did: string | undefined) => void
  /** What the draft says that does not hold Save (notes.ts): a preset that turns prompts off, the warnings of the accepted arguments. */
  notes: readonly Problem[]
  /** What one chip of the arguments says of itself (its refusal, or its warnings), alone; none when it is plain. */
  chipNote: (chip: string) => string | undefined
  /** A value typed here is for a config that has not been saved yet. */
  isNew: boolean
  /** Why a Terminal config on a machine cannot choose Persistent now; undefined when it can. */
  persistentReason: string | undefined
  /** This save writes a sudo password (draft.ts savesSudo): a stored one is Saved only then, else Not needed. */
  sudoSaved: boolean
}

const WIN_NOTE = HINTS.secretArgWindows

/** The hover of a stored secret row that says Not needed: what Save does with it. */
const DROPPED_TITLE = 'Save removes the saved password'

/** One group line: its parts between dots, each part its own piece of text, the user's own text marked as data. */
function Line({ parts }: { parts: readonly LinePart[] }) {
  return (
    <>
      {parts.map((part, i) => (
        <React.Fragment key={i}>
          {i > 0 && DOT}
          {part.map((piece, j) => (typeof piece === 'string' ? <React.Fragment key={j}>{piece}</React.Fragment> : <span key={j} data-user-text>{piece.user}</span>))}
        </React.Fragment>
      ))}
    </>
  )
}

/** A secret row's words and buttons: Saved or Next start; Add, Change, Remove; an input while one is typed. `used` is the row's token, for the one that stands in a command. */
function SecretRow({ name, uxId, stored, typed, onTyped, onRemove, problem, canAdd = true, title, used, isNew, dropped = false }: {
  name: string
  uxId: string
  stored: boolean
  typed: string
  onTyped: (v: string) => void
  onRemove: () => void
  problem?: Problem
  canAdd?: boolean
  title?: string
  used?: { token: string; missing: boolean; hint: string }
  /** A value typed on a config that is not saved yet is New: it has no start to wait for. */
  isNew: boolean
  /** Save will remove the stored value: nothing needs it now. The row says Not needed, offers no Change and takes no typing. */
  dropped?: boolean
}) {
  const [typing, setTyping] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const why = useId()
  const open = !dropped && (typing || !!typed)
  const state = dropped ? 'Not needed' : typed ? (isNew ? 'New' : 'Next start') : stored ? 'Saved' : null
  // The cursor goes into the input from a press of Add or Change, never because the input mounted: it mounts again when
  // the row returns from Not needed, or when a typed password's row comes back, and the user is typing somewhere else then.
  useEffect(() => { if (typing) field.current?.focus() }, [typing])
  return (
    <MoreRow
      name={name}
      uxId={uxId}
      title={title}
      under={open ? (
        <input
          type="password"
          autoComplete="off"
          ref={field}
          className="cb-input"
          value={typed}
          onChange={(e) => onTyped(e.target.value)}
          aria-label={name}
          aria-invalid={problem ? true : undefined}
          data-testid={`${uxId}-input`}
        />
      ) : undefined}
    >
      <Pill problem={problem} />
      {used && (stored || typed) && (
        <>
          <span className="ce-word">used as</span>
          <span className="cb-arg" data-ux-id={`${uxId}-token`}>{used.token}</span>
          {used.missing && <Pill problem={{ row: `${uxId}-token`, word: 'No token', title: used.hint }} />}
        </>
      )}
      {state && <span className="nd-state" title={dropped ? DROPPED_TITLE : undefined} data-ux-id={`${uxId}-state`}>{state}</span>}
      {/* The hover sentence for a keyboard or screen reader: the one control left on a Not needed row, Remove, is described by it. */}
      {dropped && <span id={why} hidden>{DROPPED_TITLE}</span>}
      {!state && canAdd && <AddButton onClick={() => setTyping(true)} testId={`${uxId}-add`} uxId={`${uxId}-add`}>Add</AddButton>}
      {stored && !open && !dropped && <button type="button" className="cb-pick" onClick={() => setTyping(true)} aria-label={`Change ${name}`} data-testid={`${uxId}-change`} data-ux-id={`${uxId}-change`}>Change</button>}
      {(stored || typed) && <button type="button" className="cb-pick" onClick={() => { setTyping(false); onRemove() }} aria-label={`Remove ${name}`} aria-describedby={dropped ? why : undefined} data-testid={`${uxId}-remove`} data-ux-id={`${uxId}-remove`}>Remove</button>}
    </MoreRow>
  )
}

/** The extra arguments as chips (a flag and the words after it), with an Add that opens one line under the row. */
function ArgsRow({ d, update, problem, notes, chipNote }: { d: Draft; update: GroupsProps['update']; problem?: Problem; notes: readonly Problem[]; chipNote: GroupsProps['chipNote'] }) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const terminal = d.harness === 'terminal'
  const value = terminal ? d.termArgs : d.values[d.harness]?.extraArgs ?? ''
  const write = (next: string) => update((x) => (terminal
    ? { ...x, termArgs: next }
    : { ...x, values: { ...x.values, [x.harness]: { ...x.values[x.harness], extraArgs: next } } }))
  const list = argChips(value)
  const commit = () => {
    if (!text.trim()) return
    write(joinChips([...list, ...argChips(text)]))
    setText('')
    setAdding(false)
  }
  return (
    <MoreRow
      name="Arguments"
      uxId="startup-arguments"
      title={terminal ? HINTS.argumentsTerminal : HINTS.arguments}
      under={adding ? <InlineAdd value={text} onChange={setText} onAdd={commit} ariaLabel="Argument" inputTestId="startup-arguments-input" addTestId="startup-arguments-commit" /> : undefined}
    >
      <Pill problem={problem} />
      {!problem && notes.filter((n) => n.row === 'startup-arguments').map((n) => (
        <span key={n.word} className="nd-state" data-tone={toneOf(n)} title={n.title} data-ux-id={`state-startup-arguments-${slug(n.word)}`}>{n.word}</span>
      ))}
      {list.map((a, i) => {
        const note = chipNote(a)
        return <ArgChip key={`${a}-${i}`} text={a} title={note} tone={note ? 'danger' : undefined} removeLabel={`Remove ${a}`} onRemove={() => write(joinChips(list.filter((_, j) => j !== i)))} />
      })}
      <AddButton onClick={() => setAdding(!adding)} expanded={adding} testId="startup-arguments-add" uxId="startup-arguments-add">Add</AddButton>
    </MoreRow>
  )
}

function OrganiseRows({ d, update }: Pick<GroupsProps, 'd' | 'update'>) {
  const groups = useConfigStore((s) => s.groups)
  const sections = useConfigStore((s) => s.sections)
  const addGroup = useConfigStore((s) => s.addGroup)
  const addSection = useConfigStore((s) => s.addSection)
  const [newGroup, setNewGroup] = useState<string | null>(null)
  const [newSection, setNewSection] = useState<string | null>(null)
  return (
    <>
      <MoreRow
        name="Group"
        uxId="organise-group"
        title={HINTS.group}
        under={newGroup !== null ? (
          <InlineAdd value={newGroup} onChange={setNewGroup} ariaLabel="New group" mono={false} addLabel="Create" inputTestId="organise-group-new" addTestId="organise-group-commit"
            onAdd={() => { const name = newGroup.trim(); if (!name) return; const id = generateId(); addGroup({ id, name }); update((x) => ({ ...x, groupId: id, sectionId: undefined })); setNewGroup(null) }} />
        ) : undefined}
      >
        <NativeSelect
          value={d.groupId ?? ''}
          label="Group"
          userText
          onChange={(v) => {
            if (v === '__new__') { setNewGroup(''); return }
            setNewGroup(null)
            update((x) => ({ ...x, groupId: v || undefined, sectionId: v ? undefined : x.sectionId }))
          }}
        >
          <option value="">None</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          <option value="__new__">New group{'…'}</option>
        </NativeSelect>
      </MoreRow>
      <MoreRow
        name="Section"
        uxId="organise-section"
        disabled={!!d.groupId}
        title={d.groupId ? HINTS.sectionHeld : HINTS.section}
        under={newSection !== null && !d.groupId ? (
          <InlineAdd value={newSection} onChange={setNewSection} ariaLabel="New section" mono={false} addLabel="Create" inputTestId="organise-section-new" addTestId="organise-section-commit"
            onAdd={() => { const name = newSection.trim(); if (!name) return; const id = generateId(); addSection({ id, name }); update((x) => ({ ...x, sectionId: id })); setNewSection(null) }} />
        ) : undefined}
      >
        <NativeSelect
          value={d.groupId ? '' : (d.sectionId ?? '')}
          label="Section"
          disabled={!!d.groupId}
          userText
          onChange={(v) => {
            if (v === '__new__') { setNewSection(''); return }
            setNewSection(null)
            update((x) => ({ ...x, sectionId: v || undefined }))
          }}
        >
          <option value="">None</option>
          {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="__new__">New section{'…'}</option>
        </NativeSelect>
      </MoreRow>
    </>
  )
}

/** The refusal a group's rows hold, for its line. */
const groupProblem = (problems: readonly Problem[], g: GroupId): Problem | undefined => problems.find((p) => groupOf(p.row) === g)

export function Groups(p: GroupsProps) {
  const { d, update, rows, problems } = p
  const form = d.harness === 'terminal' ? undefined : getRendererProvider(d.harness).configForm
  const values = d.harness === 'terminal' ? undefined : d.values[d.harness]
  const prob = (row: string) => problems.find((x) => x.row === row)
  const setValue = (patch: Partial<NonNullable<typeof values>>) => update((x) => (x.harness === 'terminal' ? x : { ...x, values: { ...x.values, [x.harness]: { ...x.values[x.harness], ...patch } } }))
  const sudoNeeded = (d.runtime.type === 'container' && d.runtime.sudo) || d.postCommand.trim().length > 0
  const only = (id: string) => rows.has(id)
  const persist = persistent(d)
  const platformIsWindows = window.electronPlatform === 'win32'
  const mode = form && values ? form.permissions.find((c) => c.value === values.permission) : undefined
  const modeNote = p.notes.find((n) => n.row === 'permissions-mode')
  const tokenUsed = `${d.termCommand} ${d.termArgs}`.includes('{secret}')
  const copies = copiesShown(d)
  const setCopies = (n: number) => update((x) => ({ ...x, copies: resolveMultiSpawnCount(n) }))
  const signIn = p.machine?.signIn

  const body: Record<GroupId, React.ReactNode> = {
    permissions: (
      <>
        {only('permissions-mode') && form && values && (
          <MoreRow name="Mode" uxId="permissions-mode">
            {modeNote && <span className="nd-state" data-tone={toneOf(modeNote)} title={modeNote.title} data-ux-id="state-permissions-mode">{modeNote.word}</span>}
            <NativeSelect value={values.permission} onChange={(v) => setValue({ permission: v })} label="Mode" title={mode?.hint} testId="permissions-mode-select">
              {form.permissions.map((c) => <option key={c.value} value={c.value} title={c.hint}>{c.label}</option>)}
            </NativeSelect>
          </MoreRow>
        )}
        {only('permissions-elevated') && (
          <MoreRow name={platformIsWindows ? 'Run as administrator' : 'Run with sudo'} uxId="permissions-elevated" title={platformIsWindows ? HINTS.elevatedWindows : HINTS.elevatedUnix}>
            <Switch label={platformIsWindows ? 'Run as administrator' : 'Run with sudo'} checked={d.termElevated} onChange={(on) => update((x) => ({ ...x, termElevated: on }))} testId="terminal-elevated" />
          </MoreRow>
        )}
      </>
    ),
    secrets: (
      <>
        {only('secret-arg') && (
          <SecretRow
            name="Secret"
            uxId="secret-arg"
            title={`${HINTS.secretArg}${platformIsWindows ? WIN_NOTE : ''}`}
            stored={d.storedSecret}
            typed={d.secretArg}
            onTyped={(v) => update((x) => ({ ...x, secretArg: v }))}
            onRemove={() => update((x) => ({ ...x, secretArg: '', storedSecret: false }))}
            problem={prob('secret-arg')}
            used={{ token: '{secret}', missing: !tokenUsed, hint: HINTS.secretToken }}
            isNew={p.isNew}
          />
        )}
        {only('secret-ssh') && (keepsPassword(d) || d.sshPassword) && (
          <SecretRow
            name="SSH password"
            uxId="secret-ssh"
            stored={keepsPassword(d)}
            typed={d.sshPassword}
            canAdd={false}
            onTyped={(v) => update((x) => ({ ...x, sshPassword: v, savePassword: true }))}
            onRemove={() => update((x) => ({ ...x, sshPassword: '', storedPassword: false, savePassword: false }))}
            isNew={p.isNew}
          />
        )}
        {only('secret-sudo') && (sudoNeeded || keepsSudo(d)) && (
          <SecretRow
            name="Sudo password"
            uxId="secret-sudo"
            stored={keepsSudo(d)}
            typed={d.sudoPassword}
            onTyped={(v) => update((x) => ({ ...x, sudoPassword: v, saveSudo: true }))}
            onRemove={() => update((x) => ({ ...x, sudoPassword: '', storedSudo: false, saveSudo: false }))}
            isNew={p.isNew}
            dropped={keepsSudo(d) && !p.sudoSaved}
          />
        )}
        {only('secret-machine') && (
          <MoreRow name="Machine secrets" uxId="secret-machine">
            {signIn && <span className="ce-word" data-ux-id="secret-machine-sign">{`${signIn} sign-in`}</span>}
            <button
              type="button"
              className="cb-pick"
              disabled={p.held}
              title={p.held ? 'Save first' : undefined}
              onClick={() => p.onOpenMachine(p.machine?.did)}
              data-ux-id="secret-machine-open"
              data-user-text
            >
              {p.machine ? machineLabel(p.machine) : p.target}
            </button>
          </MoreRow>
        )}
      </>
    ),
    startup: (
      <>
        {only('startup-command') && (
          <MoreRow name="Command" uxId="startup-command" title={HINTS.command}>
            <Pill problem={prob('startup-command')} />
            <input className="cb-input cb-input--mono" value={d.termCommand} onChange={(e) => update((x) => ({ ...x, termCommand: e.target.value }))} placeholder="Shell" aria-label="Command" aria-invalid={prob('startup-command') ? true : undefined} data-user-text data-testid="terminal-command" />
          </MoreRow>
        )}
        {only('startup-arguments') && <ArgsRow d={d} update={update} problem={prob('startup-arguments')} notes={p.notes} chipNote={p.chipNote} />}
        {only('startup-after-connecting') && (
          <MoreRow name="After connecting" uxId="startup-after-connecting" title={HINTS.afterConnecting}>
            <input className="cb-input cb-input--mono" value={d.postCommand} onChange={(e) => update((x) => ({ ...x, postCommand: e.target.value }))} aria-label="After connecting, run" placeholder="Command" data-user-text data-testid="post-command" />
          </MoreRow>
        )}
      </>
    ),
    session: (
      <>
        {only('session-persistent') && (
          <MoreRow name="Persistent" uxId="session-persistent" disabled={persist.held} title={persist.blocked ? p.persistentReason : HINTS.persistent}>
            <Switch label="Persistent" checked={persist.on} disabled={persist.held} onChange={(on) => update((x) => ({ ...x, detachable: on }))} testId="session-persistent-switch" />
          </MoreRow>
        )}
        {only('session-multi-spawn') && (
          <MoreRow name="Multi spawn" uxId="session-multi-spawn" title={HINTS.multiSpawn}>
            <Switch label="Multi spawn" checked={d.multi} onChange={(on) => update((x) => ({ ...x, multi: on }))} testId="allow-multi-spawn" />
          </MoreRow>
        )}
        {only('session-copies') && d.multi && (
          <MoreRow name="Copies" uxId="session-copies">
            <span className="ce-step" role="group" aria-label="Copies">
              <button type="button" aria-label="Fewer" disabled={copies <= MULTI_SPAWN_MIN_COUNT} onClick={() => setCopies(copies - 1)} data-ux-id="session-copies-fewer" data-testid="session-copies-fewer">
                <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.5 6h7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
              </button>
              <span data-ux-id="session-copies-count" data-testid="session-copies-count">{copies}</span>
              <button type="button" aria-label="More" disabled={copies >= MULTI_SPAWN_MAX_COUNT} onClick={() => setCopies(copies + 1)} data-ux-id="session-copies-more" data-testid="session-copies-more">
                <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.5 6h7M6 2.5v7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
              </button>
            </span>
          </MoreRow>
        )}
        {only('session-logs') && values && (
          <MoreRow name="Index transcripts" uxId="session-logs" title={HINTS.logs}>
            <Switch label="Index transcripts" checked={values.logging} onChange={(on) => setValue({ logging: on })} testId="logging-enabled" />
          </MoreRow>
        )}
        {only('session-auto-memory') && values && (
          <MoreRow name="Auto memory" uxId="session-auto-memory" title={HINTS.autoMemory}>
            <Switch label="Auto memory" checked={values.autoMemory} onChange={(on) => setValue({ autoMemory: on })} testId="auto-memory" />
          </MoreRow>
        )}
        {only('session-quick-start') && (
          <MoreRow name="Quick Start" uxId="session-quick-start" title={HINTS.quickStart}>
            <Switch label="Quick Start" checked={d.pinned} onChange={(on) => update((x) => ({ ...x, pinned: on }))} testId="quick-start" />
          </MoreRow>
        )}
      </>
    ),
    organise: <OrganiseRows d={d} update={update} />,
  }

  return (
    <>
      {p.groups.map((g) => {
        // What a group's line says while it is shut: a refusal first, else what the draft says that does not hold Save.
        const state = groupProblem(problems, g) ?? p.notes.find((n) => groupOf(n.row) === g)
        return (
          <details key={g} className="ce-grp" data-ux-id={`group-${g}`}>
            <summary>
              <span className="ce-gn">{GROUP_NAMES[g]}</span>
              <span className="ce-gs"><Line parts={p.lines[g]} /></span>
              {state && <span className="nd-state" data-tone={toneOf(state)} title={state.title} data-ux-id={`group-${g}-state`}>{state.word}</span>}
              <span className="cb-exp" aria-hidden="true"><svg viewBox="0 0 12 12" focusable="false"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg></span>
            </summary>
            <div className="ce-gb">{body[g]}</div>
          </details>
        )
      })}
    </>
  )
}
