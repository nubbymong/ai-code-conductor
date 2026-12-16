// The Machine field of the config editor (2.1.3-beta.39; the approved
// mockup's "Machine"): This computer and each added machine as one tray of
// radio rows (the choices part the Start and Close dialogs draw, with its
// arrow keys and its one tab stop) and each machine's containers as indented
// "machine › container" rows under it. It replaces the three connection cards
// and the free-text host, port, user and machine name: a pick writes them
// (draft.ts pickMachine). A container is chosen here and nowhere else: a pick
// names it (draft.ts pickContainer) and the config holds nothing of its engine,
// mode, sudo or shell, which are its entry's under the machine.
//
// A machine's row says what the Machines page says of it: its host line, the
// SSH chip (green when this config is Persistent and the machine keeps it),
// its system's mark and its state. A container's row says its engine on the
// Machines page's plate; the editor knows no container's run state and never
// guesses one (the approved mockup draws "Running" there; no source of it
// exists yet). A saved config whose target is no added machine opens with its
// own target drawn as a picked row, in the Machines page's own state for it
// (Needs helper, or Checking while the machines load), and saves unchanged;
// so does one whose container the machine keeps no entry for: its container is
// a row of its own, picked (Not found, or Checking while the machines load).
// A name that does not read as a container's (the route says Runtime not valid)
// is a row of its own with that state, and saves as stored.
// Convert is the one thing under the tray: a docker exec line for a container
// the machine keeps, turned into a pick of it. Add machine opens the Machines
// page, after closing the editor.
import React, { useEffect, useRef } from 'react'
import { MachineGlyph } from '../MachineMark'
import { CardGlyph } from '../sidebar/Badges'
import { AddButton, MoreRow } from '../ui/DialogFormParts'
import { ConnChip, NdChoices, whereConn, type NdChoice } from '../ui/NoticeDialogParts'
import { ToolGlyph } from '../machines/parts'
import { remoteState, REMOTE_STATE_TONES, REMOTE_STATE_WORDS, type DotTone } from '../machines/model'
import { machineLabel } from '../../utils/hostAccounts'
import { REMOTE_ROUTE_STATES } from '../../../shared/remote-machines'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import { CONTAINER_SEPARATOR } from '../../../shared/container-rows'
import type { TerminalConfig } from '../../stores/configStore'
import { convertNow, convertOffer, entryNamed, pickContainer, pickLocal, pickMachine, type Draft, type Problem } from './draft'
import { Pill } from './Pill'

interface Target { m: RemoteMachineView; host: string; port: number; user: string }

/** A machine's address as the editor writes it into a config: the user, the host and the port. The user may hold a space (a Windows account such as "aicc sp"; the old dialog took any typed user). Refused: an address ssh could read as an option (a leading `-` on the user or the host), a control character, any other white space, and a space in the host. The Machines page's sign-in tabs keep their stricter reading (utils/hostAccounts targetParts). */
export function editorTargetParts(target: string): { user: string; host: string; port: number } | null {
  const at = target.indexOf('@')
  const colon = target.lastIndexOf(':')
  if (at <= 0 || colon <= at + 1 || colon === target.length - 1) return null
  const user = target.slice(0, at)
  const host = target.slice(at + 1, colon)
  if (/^-|@-/.test(target) || user !== user.trim() || /[\s\x00-\x1f\x7f]/.test(user.replace(/ /g, '')) || /[\s\x00-\x1f\x7f]/.test(host)) return null
  const port = Number(target.slice(colon + 1))
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return { user, host, port }
}

const targetsOf = (machines: readonly RemoteMachineView[]): Target[] =>
  machines.flatMap((m) => { const t = editorTargetParts(m.target); return t ? [{ m, host: t.host, port: t.port, user: t.user }] : [] })

export const sameTarget = (d: Draft, t: { host: string; port: number; user: string }): boolean =>
  d.host.trim() === t.host && d.port === t.port && (d.user.trim() || 'root') === t.user

const DOT_COLOURS: Readonly<Record<DotTone, string>> = { green: 'var(--color-green)', amber: 'var(--color-yellow)', red: 'var(--color-red)', none: 'var(--text-muted)' }

