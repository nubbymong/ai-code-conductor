// The Machine field of the config editor (2.1.3-beta.39; the approved
// mockup's "Machine"): This computer and each added machine as one tray of
// radio rows (the choices part the Start and Close dialogs draw, with its
// arrow keys and its one tab stop) and, for a machine, the runtime fields
// the old dialog's Runtime section had (Runs on, Engine, Name, Mode,
// Directory, Shell, Needs sudo and the Convert offer) with the same values and
// rules. It replaces the three connection cards and the free-text host, port,
// user and machine name: a pick writes them (draft.ts pickMachine).
//
// A container has ONE place in beta.39 (lane CFG39B): those container rows.
// The tray draws machines and This computer only (TRAY_DRAWS_CONTAINERS).
//
// A machine's row says what the Machines page says of it: its host line, the
// SSH chip (green when this config is Persistent and the machine keeps it),
// its system's mark and its state. A saved config whose target is no added
// machine keeps its own target as a row, picked or not, in the Machines
// page's own state for it (Needs helper, or Checking while the machines
// load); picking it puts host, port, user and machine name back as stored, and
// a Save with nothing changed writes the config unchanged.
// Add machine opens the Machines page, after closing the editor.
import React, { useId } from 'react'
import { MachineGlyph } from '../MachineMark'
import { CardGlyph } from '../sidebar/Badges'
import { AddButton, MoreRow, NativeSelect, Switch } from '../ui/DialogFormParts'
import { ConnChip, NdChoices, whereConn, type NdChoice } from '../ui/NoticeDialogParts'
import { ToolGlyph } from '../machines/parts'
import { remoteState, REMOTE_STATE_TONES, REMOTE_STATE_WORDS, type DotTone } from '../machines/model'
import { machineLabel } from '../../utils/hostAccounts'
import { REMOTE_ROUTE_STATES } from '../../../shared/remote-machines'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import { CONTAINER_SEPARATOR } from '../../../shared/container-rows'
import type { TerminalConfig } from '../../stores/configStore'
import { formOfEntry } from './container-entry'
import { convertNow, convertOffer, pickContainer, pickHost, pickLocal, pickMachine, pickStored, storedTarget, type Draft, type Problem } from './draft'
import { HINTS } from './hints'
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

export const sameTarget = (d: Pick<Draft, 'host' | 'port' | 'user'>, t: { host: string; port: number; user: string }): boolean =>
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

/**
 * CFG39B (beta.39): the one place that stops the tray drawing containers. The tray is machines and This computer only;
 * a container is chosen, created and changed in the container rows below it (Runs on, Engine, Name, Mode, Directory,
 * Shell, Needs sudo), so it is drawn once. CFG39 PR 2 (held for beta.40, to merge with or after CON39 PR 3's Add
 * container page) brings the indented "machine › container" rows back and removes those seven rows: set this true then.
 * Four things read it: the rows below, the value that says which row is picked, the machine row's step back to host, and
 * the Name row's help (the machine's kept names on the input, and On machine for one it keeps), which the tray's own
 * container rows replace.
 */
const TRAY_DRAWS_CONTAINERS: boolean = false

