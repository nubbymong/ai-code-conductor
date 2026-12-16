// The Machine field of the config editor (2.1.3-beta.39; the approved
// mockup's "Machine"): This computer and each added machine as one radio tray,
// the machine's containers as rows under it, and, for a machine, the runtime
// fields the old dialog's Runtime section had (Runs on, Engine, Name, Mode,
// Directory, Shell, Needs sudo and the Convert offer) with the same values
// and rules. It replaces the three connection cards and the free-text host,
// port, user and machine name: a pick writes them (draft.ts pickMachine).
//
// A saved config whose target is no added machine opens with its own target
// drawn as a picked row, in the Machines page's own state for it (Needs
// helper), and saves unchanged. Add machine opens the Machines page, after
// closing the editor, and is held while there is a change to save.
import React from 'react'
import { MachineGlyph } from '../MachineMark'
import { CardGlyph } from '../sidebar/Badges'
import { AddButton, MoreRow, Switch } from '../ui/DialogFormParts'
import { remoteState, REMOTE_STATE_WORDS } from '../machines/model'
import { machineLabel } from '../../utils/hostAccounts'
import { REMOTE_ROUTE_STATES } from '../../../shared/remote-machines'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import type { TerminalConfig } from '../../stores/configStore'
import { formOfEntry } from './container-entry'
import { convertNow, convertOffer, pickContainer, pickHost, pickLocal, pickMachine, type Draft, type Problem } from './draft'

/** A state word under a row: its sentence on the hover. */
export function Pill({ problem, tone = 'warn' }: { problem: Problem | null | undefined; tone?: 'warn' | 'danger' }) {
  if (!problem) return null
  return <span className="nd-state" data-tone={tone} title={problem.title} data-ux-id={`state-${problem.row}`}>{problem.word}</span>
}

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

