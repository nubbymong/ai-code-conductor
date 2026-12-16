// The five groups under More (2.1.3-beta.39; the approved mockup's group
// tray): Permissions, Secrets, Startup, Session behaviour and Organise. Each
// is a fold whose row says what is set in one line (summaries.ts) and opens to
// its rows; a group with no row for the harness and the place is not drawn.
// Every row's value and refusal is the old dialog's, carried; the help hints
// are hover titles, never a line on the editor.
import React, { useState } from 'react'
import { AddButton, ArgChip, Caret, InlineAdd, MoreRow, Switch } from '../ui/DialogFormParts'
import { getRendererProvider } from '../../providers/core'
import { useConfigStore } from '../../stores/configStore'
import { useFirstHarnessOff, PERSISTENT_HELD_REASON } from '../../hooks/useLaunchConfig'
import { generateId } from '../../utils/id'
import { stepMultiSpawnCount } from '../../utils/multiSpawn'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import { GROUP_NAMES, type GroupId } from './places'
import { copiesShown, type Draft, type Problem } from './draft'
import { Pill } from './MachineField'

export interface GroupsProps {
  d: Draft
  update: (f: (d: Draft) => Draft) => void
  /** The rows this harness draws here (places.ts rowsFor). */
  rows: ReadonlySet<string>
  groups: readonly GroupId[]
  lines: Readonly<Record<GroupId, string>>
  problems: readonly Problem[]
  /** The machine the config is on, when it is an added one. */
  machine: RemoteMachineView | undefined
  /** The target as a name, for a machine that is not added. */
  target: string
  dirty: boolean
  onOpenMachine: (did: string | undefined) => void
  /** Warnings of the accepted arguments, by the harness's own rule. */
  warnings: readonly string[]
}

const tokens = (s: string): string[] => s.split(/\s+/).filter(Boolean)

/** A secret row's words and buttons: Saved or Next start; Add, Change, Remove; an input while one is typed. */
function SecretRow({ name, uxId, stored, typed, onTyped, onRemove, problem, keep, canAdd = true }: {
  name: string
  uxId: string
  stored: boolean
  typed: string
  onTyped: (v: string) => void
  onRemove: () => void
  problem?: Problem
  keep?: { on: boolean; onChange: (on: boolean) => void }
  canAdd?: boolean
}) {
  const [typing, setTyping] = useState(false)
  const state = typed ? 'Next start' : stored ? 'Saved' : null
  return (
    <MoreRow
      name={name}
      uxId={uxId}
      under={(typing || typed) ? (
        <input
          type="password"
          autoComplete="off"
          autoFocus
          className="cb-input"
          value={typed}
          onChange={(e) => onTyped(e.target.value)}
          aria-label={name}
          aria-invalid={problem ? true : undefined}
          data-testid={`${uxId}-input`}
        />
      ) : undefined}
    >
      <Pill problem={problem} tone="danger" />
      {state && <span className="ce-word">{state}</span>}
      {typed && keep && <Switch label="Save" checked={keep.on} onChange={keep.onChange} testId={`${uxId}-keep`} uxId={`${uxId}-keep`} title="Save password" />}
      {!state && canAdd && <AddButton onClick={() => setTyping(true)} testId={`${uxId}-add`} uxId={`${uxId}-add`}>Add</AddButton>}
      {(stored || typed) && <button type="button" className="cb-pick" onClick={() => setTyping(true)} data-testid={`${uxId}-change`} data-ux-id={`${uxId}-change`}>Change</button>}
      {(stored || typed) && <button type="button" className="cb-pick" onClick={() => { setTyping(false); onRemove() }} data-testid={`${uxId}-remove`} data-ux-id={`${uxId}-remove`}>Remove</button>}
    </MoreRow>
  )
}

