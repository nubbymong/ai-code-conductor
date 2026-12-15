// The Agent tools page (2.1.3-beta.38; the approved mockup "Agent tools" v3,
// canvas 11f15ad1, the owner's approval of 13 Dec): the tools the app gives
// its agents, one row each. A row is the tool's icon, its name, the machines
// whose sessions are using it now (a chip each: the machine's mark, its name,
// its sessions there), then its switch(es). The header is the spanner, the
// title, the one master switch and Close.
//
// Nothing else is on it: no calls, errors, state words, tool lists,
// descriptions or reasons (a review switch that cannot be on says why in its
// hover title only). The server's own state is the Services pill's and row's.
//
// Where the mockup is silent, the shipped part's behaviour is copied: the
// master off makes the rows inert and dimmed as Settings, General, Built-in
// Tools does, and every switch writes the key that page writes, through the
// same one writer (settingsStore writeConductorToolSwitch).
//
// The machines come from one channel (agentTools:inUse): for each row, the
// ids of the sessions whose launch has called one of its tools. The page
// reads it on open and every AGENT_TOOLS_READ_MS while it is the page shown,
// groups the ids by the machine each tab runs on, and leaves out an id this
// window holds no tab for. This computer's chip draws the mark the Machines
// page draws (machine-kinds.ts thisComputerKind), from the system main reads
// for it (machines.status, once each time the page is shown).
import React, { useEffect, useMemo, useState } from 'react'
import PageFrame from './PageFrame'
import ToggleSwitch from './github/config/ToggleSwitch'
import { Tray, TrayRow, PLATE_CLASS, PLATE_STYLE } from './machines/parts'
import { MACHINES_PAGE_WORDS } from './machines/words'
import { MachineGlyph } from './MachineMark'
import { ReviewSwitches } from './settings/CodeReviewTools'
import { SpannerIcon } from '../page-tab-meta'
import { useSettingsStore, DEFAULT_CONDUCTOR_TOOLS, writeConductorToolSwitch } from '../stores/settingsStore'
import { useSessionStore } from '../stores/sessionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { machineLabel, sessionMachine, sshTarget } from '../utils/hostAccounts'
import { thisComputerKind, type MachineKind, type ThisComputerSystem } from '../../shared/machine-kinds'
import type { RemoteMachineView } from '../../shared/remote-machines'
import type { SshConfig } from '../../shared/types'
import { AGENT_REVIEW_ROW_KEYS, type AgentToolsInUse } from '../../shared/agent-tools'

/** How often the page reads the channel while it is the page shown. */
export const AGENT_TOOLS_READ_MS = 10_000

/** The page's rows. Until the page is redrawn with a row for each review
 *  tool, its one Code review row reads the sessions of both review rows of the
 *  channel (2.1.3-beta.39). */
type PageRow = 'vision' | 'canvas' | 'review'
const ROWS: readonly PageRow[] = ['vision', 'canvas', 'review']
const NAMES: Readonly<Record<PageRow, string>> = { vision: 'Vision', canvas: 'Agent Canvas', review: 'Code review' }
const HOST_SCREENSHOTS = 'Host screenshots'