/** A machine's state as the tray draws it: its dot, then its word, in the Machines page's words. */
function State({ tone, word, plain = false }: { tone: DotTone; word: string; plain?: boolean }) {
  return (
    <span className="nd-state" data-ux-id="machine-state" data-tone={plain ? undefined : tone === 'amber' ? 'warn' : tone === 'red' ? 'danger' : undefined}>
      <span className="nd-dot" style={{ background: DOT_COLOURS[tone] }} aria-hidden="true" />
      {word}
    </span>
  )
}

const ENGINE_WORDS = { docker: 'Docker', podman: 'Podman' } as const

/** A container's engine on the Machines page's plate. */
function Stamp({ engine }: { engine: 'docker' | 'podman' }) {
  return (
    <span className="ce-stamp" data-ux-id="container-kind" title={ENGINE_WORDS[engine]}>
      <ToolGlyph tool={engine} />
      {ENGINE_WORDS[engine]}
    </span>
  )
}

export function MachineField({ d, update, machines, isNew, initial, held, loading, persistentOn, onAddMachine, problems }: {
  d: Draft
  update: (f: (d: Draft) => Draft) => void
  machines: readonly RemoteMachineView[]
  isNew: boolean
  initial: Partial<TerminalConfig> | undefined
  /** Add machine is held: an edit with a change not saved yet. */
  held: boolean
  /** The added machines are still being read. */
  loading: boolean
  /** This config is Persistent (the Session behaviour switch): the SSH chip is green on a machine that keeps it. */
  persistentOn: boolean
  onAddMachine: () => void
  problems: readonly Problem[]
}) {
  const targets = targetsOf(machines)
  const onMachine = d.where === 'machine'
  const matched = onMachine ? targets.find((t) => sameTarget(d, t)) : undefined
  const own = onMachine && d.host.trim() && !matched
  const problem = (row: string) => problems.find((p) => p.row === row)
  const there = (x: Draft, t: Target): Draft => pickMachine(x, { host: t.host, port: t.port, user: t.user, name: machineLabel(t.m) }, isNew, initial)
  const kept = matched?.m.containers ?? []
  const named = onMachine ? d.container : null
  const pickedEntry = entryNamed(matched?.m, d)
  // The container the config names, which the machine keeps no entry for: a row of its own under the machine.
  const ownBox = named && !pickedEntry ? named : null
  // A Runtime a config stored names its engine, or none: Docker, as every reader takes it.
  const storedEngine = initial?.sshConfig?.runtime?.engine === 'podman' ? 'podman' : 'docker'
  const offer = onMachine ? convertOffer(d, (name) => kept.some((c) => c.name === name)) : null
  const fieldRef = useRef<HTMLDivElement>(null)
  const ownBoxRow = (parent: string): NdChoice<string>[] => !ownBox ? [] : [{
    key: 'oc',
    name: (
      <>
        <span className="ce-parent" data-user-text>{`${parent} ${CONTAINER_SEPARATOR}`}</span>
        <span className="ce-child" data-user-text>{ownBox.name}</span>
      </>
    ),
    sub: '',
    mark: (
      <>
        {ownBox.kind === 'runtime' && <Stamp engine={storedEngine} />}
        {ownBox.kind === 'ref' && (loading ? <State tone="none" word="Checking" plain /> : <State tone="amber" word={REMOTE_ROUTE_STATES.containerNotFound.state} />)}
        {ownBox.kind === 'unread' && <State tone="red" word={REMOTE_ROUTE_STATES.containerUnread.state} />}
      </>
    ),
    indent: true,
    title: `${parent} ${CONTAINER_SEPARATOR} ${ownBox.name}`,
    uxId: 'machine-own-container',
  }]

  const choices: NdChoice<string>[] = [
    { key: 'this', name: 'This computer', sub: '', mark: <CardGlyph name="here" className="ce-here" />, uxId: 'machine-this' },
    ...(own ? [{
      key: 'own',
      name: <span data-user-text>{`${d.user.trim() || 'root'}@${d.host.trim()}`}</span>,
      sub: <span className="ce-hostline" data-user-text>{`${d.port}`}</span>,
      mark: loading ? <State tone="none" word="Checking" plain /> : <State tone="amber" word={REMOTE_ROUTE_STATES.notAdded.state} />,
      uxId: 'machine-own',
    }, ...ownBoxRow(`${d.user.trim() || 'root'}@${d.host.trim()}`)] : []),
    ...targets.flatMap((t): NdChoice<string>[] => {
      const conn = whereConn({ sessionType: 'ssh', sshTmuxPersistent: persistentOn && !t.m.persistentNote })
      const st = remoteState(t.m)
      return [
        {
          key: `m:${t.m.did}`,
          name: <span data-user-text>{machineLabel(t.m)}</span>,
          sub: <span className="ce-hostline" data-user-text>{`${t.user}@${t.host} · ${t.port}`}</span>,
          mark: (
            <>
              <ConnChip conn={conn === 'local' ? 'ssh' : conn} uxId="machine-conn" />
              <span className="ce-os" data-ux-id="machine-os"><MachineGlyph kind={t.m.kind} size={12} /></span>
              <State tone={REMOTE_STATE_TONES[st]} word={REMOTE_STATE_WORDS[st]} />
            </>
          ),
          uxId: `machine-${t.m.did}`,
        },
        ...(t.m.containers ?? []).map((c): NdChoice<string> => ({
          key: `c:${t.m.did}/${c.name}`,
          name: (
            <>
              <span className="ce-parent" data-user-text>{`${machineLabel(t.m)} ${CONTAINER_SEPARATOR}`}</span>
              <span className="ce-child" data-user-text>{c.name}</span>
            </>
          ),
          sub: '',
          mark: <Stamp engine={c.engine} />,
          indent: true,
          title: `${machineLabel(t.m)} ${CONTAINER_SEPARATOR} ${c.name}`,
          uxId: `machine-container-${t.m.did}-${c.name}`,
        })),
        ...(t === matched ? ownBoxRow(machineLabel(t.m)) : []),
      ]
    }),
  ]

  const value = !onMachine ? 'this' : named ? (pickedEntry && matched ? `c:${matched.m.did}/${pickedEntry.name}` : 'oc') : matched ? `m:${matched.m.did}` : 'own'

  const onPick = (key: string) => {
    if (key === 'this') { update(pickLocal); return }
    // The machine that is not added: its own row is the machine itself, so it takes a container away and keeps the target.
    if (key === 'own') { update((x) => (x.container ? { ...x, container: null } : x)); return }
    if (key === 'oc') return
    const [kind, rest] = [key.slice(0, 1), key.slice(2)]
    const did = kind === 'c' ? rest.slice(0, rest.indexOf('/')) : rest
    const t = targets.find((x) => x.m.did === did)
    if (!t) return
    // A machine's own row is the machine itself: no container comes with it.
    if (kind === 'm') { update((x) => there(x, t)); return }
    const entry = (t.m.containers ?? []).find((c) => c.name === rest.slice(rest.indexOf('/') + 1))
    if (!entry) return
    update((x) => pickContainer(x.where === 'machine' && sameTarget(x, t) ? x : there(x, t), entry.name))
  }

  // Convert takes its own row away: once the tray is redrawn the focus goes to the container it picked, not out of the tray.
  const refocus = useRef(false)
  useEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    fieldRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus()
  })
  const convert = () => {
    refocus.current = true
    update((x) => convertNow(x, (name) => kept.some((c) => c.name === name)))
  }

  return (
    <div className="cb-field" data-ux-id="field-machine" ref={fieldRef}>
      <div className="ce-labrow">
        <span className="cb-lab">Machine</span>
        <AddButton onClick={onAddMachine} disabled={held} title={held ? 'Save first' : undefined} uxId="btn-add-machine" testId="config-editor-add-machine">Add machine</AddButton>
      </div>
      <NdChoices label="Machine" choices={choices} value={value} onPick={onPick} />
      <Pill problem={problem('field-machine')} />

      {offer && (
        <div className="cb-tray" data-ux-id="container">
          <MoreRow name="Container command" uxId="container-convert-row">
            <button type="button" className="cb-pick" onClick={convert} data-ux-id="container-convert" data-testid="config-editor-convert">Convert</button>
          </MoreRow>
        </div>
      )}
    </div>
  )
}