/** The extra arguments as chips, with an Add that opens one line under the row. */
function ArgsRow({ d, update, problem, warnings }: { d: Draft; update: GroupsProps['update']; problem?: Problem; warnings: readonly string[] }) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const terminal = d.harness === 'terminal'
  const value = terminal ? d.termArgs : d.values[d.harness]?.extraArgs ?? ''
  const write = (next: string) => update((x) => (terminal
    ? { ...x, termArgs: next }
    : { ...x, values: { ...x.values, [x.harness]: { ...x.values[x.harness], extraArgs: next } } }))
  const list = tokens(value)
  const commit = () => {
    if (!text.trim()) return
    write([...list, ...tokens(text)].join(' '))
    setText('')
    setAdding(false)
  }
  return (
    <MoreRow
      name="Arguments"
      uxId="startup-arguments"
      under={adding ? <InlineAdd value={text} onChange={setText} onAdd={commit} ariaLabel="Argument" inputTestId="startup-arguments-input" addTestId="startup-arguments-commit" /> : undefined}
    >
      <Pill problem={problem} tone="danger" />
      {list.map((a, i) => (
        <ArgChip key={`${a}-${i}`} text={a} title={warnings.join(' ') || undefined} tone={problem ? 'danger' : warnings.length ? 'warn' : undefined} removeLabel={`Remove ${a}`} onRemove={() => write(list.filter((_, j) => j !== i).join(' '))} />
      ))}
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
        under={newGroup !== null ? (
          <InlineAdd value={newGroup} onChange={setNewGroup} ariaLabel="New group" mono={false} inputTestId="organise-group-new" addTestId="organise-group-commit"
            onAdd={() => { const name = newGroup.trim(); if (!name) return; const id = generateId(); addGroup({ id, name }); update((x) => ({ ...x, groupId: id, sectionId: undefined })); setNewGroup(null) }} />
        ) : undefined}
      >
        <span className="ce-selwrap">
          <select
            className="cb-input ce-sel"
            value={d.groupId ?? ''}
            aria-label="Group"
            data-user-text
            onChange={(e) => {
              const v = e.target.value
              if (v === '__new__') { setNewGroup(''); return }
              setNewGroup(null)
              update((x) => ({ ...x, groupId: v || undefined, sectionId: v ? undefined : x.sectionId }))
            }}
          >
            <option value="">None</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            <option value="__new__">New group{'…'}</option>
          </select>
          <Caret />
        </span>
      </MoreRow>
      <MoreRow
        name="Section"
        uxId="organise-section"
        disabled={!!d.groupId}
        title={d.groupId ? 'The group’s own section' : undefined}
        under={newSection !== null && !d.groupId ? (
          <InlineAdd value={newSection} onChange={setNewSection} ariaLabel="New section" mono={false} inputTestId="organise-section-new" addTestId="organise-section-commit"
            onAdd={() => { const name = newSection.trim(); if (!name) return; const id = generateId(); addSection({ id, name }); update((x) => ({ ...x, sectionId: id })); setNewSection(null) }} />
        ) : undefined}
      >
        <span className="ce-selwrap">
          <select
            className="cb-input ce-sel"
            value={d.groupId ? '' : (d.sectionId ?? '')}
            disabled={!!d.groupId}
            aria-label="Section"
            data-user-text
            onChange={(e) => {
              const v = e.target.value
              if (v === '__new__') { setNewSection(''); return }
              setNewSection(null)
              update((x) => ({ ...x, sectionId: v || undefined }))
            }}
          >
            <option value="">None</option>
            {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="__new__">New section{'…'}</option>
          </select>
          <Caret />
        </span>
      </MoreRow>
    </>
  )
}