export function MachineField({ d, update, machines, isNew, initial, held, loading, persistentOn, onAddMachine, onTouch, problems }: {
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
  /** The user has been in this field (a value not given yet is said from then on). */
  onTouch: (row: string) => void
  problems: readonly Problem[]
}) {
  const targets = targetsOf(machines)
  const onMachine = d.where === 'machine'
  const matched = onMachine ? targets.find((t) => sameTarget(d, t)) : undefined
  const own = onMachine && d.host.trim() && !matched
  const problem = (row: string) => problems.find((p) => p.row === row)
  const offer = convertOffer(d)
  const there = (x: Draft, t: Target): Draft => pickMachine(x, { host: t.host, port: t.port, user: t.user, name: machineLabel(t.m) }, isNew, initial)
  const entryNamed = (t: Target, name: string) => (t.m.containers ?? []).some((c) => c.name === name.trim())
  // With no container rows in the tray (TRAY_DRAWS_CONTAINERS), the Name row is where a user finds what the machine
  // keeps: its names are offered on the input, and a name it keeps says so (that is why Engine, Mode, Needs sudo and Shell moved).
  const keptNames = useId()
  const kept = TRAY_DRAWS_CONTAINERS ? [] : matched?.m.containers ?? []
  const nameKept = !!matched && kept.length > 0 && entryNamed(matched, d.runtime.container)

  // The config's own target stays a choice while it is no added machine: drawn from the draft while the draft is on it,
  // else from the saved config, so a pick of This computer or a listed machine does not take it away (picking it puts it back).
  const saved = storedTarget(initial)
  const savedOwn = saved && !targets.some((t) => sameTarget(saved, t)) ? saved : null
  const ownRow = own ? { host: d.host.trim(), port: d.port, user: d.user.trim() || 'root' } : savedOwn

  const choices: NdChoice<string>[] = [
    { key: 'this', name: 'This computer', sub: '', mark: <CardGlyph name="here" className="ce-here" />, uxId: 'machine-this', testId: 'config-machine-this' },
    ...(ownRow ? [{
      key: 'own',
      name: <span data-user-text>{`${ownRow.user}@${ownRow.host}`}</span>,
      sub: <span className="ce-hostline" data-user-text>{`${ownRow.port}`}</span>,
      mark: loading ? <State tone="none" word="Checking" plain /> : <State tone="amber" word={REMOTE_ROUTE_STATES.notAdded.state} />,
      uxId: 'machine-own',
    }] : []),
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
              <ConnChip conn={conn === 'local' ? 'ssh' : conn} uxId="machine-conn" testId="config-machine-conn" />
              <span className="ce-os" data-ux-id="machine-os"><MachineGlyph kind={t.m.kind} size={12} /></span>
              <State tone={REMOTE_STATE_TONES[st]} word={REMOTE_STATE_WORDS[st]} />
            </>
          ),
          uxId: `machine-${t.m.did}`,
        },
        ...(TRAY_DRAWS_CONTAINERS ? t.m.containers ?? [] : []).map((c): NdChoice<string> => ({
          key: `c:${t.m.did}/${c.name}`,
          name: (
            <>
              <span className="ce-parent" data-user-text>{`${machineLabel(t.m)} ${CONTAINER_SEPARATOR}`}</span>
              {' '}
              <span data-user-text>{c.name}</span>
            </>
          ),
          sub: '',
          mark: (
            <span className="ce-stamp" data-ux-id="container-kind" title={ENGINE_WORDS[c.engine]}>
              <ToolGlyph tool={c.engine} />
              {ENGINE_WORDS[c.engine]}
            </span>
          ),
          indent: true,
          uxId: `machine-container-${t.m.did}-${c.name}`,
        })),
      ]
    }),
  ]

  const pickedContainer = TRAY_DRAWS_CONTAINERS && matched && d.runtime.type === 'container' ? (matched.m.containers ?? []).find((c) => c.name === d.runtime.container) : undefined
  const value = !onMachine ? 'this' : pickedContainer ? `c:${matched!.m.did}/${pickedContainer.name}` : matched ? `m:${matched.m.did}` : 'own'

  const onPick = (key: string) => {
    if (key === 'this') { update(pickLocal); return }
    if (key === 'own') {
      // Already on the target the row names: nothing to put back. From another row, the saved config's own target returns as stored.
      if (!own && initial) update((x) => pickStored(x, initial))
      return
    }
    const [kind, rest] = [key.slice(0, 1), key.slice(2)]
    const did = kind === 'c' ? rest.slice(0, rest.indexOf('/')) : rest
    const t = targets.find((x) => x.m.did === did)
    if (!t) return
    if (kind === 'm') {
      // A machine's own row is the machine itself: from one of its container rows it goes back to its host. With no container
      // rows in the tray (TRAY_DRAWS_CONTAINERS) the pick is the machine only, and Runs on below is the one way to leave a container.
      update((x) => {
        const moved = there(x, t)
        return TRAY_DRAWS_CONTAINERS && x.where === 'machine' && sameTarget(x, t) && x.runtime.type === 'container' && entryNamed(t, x.runtime.container) ? pickHost(moved) : moved
      })
      return
    }
    const entry = (t.m.containers ?? []).find((c) => c.name === rest.slice(rest.indexOf('/') + 1))
    if (!entry) return
    update((x) => pickContainer(x.where === 'machine' && sameTarget(x, t) ? x : there(x, t), entry.name, formOfEntry(entry)))
  }

  return (
    <div className="cb-field" data-ux-id="field-machine" data-testid="config-machine">
      <div className="ce-labrow">
        <span className="cb-lab">Machine</span>
        <AddButton onClick={onAddMachine} disabled={held} title={held ? 'Save first' : undefined} uxId="btn-add-machine" testId="config-editor-add-machine">Add machine</AddButton>
      </div>
      <NdChoices label="Machine" choices={choices} value={value} onPick={onPick} />
      <Pill problem={problem('field-machine')} />

      {onMachine && (
        <div className="cb-tray" data-ux-id="container" data-testid="config-editor-container">
          <MoreRow name="Runs on" uxId="container-runs">
            <span className="cb-sw2 cb-sw2--two" role="radiogroup" aria-label="Runs on" data-v={d.runtime.type === 'container' ? '2' : '1'}>
              <button type="button" role="radio" aria-checked={d.runtime.type === 'host'} onClick={() => update(pickHost)} data-ux-id="container-runs-host">Host</button>
              <button type="button" role="radio" aria-checked={d.runtime.type === 'container'} onClick={() => update((x) => ({ ...x, runtime: { ...x.runtime, type: 'container' } }))} data-ux-id="container-runs-container">Container</button>
            </span>
          </MoreRow>
          {offer && (
            <MoreRow name="Container command" uxId="container-convert-row">
              <button type="button" className="cb-pick" onClick={() => update(convertNow)} data-ux-id="container-convert" data-testid="runtime-convert-offer">Convert</button>
            </MoreRow>
          )}
          {d.runtime.type === 'container' && (
            <>
              <MoreRow name="Engine" uxId="container-engine">
                <NativeSelect value={d.runtime.engine} onChange={(v) => update((x) => ({ ...x, runtime: { ...x.runtime, engine: v as 'docker' | 'podman' } }))} label="Engine" testId="runtime-engine">
                  <option value="docker">docker</option>
                  <option value="podman">podman</option>
                </NativeSelect>
              </MoreRow>
              <MoreRow name="Name" uxId="container-name">
                <Pill problem={problem('container-name')} />
                {nameKept && <span className="nd-state" title={machineLabel(matched!.m)} data-ux-id="container-name-state">On machine</span>}
                <input className="cb-input cb-input--mono" list={kept.length > 0 ? keptNames : undefined} value={d.runtime.container} onChange={(e) => { onTouch('container-name'); update((x) => ({ ...x, runtime: { ...x.runtime, container: e.target.value } })) }} onBlur={() => onTouch('container-name')} placeholder="claude-dev" aria-label="Container name" aria-invalid={problem('container-name') && !problem('container-name')!.missing ? true : undefined} data-testid="runtime-container-name" data-user-text />
                {kept.length > 0 && <datalist id={keptNames}>{kept.map((c) => <option key={c.name} value={c.name} />)}</datalist>}
              </MoreRow>
              <MoreRow name="Mode" uxId="container-mode">
                <NativeSelect value={d.runtime.mode} onChange={(v) => update((x) => ({ ...x, runtime: { ...x.runtime, mode: v as 'exec' | 'start' } }))} label="Mode" testId="runtime-mode">
                  <option value="exec">Exec into running</option>
                  <option value="start">Start stopped</option>
                </NativeSelect>
              </MoreRow>
              <MoreRow name="Directory" uxId="container-directory" title={HINTS.containerDirectory}>
                <Pill problem={problem('container-directory')} />
                <input className="cb-input cb-input--mono" value={d.runtime.dir} onChange={(e) => update((x) => ({ ...x, runtime: { ...x.runtime, dir: e.target.value } }))} placeholder="Default" aria-label="Container directory" data-testid="runtime-directory" data-user-text />
              </MoreRow>
              {d.runtime.mode !== 'start' && (
                <MoreRow name="Shell" uxId="container-shell">
                  <NativeSelect value={d.runtime.shell} onChange={(v) => update((x) => ({ ...x, runtime: { ...x.runtime, shell: v as 'bash' | 'sh' } }))} label="Shell" testId="runtime-shell">
                    <option value="bash">bash</option>
                    <option value="sh">sh</option>
                  </NativeSelect>
                </MoreRow>
              )}
              <MoreRow name="Needs sudo" uxId="container-sudo">
                <Switch label="Needs sudo" checked={d.runtime.sudo} onChange={(on) => update((x) => ({ ...x, runtime: { ...x.runtime, sudo: on } }))} testId="runtime-sudo" />
              </MoreRow>
            </>
          )}
        </div>
      )}
    </div>
  )
}