const icon = (children: React.ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="block" style={{ color: 'var(--text-muted)' }}>{children}</svg>
)
const ICONS: Readonly<Record<PageRow, React.ReactNode>> = {
  vision: icon(<><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>),
  canvas: icon(<><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M7 8h6" /><path d="M7 11.5h9" /><path d="M9 21l3-4 3 4" /></>),
  review: icon(<><path d="M9 18l-6-6 6-6" /><path d="M15 6l6 6-6 6" /></>),
}

/** Host screenshots (the fetch_host_screenshot tool), one more switch in the
 *  Vision row and in no other place: drawn as a review switch is, a mark then
 *  the switch, a state and no sentence. It writes the key Settings and
 *  onboarding wrote (hostTransfer), through the one writer; main reads that
 *  key and is the gate (the beta.38 merge of the Agent tools PR 2). */
function HostScreenshotsSwitch({ on }: { on: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5" title={HOST_SCREENSHOTS} data-testid="host-screenshots-switch">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="block" style={{ color: 'var(--text-muted)' }}>
        <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
      </svg>
      <ToggleSwitch state={on ? 'on' : 'off'} onToggle={() => { void writeConductorToolSwitch('hostTransfer', !on) }} label={HOST_SCREENSHOTS} />
    </span>
  )
}

/** A machine using a tool: its name, its mark, its sessions there. */
interface AgentToolMachine { key: string; name: string; kind: MachineKind; sessions: number }

type TabRef = { id: string; remoteDid?: string; sshConfig?: Pick<SshConfig, 'host' | 'port' | 'username'> }

/**
 * The machines whose tabs are among `ids`, This computer first (its mark
 * `thisKind`), then by name: an id this window holds no tab for is left out.
 * A tab on a machine that is not among the added machines is named by its
 * SSH target.
 */
function machinesUsing(ids: readonly string[], tabs: readonly TabRef[], machines: readonly RemoteMachineView[], thisKind: MachineKind): AgentToolMachine[] {
  const byId = new Map(tabs.map((t) => [t.id, t]))
  const out = new Map<string, AgentToolMachine>()
  for (const id of new Set(ids)) {
    const tab = byId.get(id)
    if (!tab) continue
    let chip: Omit<AgentToolMachine, 'sessions'>
    if (!tab.sshConfig) {
      chip = { key: 'this-computer', name: MACHINES_PAGE_WORDS.thisComputer, kind: thisKind }
    } else {
      const m = sessionMachine(tab, machines)
      chip = m ? { key: `did:${m.did}`, name: machineLabel(m), kind: m.kind } : { key: `ssh:${sshTarget(tab.sshConfig)}`, name: sshTarget(tab.sshConfig), kind: 'unknown' }
    }
    const had = out.get(chip.key)
    out.set(chip.key, { ...chip, sessions: (had?.sessions ?? 0) + 1 })
  }
  return [...out.values()].sort((a, b) => (a.key === 'this-computer' ? -1 : b.key === 'this-computer' ? 1 : a.name.localeCompare(b.name)))
}

function MachineChip({ m }: { m: AgentToolMachine }) {
  return (
    <span role="listitem" className={PLATE_CLASS} style={PLATE_STYLE} title={`${m.name}, ${m.sessions} ${m.sessions === 1 ? 'session' : 'sessions'}`} data-testid="agent-tool-machine">
      <span className="flex" style={{ color: 'var(--text-muted)' }}><MachineGlyph kind={m.kind} /></span>
      <span className="font-medium" data-copy="data">{m.name}</span>
      <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }} data-copy="data">{m.sessions}</span>
    </span>
  )
}

/** Reads the channel on open and every AGENT_TOOLS_READ_MS while `active`. */
function useAgentToolsInUse(active: boolean): AgentToolsInUse | null {
  const [inUse, setInUse] = useState<AgentToolsInUse | null>(null)
  useEffect(() => {
    if (!active) return
    let live = true
    const read = async () => {
      try {
        const next = await window.electronAPI?.agentTools?.inUse()
        if (live) setInUse(next ?? null)
      } catch { /* the chips keep what they had */ }
    }
    void read()
    const timer = setInterval(() => { void read() }, AGENT_TOOLS_READ_MS)
    return () => { live = false; clearInterval(timer) }
  }, [active])
  return inUse
}

/** This computer's system as main reads it, once each time the page is
 *  shown, so its chip draws the mark the Machines page draws; undefined until
 *  it answers, and after a read that fails or says no system. */
function useThisComputerSystem(active: boolean): ThisComputerSystem | undefined {
  const [system, setSystem] = useState<ThisComputerSystem | undefined>(undefined)
  useEffect(() => {
    const read = window.electronAPI?.machines?.status
    if (!active || typeof read !== 'function') return
    let live = true
    read().then((s) => { if (live && s?.system) setSystem(s.system) }, () => { /* the platform's mark stands */ })
    return () => { live = false }
  }, [active])
  return system
}