export function MachineField({ d, update, machines, isNew, initial, dirty, onAddMachine, problems }: {
  d: Draft
  update: (f: (d: Draft) => Draft) => void
  machines: readonly RemoteMachineView[]
  isNew: boolean
  initial: Partial<TerminalConfig> | undefined
  /** There is a change to save: Add machine is held. */
  dirty: boolean
  onAddMachine: () => void
  problems: readonly Problem[]
}) {
  const targets = targetsOf(machines)
  const onMachine = d.where === 'machine'
  const matched = onMachine ? targets.find((t) => sameTarget(d, t)) : undefined
  const own = onMachine && d.host.trim() && !matched
  const problem = (row: string) => problems.find((p) => p.row === row)
  const offer = convertOffer(d)

  const row = (key: string, uxId: string, on: boolean, children: React.ReactNode, onPick: () => void, sub = false) => (
    <button
      key={key}
      type="button"
      role="radio"
      aria-checked={on}
      className={sub ? 'nd-row nd-row--sub focus-ring' : 'nd-row focus-ring'}
      onClick={onPick}
      data-ux-id={uxId}
    >
      <span className="nd-ring" aria-hidden="true" />
      {children}
    </button>
  )

  return (
    <div className="cb-field" data-ux-id="field-machine">
      <div className="ce-labrow">
        <span className="cb-lab">Machine</span>
        <AddButton onClick={onAddMachine} disabled={dirty} title={dirty ? 'Save first' : undefined} uxId="btn-add-machine" testId="config-editor-add-machine">Add machine</AddButton>
      </div>
      <div role="radiogroup" aria-label="Machine" className="nd-rows" style={{ margin: 0 }}>
        {row('this', 'machine-this', !onMachine, (
          <>
            <span className="nd-row-n">This computer</span>
            <span className="nd-row-s"><CardGlyph name="here" className="ce-here" /></span>
          </>
        ), () => update(pickLocal))}
        {own && row('own', 'machine-own', true, (
          <>
            <span className="nd-row-n" data-user-text>{`${d.user.trim() || 'root'}@${d.host.trim()}`}</span>
            <span className="nd-row-s">
              <span className="ce-hostline" data-user-text>{`${d.port}`}</span>
              <span className="nd-state" data-tone="warn" data-ux-id="machine-state">{REMOTE_ROUTE_STATES.notAdded.state}</span>
            </span>
          </>
        ), () => undefined)}
        {targets.map((t) => {
          const on = onMachine && sameTarget(d, t)
          const keeps = !t.m.persistentNote
          const state = REMOTE_STATE_WORDS[remoteState(t.m)]
          return (
            <React.Fragment key={t.m.did}>
              {row(t.m.did, `machine-${t.m.did}`, on, (
                <>
                  <MachineGlyph kind={t.m.kind} size={12} />
                  <span className="nd-row-n" data-user-text>{machineLabel(t.m)}</span>
                  <span className="nd-row-s">
                    <span className="ce-hostline" data-user-text>{`${t.user}@${t.host} · ${t.port}`}</span>
                    {keeps && <span className="nd-conn" data-conn="pssh" data-ux-id="machine-conn"><CardGlyph name="link" /><span>SSH</span></span>}
                    <span className="nd-state" data-ux-id="machine-state">{state}</span>
                  </span>
                </>
              ), () => update((x) => pickMachine(x, { host: t.host, port: t.port, user: t.user, name: machineLabel(t.m) }, isNew, initial)))}
              {(t.m.containers ?? []).map((c) => {
                const onC = on && d.runtime.type === 'container' && d.runtime.container === c.name
                return row(`${t.m.did}/${c.name}`, `machine-container-${t.m.did}-${c.name}`, onC, (
                  <>
                    <CardGlyph name="box" className="ce-here" />
                    <span className="nd-row-n" data-user-text>{c.name}</span>
                    <span className="nd-row-s"><span className="ce-hostline">{c.engine}</span></span>
                  </>
                ), () => update((x) => {
                  const there = sameTarget(x, t) && x.where === 'machine' ? x : pickMachine(x, { host: t.host, port: t.port, user: t.user, name: machineLabel(t.m) }, isNew, initial)
                  return pickContainer(there, c.name, formOfEntry(c))
                }), true)
              })}
            </React.Fragment>
          )
        })}
      </div>

      {onMachine && (
        <div className="cb-tray" data-ux-id="container">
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
                <span className="ce-selwrap">
                  <select className="cb-input ce-sel" value={d.runtime.engine} onChange={(e) => update((x) => ({ ...x, runtime: { ...x.runtime, engine: e.target.value as 'docker' | 'podman' } }))} data-testid="runtime-engine" aria-label="Engine">
                    <option value="docker">docker</option>
                    <option value="podman">podman</option>
                  </select>
                </span>
              </MoreRow>
              <MoreRow name="Name" uxId="container-name">
                <Pill problem={problem('container-name')} />
                <input className="cb-input cb-input--mono" value={d.runtime.container} onChange={(e) => update((x) => ({ ...x, runtime: { ...x.runtime, container: e.target.value } }))} placeholder="claude-dev" aria-label="Container name" aria-invalid={problem('container-name') ? true : undefined} data-testid="runtime-container-name" data-user-text />
              </MoreRow>
              <MoreRow name="Mode" uxId="container-mode">
                <span className="ce-selwrap">
                  <select className="cb-input ce-sel" value={d.runtime.mode} onChange={(e) => update((x) => ({ ...x, runtime: { ...x.runtime, mode: e.target.value as 'exec' | 'start' } }))} data-testid="runtime-mode" aria-label="Mode">
                    <option value="exec">Exec into running</option>
                    <option value="start">Start stopped</option>
                  </select>
                </span>
              </MoreRow>
              <MoreRow name="Directory" uxId="container-directory">
                <Pill problem={problem('container-directory')} />
                <input className="cb-input cb-input--mono" value={d.runtime.dir} onChange={(e) => update((x) => ({ ...x, runtime: { ...x.runtime, dir: e.target.value } }))} placeholder="Default" aria-label="Container directory" data-testid="runtime-directory" data-user-text />
              </MoreRow>
              {d.runtime.mode !== 'start' && (
                <MoreRow name="Shell" uxId="container-shell">
                  <span className="ce-selwrap">
                    <select className="cb-input ce-sel" value={d.runtime.shell} onChange={(e) => update((x) => ({ ...x, runtime: { ...x.runtime, shell: e.target.value as 'bash' | 'sh' } }))} data-testid="runtime-shell" aria-label="Shell">
                      <option value="bash">bash</option>
                      <option value="sh">sh</option>
                    </select>
                  </span>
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
