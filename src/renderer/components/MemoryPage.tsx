// The Memory page v2 (2.1.3-beta.34, lane MB; the approved "Memory page"
// mockup v2, canvas fd965bf6, owner 2026-12-10, no notes): one tree of what
// Claude Code's memory and rules are on each machine and how they connect:
// a card for This computer, then each machine read through its session
// helper (counts and sizes only), its global rules, one row per project
// memory folder with its rules files, its notes, its memory index against
// the load limit, the sessions running there now and the accounts those
// sessions are on. Search finds by name; Refresh reads every machine again.
//
// Claude Code's memory only: the earlier page's list of each Codex account's
// own memories is not part of this page (its section stays for a later beta).
import React, { useMemo, useState } from 'react'
import PageFrame from './PageFrame'
import { LineButton } from './rows/RowParts'
import { useSessionStore } from '../stores/sessionStore'
import { useAccountProfilesStore, profilesInAddedOrder } from '../stores/accountProfilesStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useRowAccounts } from './MachineRows'
import { remoteAccountRows } from './machines/model'
import { sessionMachine } from '../utils/hostAccounts'
import { goToSession } from '../lib/goToSession'
import type { ProviderId } from '../../shared/types'
import type { MachineKind } from '../../shared/machine-kinds'
import { MemoryTree } from './memory/MemoryTree'
import { useMemoryMap } from './memory/useMemoryMap'
import { HERE, MEMORY_WORDS as W, plural, type TreeAccount, type TreeMachine, type TreeSession } from './memory/memory-tree'
import './memory/memory-page.css'

/** The memory this page shows is Claude Code's: only its sessions load it. */
const MEMORY_PROVIDER: ProviderId = 'claude'

const PLATFORM_KIND: Readonly<Record<string, MachineKind>> = { win32: 'windows', darwin: 'macos', linux: 'linux' }

const memoryIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 2a7 7 0 0 1 7 7c0 2.38-1.19 4.47-3 5.74V17a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-2.26C6.19 13.47 5 11.38 5 9a7 7 0 0 1 7-7z" />
    <line x1="9" y1="21" x2="15" y2="21" />
  </svg>
)

export default function MemoryPage({ onClose, onJumpToSession }: {
  onClose?: () => void
  onOpenSessionLogs?: (sessionId: string) => void
  onJumpToSession?: (sessionId: string) => void
}) {
  const map = useMemoryMap()
  const sessions = useSessionStore((s) => s.sessions)
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const hostByDid = useHostAccountsStore((s) => s.byDid)
  const accountOf = useRowAccounts()
  const [query, setQuery] = useState('')

  // The sessions running now that load this memory: a Claude Code session's
  // tab whose process runs, with its machine, its folder there and its account.
  const running = useMemo<TreeSession[]>(() => sessions.flatMap((s, order): TreeSession[] => {
    if (s.ptyExited || s.neverStarted || s.shellOnly) return []
    if (!(s.provider === undefined || s.provider === MEMORY_PROVIDER)) return []
    const remote = s.sessionType === 'ssh'
    const machine = remote ? sessionMachine(s, map.machines)?.did : HERE
    if (!machine) return []
    const account = accountOf(MEMORY_PROVIDER, s.profileId)
    return [{
      id: s.id,
      name: s.customName?.trim() || s.label,
      machine,
      cwd: remote ? s.sshConfig?.remotePath ?? '' : s.workingDirectory,
      harness: MEMORY_PROVIDER,
      order,
      ...(account ? { account, accountId: s.profileId } : {}),
    }]
  }), [sessions, map.machines, accountOf])

  // Each account this computer holds, named and coloured as the Accounts page does.
  const held = useMemo(() => profilesInAddedOrder(profiles).flatMap((p) => {
    const a = accountOf(MEMORY_PROVIDER, p.id)
    return a ? [{ id: p.id, name: a.name, colour: a.colour }] : []
  }), [profiles, accountOf])

  const machines = useMemo<TreeMachine[]>(() => {
    const here = map.readings[HERE]
    const thisComputer: TreeMachine = {
      id: HERE,
      name: W.thisComputer,
      kind: PLATFORM_KIND[window.electronPlatform ?? ''] ?? 'unknown',
      here: true,
      state: here?.state ?? 'pending',
      read: here?.read ?? null,
      ...(here?.lastReadAt ? { lastReadAt: here.lastReadAt } : {}),
      accounts: held.map((a): TreeAccount => ({ name: a.name, colour: a.colour })),
    }
    const others = map.machines.map((m): TreeMachine => {
      const r = map.readings[m.did]
      const inUse = (id: string) => running.filter((s) => s.machine === m.did && s.accountId === id).length
      const accounts = remoteAccountRows(MEMORY_PROVIDER, hostByDid[m.did], held, inUse).map((a): TreeAccount => ({ name: a.name, colour: a.colour ?? 'var(--text-muted)' }))
      return {
        id: m.did,
        name: m.name,
        kind: m.kind,
        here: false,
        state: r?.state ?? 'pending',
        read: r?.read ?? null,
        ...(r?.lastReadAt ? { lastReadAt: r.lastReadAt } : {}),
        accounts,
      }
    })
    return [thisComputer, ...others]
  }, [map.readings, map.machines, held, hostByDid, running])

  const readCount = machines.filter((m) => m.read).length
  const context = `${plural(machines.length, 'machine')} · ${readCount} read`

  const actions = (
    <>
      <label className="mm-search" data-testid="memory-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></g></svg>
        <input
          type="text"
          value={query}
          placeholder={W.search}
          aria-label={W.search}
          spellCheck={false}
          autoComplete="off"
          data-testid="memory-search-input"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && query) setQuery('') }}
        />
      </label>
      <LineButton onClick={() => { void map.refresh() }} testId="memory-refresh" aria-pressed={map.reading}>{W.refresh}</LineButton>
    </>
  )

  return (
    <PageFrame icon={memoryIcon} iconAccent="lavender" title={W.title} context={context} actions={actions} onClose={onClose} scrollable={false}>
      <div className="mm flex-1 min-h-0 flex" data-reading={map.reading ? '' : undefined} data-testid="memory-page">
        <div className="mm-board">
          <MemoryTree
            machines={machines}
            sessions={running}
            query={query}
            onGoToSession={onJumpToSession ?? goToSession}
            onDeleted={() => { void map.refreshHere() }}
          />
        </div>
      </div>
    </PageFrame>
  )
}