export default function AgentToolsPage({ active = true, onClose }: { active?: boolean; onClose: () => void }) {
  const settings = useSettingsStore((s) => s.settings)
  const sessions = useSessionStore((s) => s.sessions)
  const machines = useHostAccountsStore((s) => s.machines)
  const machinesLoaded = useHostAccountsStore((s) => s.loaded)
  const inUse = useAgentToolsInUse(active)
  const system = useThisComputerSystem(active)
  const masterOn = settings.conductorToolsEnabled !== false
  const tools = { ...DEFAULT_CONDUCTOR_TOOLS, ...(settings.conductorTools || {}) }
  const thisKind = thisComputerKind(system, typeof window !== 'undefined' ? window.electronPlatform : undefined)

  useEffect(() => {
    if (active && !machinesLoaded) void useHostAccountsStore.getState().load()
  }, [active, machinesLoaded])

  const using = useMemo(() => {
    const out = {} as Record<PageRow, AgentToolMachine[]>
    for (const row of ROWS) {
      const ids = row === 'review' ? AGENT_REVIEW_ROW_KEYS.flatMap((key) => inUse?.[key] ?? []) : inUse?.[row] ?? []
      out[row] = machinesUsing(ids, sessions, machines, thisKind)
    }
    return out
  }, [inUse, sessions, machines, thisKind])

  const save = (updates: Parameters<ReturnType<typeof useSettingsStore.getState>['updateSettings']>[0]) => {
    void useSettingsStore.getState().updateSettings(updates)
  }

  return (
    <PageFrame
      icon={<SpannerIcon size={14} strokeWidth={1.6} />}
      iconAccent="sky"
      title="Agent tools"
      actions={<ToggleSwitch state={masterOn ? 'on' : 'off'} onToggle={() => save({ conductorToolsEnabled: !masterOn })} label="Agent tools" title="Agent tools" />}
      onClose={onClose}
    >
      <div className="max-w-3xl mx-auto p-5">
        <section aria-label="Bundled">
          <div className="flex items-center gap-1.5 h-6 px-1">
            <h2 className="m-0 text-[10px] leading-4 font-medium" style={{ color: 'var(--color-subtext1)' }} data-testid="agent-tools-group-name">Bundled</h2>
            <span className="text-[10px] leading-4 tabular-nums" style={{ color: 'var(--color-overlay1)' }} data-testid="agent-tools-group-count">{ROWS.length}</span>
          </div>
          <div inert={!masterOn} className={masterOn ? undefined : 'opacity-40'} data-testid="agent-tools-list">
            <Tray label="Bundled">
              {ROWS.map((row) => (
                <TrayRow
                  key={row}
                  testId={`agent-tool-${row}`}
                  style={{ display: 'grid', gridTemplateColumns: '16px 104px minmax(0, 1fr) auto', columnGap: 10, minHeight: 44, padding: '6px 12px' }}
                >
                  {ICONS[row]}
                  <span className="min-w-0 truncate text-[13px] leading-5 font-semibold" style={{ color: 'var(--text-primary)' }} data-testid={`agent-tool-${row}-name`}>{NAMES[row]}</span>
                  <span role="list" aria-label="In use" className="flex flex-wrap items-center gap-2 min-w-0 min-h-6">
                    {using[row].map((m) => <MachineChip key={m.key} m={m} />)}
                  </span>
                  <span className="flex items-center justify-end gap-3 min-w-0">
                    {row === 'vision' ? <HostScreenshotsSwitch on={tools.hostTransfer !== false} /> : null}
                    {row === 'review'
                      ? <ReviewSwitches />
                      : row === 'canvas'
                        // 2.1.3-beta.39: Agent Canvas has no switch; it is on
                        // while the master is, and reads Off with it.
                        ? <span className="text-xs" style={{ color: masterOn ? 'var(--text-secondary)' : 'var(--text-muted)' }} data-testid="agent-tool-canvas-state">{masterOn ? 'Always on' : 'Off'}</span>
                        : <ToggleSwitch state={tools.vision !== false ? 'on' : 'off'} onToggle={() => { void writeConductorToolSwitch('vision', tools.vision === false) }} label={NAMES.vision} title={NAMES.vision} />}
                  </span>
                </TrayRow>
              ))}
            </Tray>
          </div>
        </section>
      </div>
    </PageFrame>
  )
}