export function Groups(p: GroupsProps) {
  const { d, update, rows, problems } = p
  const claudeOff = useFirstHarnessOff()
  const form = d.harness === 'terminal' ? undefined : getRendererProvider(d.harness).configForm
  const values = d.harness === 'terminal' ? undefined : d.values[d.harness]
  const prob = (row: string) => problems.find((x) => x.row === row)
  const setValue = (patch: Partial<NonNullable<typeof values>>) => update((x) => (x.harness === 'terminal' ? x : { ...x, values: { ...x.values, [x.harness]: { ...x.values[x.harness], ...patch } } }))
  const sudoNeeded = (d.runtime.type === 'container' && d.runtime.sudo) || d.postCommand.trim().length > 0
  const only = (id: string) => rows.has(id)
  // With Claude Code off a Terminal config cannot choose Persistent, as the old Connection card could not be picked; one that has it can still leave it.
  const persistentHeld = d.harness === 'terminal' && claudeOff && !d.detachable

  const body: Record<GroupId, React.ReactNode> = {
    permissions: (
      <>
        {only('permissions-mode') && form && values && (
          <MoreRow
            name="Permissions"
            uxId="permissions-mode"
            under={(
              <span className="cb-dots" role="radiogroup" aria-label="Permissions" style={{ height: 'auto', gap: 6 }}>
                {form.permissions.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={values.permission === c.value}
                    className="cb-pick"
                    title={c.hint}
                    data-tone={c.tone}
                    style={c.tone === 'danger' && values.permission === c.value ? { color: 'var(--status-danger)' } : undefined}
                    onClick={() => setValue({ permission: c.value })}
                    data-ux-id={`permissions-mode-${c.value}`}
                  >
                    {c.label}
                  </button>
                ))}
              </span>
            )}
          >
            <span />
          </MoreRow>
        )}
        {only('permissions-elevated') && (
          <MoreRow name="Elevated" uxId="permissions-elevated" title="Runs as administrator">
            <Switch label="Elevated" checked={d.termElevated} onChange={(on) => update((x) => ({ ...x, termElevated: on }))} testId="terminal-elevated" />
          </MoreRow>
        )}
      </>
    ),
    secrets: (
      <>
        {only('secret-arg') && (
          <SecretRow
            name="Secret argument"
            uxId="secret-arg"
            stored={d.storedSecret}
            typed={d.secretArg}
            onTyped={(v) => update((x) => ({ ...x, secretArg: v }))}
            onRemove={() => update((x) => ({ ...x, secretArg: '', storedSecret: false }))}
            problem={prob('secret-arg')}
          />
        )}
        {only('secret-ssh') && (d.storedPassword || d.sshPassword) && (
          <SecretRow
            name="SSH password"
            uxId="secret-ssh"
            stored={d.storedPassword}
            typed={d.sshPassword}
            canAdd={false}
            onTyped={(v) => update((x) => ({ ...x, sshPassword: v }))}
            onRemove={() => update((x) => ({ ...x, sshPassword: '', storedPassword: false, savePassword: false }))}
            keep={{ on: d.savePassword, onChange: (on) => update((x) => ({ ...x, savePassword: on })) }}
          />
        )}
        {only('secret-sudo') && (sudoNeeded || d.storedSudo) && (
          <SecretRow
            name="Sudo password"
            uxId="secret-sudo"
            stored={d.storedSudo}
            typed={d.sudoPassword}
            onTyped={(v) => update((x) => ({ ...x, sudoPassword: v }))}
            onRemove={() => update((x) => ({ ...x, sudoPassword: '', storedSudo: false, saveSudo: false }))}
            keep={{ on: d.saveSudo, onChange: (on) => update((x) => ({ ...x, saveSudo: on })) }}
          />
        )}
        {only('secret-machine') && (
          <MoreRow name="Machine secrets" uxId="secret-machine">
            <button
              type="button"
              className="cb-pick"
              disabled={p.dirty}
              title={p.dirty ? 'Save first' : undefined}
              onClick={() => p.onOpenMachine(p.machine?.did)}
              data-ux-id="secret-machine-open"
              data-user-text
            >
              {p.machine ? (p.machine.label.trim() || p.machine.target) : p.target}
            </button>
          </MoreRow>
        )}
      </>
    ),
    startup: (
      <>
        {only('startup-command') && (
          <MoreRow name="Command" uxId="startup-command">
            <Pill problem={prob('startup-command')} tone="danger" />
            <input className="cb-input cb-input--mono" value={d.termCommand} onChange={(e) => update((x) => ({ ...x, termCommand: e.target.value }))} placeholder="Shell" aria-label="Command" aria-invalid={prob('startup-command') ? true : undefined} data-user-text data-testid="terminal-command" />
          </MoreRow>
        )}
        {only('startup-arguments') && <ArgsRow d={d} update={update} problem={prob('startup-arguments')} warnings={p.warnings} />}
        {only('startup-after-connecting') && (
          <MoreRow name="After connecting" uxId="startup-after-connecting">
            <input className="cb-input cb-input--mono" value={d.postCommand} onChange={(e) => update((x) => ({ ...x, postCommand: e.target.value }))} aria-label="After connecting" placeholder="Command" data-user-text data-testid="post-command" />
          </MoreRow>
        )}
      </>
    ),
    session: (
      <>
        {only('session-persistent') && (
          <MoreRow name="Persistent" uxId="session-persistent" disabled={persistentHeld} title={d.harness === 'terminal' && claudeOff ? PERSISTENT_HELD_REASON : 'Keeps the session running when you disconnect'}>
            <Switch label="Persistent" checked={d.detachable} disabled={persistentHeld} onChange={(on) => update((x) => ({ ...x, detachable: on }))} testId="session-persistent-switch" />
          </MoreRow>
        )}
        {only('session-multi-spawn') && (
          <MoreRow name="Multi spawn" uxId="session-multi-spawn" title="Allow Multi Spawn: launch several copies of this config at once">
            <Switch label="Multi spawn" checked={d.multi} onChange={(on) => update((x) => ({ ...x, multi: on }))} testId="allow-multi-spawn" />
          </MoreRow>
        )}
        {only('session-copies') && d.multi && (
          <MoreRow name="Copies" uxId="session-copies">
            <span className="ce-step">
              <button type="button" aria-label="Next copy count" onClick={() => update((x) => ({ ...x, copies: stepMultiSpawnCount(copiesShown(x)) }))} data-ux-id="session-copies-step" data-testid="session-copies-step">
                <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <span data-testid="session-copies-count">{copiesShown(d)}</span>
            </span>
          </MoreRow>
        )}
        {only('session-logs') && values && (
          <MoreRow name="Index logs" uxId="session-logs" title="Index conversation logs: turning it off stops indexing at once; turning it on applies to sessions started after it">
            <Switch label="Index logs" checked={values.logging} onChange={(on) => setValue({ logging: on })} testId="logging-enabled" />
          </MoreRow>
        )}
        {only('session-auto-memory') && values && (
          <MoreRow name="Auto memory" uxId="session-auto-memory" title="Lets the assistant keep its own memory notes">
            <Switch label="Auto memory" checked={values.autoMemory} onChange={(on) => setValue({ autoMemory: on })} testId="auto-memory" />
          </MoreRow>
        )}
        {only('session-quick-start') && (
          <MoreRow name="Quick Start" uxId="session-quick-start" title="Pins this config to the Quick Start list">
            <Switch label="Quick Start" checked={d.pinned} onChange={(on) => update((x) => ({ ...x, pinned: on }))} testId="quick-start" />
          </MoreRow>
        )}
      </>
    ),
    organise: <OrganiseRows d={d} update={update} />,
  }

  return (
    <>
      {p.groups.map((g) => (
        <details key={g} className="ce-grp" data-ux-id={`group-${g}`}>
          <summary>
            <span className="ce-gn">{GROUP_NAMES[g]}</span>
            <span className="ce-gs" data-user-text>{p.lines[g]}</span>
            <span className="cb-exp" aria-hidden="true"><svg viewBox="0 0 12 12" focusable="false"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg></span>
          </summary>
          <div className="ce-gb">{body[g]}</div>
        </details>
      ))}
    </>
  )
}

