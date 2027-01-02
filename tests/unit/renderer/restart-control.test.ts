// @vitest-environment jsdom
/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5;
 * D1 to D5): the status line's one Restart, as rules
 * (src/renderer/lib/restartControl.ts) and as a run
 * (src/renderer/lib/restartRun.ts), on every kind of tab.
 *
 * - Its words: Restart; "<Name> update" with an up mark beside it while an
 *   update waits; "Told" with a tick once told; Updating; Restarting. The
 *   word Restart is the same in every state.
 * - Its warning: the session's state (idle, working, idle + N background
 *   tasks), the update chip with its version, the machine on a tab on
 *   another machine; it opens on Tell session while the session works or
 *   runs background tasks, else on Restart.
 * - A real restart on each kind: this computer (and a tab the local session
 *   helper holds) and an SSH tab on the usual path restart the tab; an SSH
 *   tab under tmux ends the tmux session there FIRST, then restarts; a tab
 *   through the session helper asks main to end the program there.
 * - With an update that installs: Updating (an info toast that stays, the
 *   machine named on a tab elsewhere), the install step, then the restart,
 *   then Updated once the new start shows. A failed step ends nothing, says
 *   Update failed with the machine's reason, Retry (no second warning when
 *   idle; the warning when busy) and Restart without update. A session that
 *   must end before its install starts again either way.
 *
 * Mutants this must catch: the tmux end after the kill (or none); a restart
 * before the install step passed; a restart after it failed; no Updated; a
 * Retry that opens a second warning while idle; the update chip without
 * its version; Tell focused while idle; the tab not read again after the
 * tmux end (a tab closed meanwhile starts again, or the stale record is
 * handed to the restart).
 */
import { describe, it, expect, vi } from 'vitest'
import {
  RESTART_WORDS, hasReconnect, restartFace, restartTabKind, stateChipWords, tellWords, waitingUpdate, warningChips, warningFocus,
  type WaitingUpdate,
} from '../../../src/renderer/lib/restartControl'
import { defaultRestartDeps, dropWaitingTell, runRestart, tellSession, UPDATED_MS, type RestartRunDeps, type RestartRunInput } from '../../../src/renderer/lib/restartRun'
import { useTabLinkStore } from '../../../src/renderer/stores/tabLinkStore'

const UPDATE: WaitingUpdate = { name: 'Tool', version: '1.4.0', installs: true }

describe('the control\'s words', () => {
  it('Restart, the update, Told, Updating, Restarting', () => {
    expect(restartFace('idle', null, false)).toEqual({ state: null, word: 'Restart', adapt: false, busy: false })
    expect(restartFace('idle', UPDATE, false)).toEqual({ state: { mark: 'up', text: 'Tool update' }, word: 'Restart', adapt: true, busy: false })
    expect(restartFace('idle', UPDATE, true)).toEqual({ state: { mark: 'tick', text: 'Told' }, word: 'Restart', adapt: true, busy: false })
    expect(restartFace('updating', UPDATE, false)).toMatchObject({ state: null, word: 'Updating', busy: true })
    expect(restartFace('restarting', UPDATE, true)).toMatchObject({ state: null, word: 'Restarting', busy: true })
  })
})

describe('an update that waits', () => {
  const base = { name: 'Tool', kind: 'local' as const, onScreen: false, localInstall: true, machineInstall: false }
  it('a newer release than the one installed, with an install step where it runs', () => {
    expect(waitingUpdate({ ...base, installed: '1.3.0', latest: '1.4.0' })).toEqual({ name: 'Tool', version: '1.4.0', installs: true })
    expect(waitingUpdate({ ...base, installed: '1.4.0', latest: '1.4.0' })).toBeNull()
    expect(waitingUpdate({ ...base, installed: '1.5.0', latest: '1.4.0' })).toBeNull()
    expect(waitingUpdate({ ...base, installed: '1.3.0', latest: '1.4.0', localInstall: false })).toBeNull()
    expect(waitingUpdate({ ...base, installed: '1.3.0' })).toBeNull()
    expect(waitingUpdate({ ...base, installed: '1.3.0', latest: '1.4.0 && id' })).toBeNull()
  })

  it('on another machine: by the machine\'s own version and its session helper', () => {
    expect(waitingUpdate({ ...base, kind: 'remote', machineInstall: true, installed: '1.3.0', latest: '1.4.0' })).toEqual({ name: 'Tool', version: '1.4.0', installs: true })
    expect(waitingUpdate({ ...base, kind: 'ssh', machineInstall: false, installed: '1.3.0', latest: '1.4.0' })).toBeNull()
  })

  it('a release newer than the newest tested one is still applied, and warned', () => {
    expect(waitingUpdate({ ...base, installed: '1.3.0', latest: '1.5.0', maxTested: '1.4.0' })).toEqual({ name: 'Tool', version: '1.5.0', installs: true, untested: true })
    expect(waitingUpdate({ ...base, installed: '1.3.0', latest: '1.4.0', maxTested: '1.4.0' })).toEqual({ name: 'Tool', version: '1.4.0', installs: true })
    expect(warningChips(false, 0, { name: 'Tool', version: '1.5.0', installs: true, untested: true }, null)).toEqual([
      { kind: 'state', text: 'idle' }, { kind: 'update', text: 'Tool 1.5.0' }, { kind: 'untested', text: 'newer than tested' },
    ])
  })

  it('the harness\'s own notice: here a restart alone applies it; elsewhere it installs there too, where it can', () => {
    expect(waitingUpdate({ ...base, onScreen: true })).toEqual({ name: 'Tool', installs: false })
    expect(waitingUpdate({ ...base, kind: 'remote', onScreen: true, machineInstall: true })).toEqual({ name: 'Tool', installs: true })
    expect(waitingUpdate({ ...base, kind: 'ssh', onScreen: true, machineInstall: false })).toEqual({ name: 'Tool', installs: false })
  })
})

describe('the warning', () => {
  it('its chips: the state, the update with its version, the machine', () => {
    expect(warningChips(false, 0, null, null)).toEqual([{ kind: 'state', text: 'idle' }])
    expect(warningChips(true, 0, UPDATE, 'Pi')).toEqual([{ kind: 'state', text: 'working', tone: 'working' }, { kind: 'update', text: 'Tool 1.4.0' }, { kind: 'machine', text: 'Pi' }])
    expect(stateChipWords(false, 1)).toBe('idle + 1 background task')
    expect(stateChipWords(false, 3)).toBe('idle + 3 background tasks')
  })

  it('opens on Tell session while the session works or runs background tasks, else on Restart', () => {
    expect(warningFocus(true, 0, true)).toBe('tell')
    expect(warningFocus(false, 2, true)).toBe('tell')
    expect(warningFocus(false, 0, true)).toBe('restart')
    expect(warningFocus(true, 0, false)).toBe('restart')
  })

  it('Tell session\'s words', () => {
    expect(tellWords(null)).toBe('Restarting soon: stop background agents and commands, write a resume prompt, then say ready.')
    expect(tellWords('Tool')).toBe('Restarting soon to apply the Tool update: stop background agents and commands, write a resume prompt, then say ready.')
  })
})

describe('the tab\'s kind', () => {
  it('this computer, SSH on the usual path, SSH under tmux, through the session helper', () => {
    expect(restartTabKind({ sessionType: 'local' } as any, false)).toBe('local')
    expect(restartTabKind({ sessionType: 'ssh' } as any, false)).toBe('ssh')
    expect(restartTabKind({ sessionType: 'ssh', sshTmuxPersistent: true } as any, false)).toBe('ssh-tmux')
    expect(restartTabKind({ sessionType: 'ssh', sshTmuxPersistent: true } as any, true)).toBe('remote')
  })

  it('Reconnect only beside a tab its machine keeps', () => {
    expect(hasReconnect({ remoteVia: 'helper' }, 'remote')).toBe(true)
    expect(hasReconnect({ remoteVia: 'helper', remoteNotKept: true }, 'remote')).toBe(false)
    expect(hasReconnect({}, 'remote')).toBe(false)
    expect(hasReconnect({ remoteVia: 'helper' }, 'ssh-tmux')).toBe(false)
  })
})

function harness(over: Partial<RestartRunDeps> = {}) {
  const order: string[] = []
  const notices: any[] = []
  let restarted: (() => void) | null = null
  // The tab's run: a restart starts a new one.
  let run = 'run-1'
  const d: RestartRunDeps = {
    session: () => ({ id: 's1', provider: 'tool', status: 'idle' } as any),
    runStamp: vi.fn(() => run),
    install: vi.fn(async () => { order.push('install'); return { ok: true } as const }),
    restartHere: vi.fn((_s, pick) => { order.push(pick ? 'restart-pick' : 'restart'); run = 'run-2'; return true }),
    endTmux: vi.fn(async () => { order.push('end-tmux'); return true }),
    restartOnMachine: vi.fn(async () => { order.push('restart-there'); run = 'run-2'; return { ok: true, message: 'ok' } }),
    endFirst: vi.fn(() => { order.push('end-first') }),
    markRestarting: vi.fn(() => { order.push('restarting') }),
    refreshMachines: vi.fn(async () => { order.push('machines') }),
    whenRestarted: vi.fn((_id, done) => { restarted = done }),
    notify: vi.fn((_id, n) => { notices.push(n) }),
    resolve: vi.fn(),
    setUpdating: vi.fn((_id, on) => { order.push(on ? 'updating' : 'updated') }),
    setEnding: vi.fn((_id, on) => { order.push(on ? 'ending' : 'ended') }),
    neverInstalls: vi.fn(),
    setTold: vi.fn(),
    openWarning: vi.fn(),
    ...over,
  }
  return { d, order, notices, restarted: () => restarted?.() }
}
const input = (over: Partial<RestartRunInput> = {}): RestartRunInput => ({ sessionId: 's1', kind: 'local', update: null, machine: null, endsFirst: false, ...over })

describe('a real restart on each kind of tab', () => {
  it('this computer (node-pty, or held by the local session helper): the tab\'s restart, Restarting', async () => {
    const h = harness()
    expect(await runRestart(input(), h.d)).toBe(true)
    expect(h.order).toEqual(['restart', 'restarting'])
    expect(h.d.install).not.toHaveBeenCalled()
  })

  it('SSH on the usual path: the tab\'s restart (the program ends with its link)', async () => {
    const h = harness()
    await runRestart(input({ kind: 'ssh', machine: 'Pi' }), h.d)
    expect(h.order).toEqual(['restart', 'restarting'])
  })

  it('SSH under tmux: the tmux session there ends FIRST, then the restart', async () => {
    const h = harness()
    await runRestart(input({ kind: 'ssh-tmux', machine: 'Pi' }), h.d)
    expect(h.order).toEqual(['ending', 'end-tmux', 'ended', 'restart', 'restarting'])
  })

  it('SSH under tmux: the restart waits until the end there has finished, however late it is', async () => {
    let finish!: (ended: boolean) => void
    const h = harness({ endTmux: vi.fn(() => new Promise<boolean>((res) => { finish = res })) })
    const run = runRestart(input({ kind: 'ssh-tmux', machine: 'Pi' }), h.d)
    for (let i = 0; i < 6; i++) await Promise.resolve()
    // The end is still on its way: nothing is killed or started again yet,
    // and the control reads Restarting meanwhile (it takes no press).
    expect(h.d.restartHere).not.toHaveBeenCalled()
    expect(h.d.setEnding).toHaveBeenCalledWith('s1', true)
    finish(true)
    expect(await run).toBe(true)
    expect(h.d.restartHere).toHaveBeenCalledTimes(1)
    expect(h.d.setEnding).toHaveBeenLastCalledWith('s1', false)
  })

  it('SSH under tmux: an end that did not finish restarts nothing and says Not restarted', async () => {
    for (const end of [vi.fn(async () => false), vi.fn(async () => { throw new Error('gone') })]) {
      const h = harness({ endTmux: end })
      expect(await runRestart(input({ kind: 'ssh-tmux', machine: 'Pi' }), h.d)).toBe(false)
      expect(h.d.restartHere).not.toHaveBeenCalled()
      expect(h.d.markRestarting).not.toHaveBeenCalled()
      expect(h.notices.at(-1)).toMatchObject({ text: RESTART_WORDS.notRestarted, tone: 'error', where: 'Pi' })
      expect(h.d.setEnding).toHaveBeenLastCalledWith('s1', false)
    }
  })

  it('SSH under tmux: a tab closed while the end is on its way restarts nothing, says nothing, and the control is released', async () => {
    let finish!: (ended: boolean) => void
    let open = true
    const tab = { id: 's1', provider: 'tool', status: 'idle' } as any
    const h = harness({
      session: () => (open ? tab : undefined),
      endTmux: vi.fn(() => new Promise<boolean>((res) => { finish = res })),
    })
    const run = runRestart(input({ kind: 'ssh-tmux', machine: 'Pi' }), h.d)
    for (let i = 0; i < 6; i++) await Promise.resolve()
    expect(h.d.endTmux).toHaveBeenCalledTimes(1)
    // The user closes the tab while the End is still running there; the End
    // then finishes (and a failed one would end the same way).
    open = false
    finish(true)
    expect(await run).toBe(false)
    expect(h.d.restartHere).not.toHaveBeenCalled()
    expect(h.d.markRestarting).not.toHaveBeenCalled()
    expect(h.notices).toEqual([])
    expect(h.d.setEnding).toHaveBeenLastCalledWith('s1', false)
    // The same when that End did not finish: no notice on a tab that is gone.
    open = true
    const h2 = harness({
      session: () => (open ? tab : undefined),
      endTmux: vi.fn(async () => { open = false; return false }),
    })
    expect(await runRestart(input({ kind: 'ssh-tmux', machine: 'Pi' }), h2.d)).toBe(false)
    expect(h2.notices).toEqual([])
    expect(h2.d.restartHere).not.toHaveBeenCalled()
  })

  it('SSH under tmux: the restart is handed the tab as it is after the end, not as it was before', async () => {
    const before = { id: 's1', provider: 'tool', status: 'idle', name: 'before' } as any
    const after = { id: 's1', provider: 'tool', status: 'idle', name: 'after' } as any
    let now = before
    const h = harness({ session: () => now, endTmux: vi.fn(async () => { now = after; return true }) })
    expect(await runRestart(input({ kind: 'ssh-tmux', machine: 'Pi' }), h.d)).toBe(true)
    expect(h.d.restartHere).toHaveBeenCalledWith(after, false)
  })

  it('through the session helper: main is asked to end the program there; the tab\'s restart is never the plain one', async () => {
    const h = harness()
    await runRestart(input({ kind: 'remote', machine: 'Pi' }), h.d)
    expect(h.order).toEqual(['restart-there', 'restarting'])
    expect(h.d.restartHere).not.toHaveBeenCalled()
  })

  it('a pick is handed on', async () => {
    const h = harness()
    await runRestart(input({ pick: true }), h.d)
    expect(h.order).toEqual(['restart-pick', 'restarting'])
  })

  it('a refused restart says so and is not marked Restarting', async () => {
    const h = harness({ restartHere: vi.fn(() => false) })
    expect(await runRestart(input(), h.d)).toBe(false)
    expect(h.d.markRestarting).not.toHaveBeenCalled()
    expect(h.notices.at(-1).text).toBe(RESTART_WORDS.notRestarted)
  })
})

describe('with an update that installs', () => {
  it('Updating (stays, the machine named), the install step, the restart, then Updated for 3.2 s', async () => {
    const h = harness()
    await runRestart(input({ kind: 'remote', update: UPDATE, machine: 'Pi' }), h.d)
    expect(h.order).toEqual(['updating', 'install', 'updated', 'machines', 'restart-there', 'restarting'])
    expect(h.notices[0]).toMatchObject({ text: 'Updating Tool', tone: 'info', icon: 'up', ms: null, where: 'Pi' })
    expect(h.d.install).toHaveBeenCalledWith({ sessionId: 's1', providerId: 'tool' })
    // Updated only once the tab is back: until then the last word is Updating.
    expect(h.notices.map((n) => n.text)).toEqual(['Updating Tool'])
    h.restarted()
    expect(h.notices.at(-1)).toMatchObject({ text: 'Updated', hint: ['Tool 1.4.0'], tone: 'ok', ms: UPDATED_MS })
    // The mockup's Updated names no machine.
    expect(h.notices.at(-1).where).toBeUndefined()
  })

  it('the notices said before the restart carry the tab\'s run, so the restart takes them with it', async () => {
    const h = harness()
    await runRestart(input({ kind: 'remote', update: UPDATE, machine: 'Pi' }), h.d)
    expect(h.notices[0]).toMatchObject({ text: 'Updating Tool', run: 'run-1' })
    const failed = harness({ install: vi.fn(async () => ({ ok: false as const, reason: 'No answer', line: 'x' })) })
    await runRestart(input({ update: UPDATE }), failed.d)
    // Update failed stays until it is answered, or until a restart of the tab.
    expect(failed.notices.at(-1)).toMatchObject({ text: 'Update failed', run: 'run-1' })
  })

  it('a session ended for its install that failed: Update failed is said on the run that started again', async () => {
    const h = harness({ install: vi.fn(async () => ({ ok: false as const, reason: 'File in use', line: 'EBUSY' })) })
    await runRestart(input({ update: UPDATE, endsFirst: true }), h.d)
    expect(h.notices.at(-1)).toMatchObject({ text: 'Update failed', run: 'run-2' })
  })

  it('an SSH tab on the usual path names its machine to the step', async () => {
    const h = harness()
    await runRestart(input({ kind: 'ssh', update: UPDATE, machine: 'Pi', did: 'd'.repeat(32) }), h.d)
    expect(h.d.install).toHaveBeenCalledWith({ sessionId: 's1', providerId: 'tool', did: 'd'.repeat(32) })
  })

  it('here, no machine chip', async () => {
    const h = harness()
    await runRestart(input({ update: UPDATE, machine: 'ignored' }), h.d)
    expect(h.notices[0].where).toBeUndefined()
    // Nothing on another machine changed: its records are not read again.
    expect(h.d.refreshMachines).not.toHaveBeenCalled()
  })

  it('an update that does not install (the harness updated itself here): no step, the restart, then Updated', async () => {
    const h = harness()
    await runRestart(input({ update: { name: 'Tool', installs: false } }), h.d)
    expect(h.order).toEqual(['restart', 'restarting'])
    expect(h.notices).toEqual([])
    h.restarted()
    expect(h.notices.at(-1)).toMatchObject({ text: 'Updated', hint: ['Tool'] })
  })

  it('a failed step ends nothing: Update failed, the reason, the line, Retry and Restart without update', async () => {
    const h = harness({ install: vi.fn(async () => ({ ok: false as const, reason: 'Permission denied', line: 'EACCES there' })) })
    expect(await runRestart(input({ kind: 'remote', update: UPDATE, machine: 'Pi' }), h.d)).toBe(false)
    expect(h.d.restartOnMachine).not.toHaveBeenCalled()
    expect(h.d.markRestarting).not.toHaveBeenCalled()
    expect(h.d.refreshMachines).not.toHaveBeenCalled()
    const n = h.notices.at(-1)
    expect(n).toMatchObject({ text: 'Update failed', hint: ['Permission denied'], tone: 'error', ms: null, where: 'Pi', copy: 'EACCES there' })
    expect(n.action.label).toBe('Retry')
    expect(n.menu.map((m: any) => m.label)).toEqual(['Restart without update'])
    // Retry, idle: the step again, no warning.
    n.action.run()
    await Promise.resolve(); await Promise.resolve()
    expect(h.d.install).toHaveBeenCalledTimes(2)
    expect(h.d.openWarning).not.toHaveBeenCalled()
  })

  it('Retry while the session is busy opens the warning instead', async () => {
    const h = harness({ install: vi.fn(async () => ({ ok: false as const, reason: 'No answer', line: 'x' })) })
    await runRestart(input({ update: UPDATE, busy: () => true }), h.d)
    h.notices.at(-1).action.run()
    expect(h.d.openWarning).toHaveBeenCalledWith('s1')
    expect(h.d.install).toHaveBeenCalledTimes(1)
  })

  it('"Restart without update": the restart alone while the session is idle', async () => {
    const h = harness({ install: vi.fn(async () => ({ ok: false as const, reason: 'No answer', line: 'x' })) })
    await runRestart(input({ update: UPDATE, busy: () => false }), h.d)
    h.notices.at(-1).menu[0].run()
    await Promise.resolve(); await Promise.resolve()
    expect(h.d.install).toHaveBeenCalledTimes(1)
    expect(h.d.restartHere).toHaveBeenCalledTimes(1)
    expect(h.d.openWarning).not.toHaveBeenCalled()
  })

  it('"Restart without update" while the session is busy opens the same warning, as it is, and restarts nothing', async () => {
    const h = harness({ install: vi.fn(async () => ({ ok: false as const, reason: 'No answer', line: 'x' })) })
    await runRestart(input({ update: UPDATE, busy: () => true }), h.d)
    h.notices.at(-1).menu[0].run()
    await Promise.resolve(); await Promise.resolve()
    expect(h.d.openWarning).toHaveBeenCalledWith('s1', { asIs: true })
    expect(h.d.restartHere).not.toHaveBeenCalled()
    expect(h.d.install).toHaveBeenCalledTimes(1)
  })

  it('a session that ends before its install: ended first, and started again even when the step failed', async () => {
    const ok = harness()
    await runRestart(input({ update: UPDATE, endsFirst: true }), ok.d)
    expect(ok.order).toEqual(['updating', 'end-first', 'install', 'updated', 'restart', 'restarting'])
    const failed = harness({ install: vi.fn(async () => { failed.order.push('install'); return { ok: false as const, reason: 'File in use', line: 'EBUSY' } }) })
    await runRestart(input({ update: UPDATE, endsFirst: true }), failed.d)
    expect(failed.order).toEqual(['updating', 'end-first', 'install', 'updated', 'restart', 'restarting'])
    expect(failed.notices.some((n) => n.text === 'Update failed')).toBe(true)
  })

  it('an install the app has no updater for is remembered where it ran; any other failure is not', async () => {
    for (const reason of ['Unknown install', 'Installer only']) {
      const h = harness({ install: vi.fn(async () => ({ ok: false as const, reason, line: reason })) })
      await runRestart(input({ kind: 'remote', update: UPDATE, machine: 'Pi', installKey: 'm1|tool' }), h.d)
      expect(h.d.neverInstalls, reason).toHaveBeenCalledWith('m1|tool')
    }
    const h = harness({ install: vi.fn(async () => ({ ok: false as const, reason: 'Permission denied', line: 'EACCES' })) })
    await runRestart(input({ kind: 'remote', update: UPDATE, machine: 'Pi', installKey: 'm1|tool' }), h.d)
    expect(h.d.neverInstalls).not.toHaveBeenCalled()
  })

  it('an install that throws is a failure with No answer', async () => {
    const h = harness({ install: vi.fn(async () => { throw new Error('gone') }) })
    await runRestart(input({ update: UPDATE }), h.d)
    expect(h.notices.at(-1)).toMatchObject({ text: 'Update failed', hint: ['No answer'], copy: 'gone' })
  })
})

describe('Tell session', () => {
  it('types the heads-up, and marks Told for the tab\'s run', async () => {
    const setTold = vi.fn(); const notify = vi.fn()
    const submit = vi.fn(async () => ({ outcome: 'sent' as const }))
    expect(await tellSession('s1', 'Tool', 'run-1', { setTold, notify }, submit)).toBe(true)
    expect(submit).toHaveBeenCalledWith({ sessionId: 's1', text: tellWords('Tool') }, expect.any(Function))
    expect(setTold).toHaveBeenCalledWith('s1', 'run-1')
  })

  it('written before the answer: May already be sent, the bar\'s words, and no Told', async () => {
    const setTold = vi.fn(); const notify = vi.fn()
    expect(await tellSession('s1', null, 'run-1', { setTold, notify }, async () => ({ outcome: 'not-sent', reason: 'prompt-on-screen', typed: true } as any))).toBe(false)
    expect(setTold).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith('s1', expect.objectContaining({ text: 'May already be sent' }))
  })

  it('not sent: Not told, and no Told', async () => {
    const setTold = vi.fn(); const notify = vi.fn()
    expect(await tellSession('s1', null, 'run-1', { setTold, notify }, async () => ({ outcome: 'not-sent', reason: 'session-gone' } as any))).toBe(false)
    expect(setTold).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith('s1', expect.objectContaining({ text: 'Not told' }))
  })
})

describe('Updated waits for the tab to be live again', () => {
  it('is said once the link is live, not while it re-attaches', () => {
    const done = vi.fn()
    useTabLinkStore.setState({ links: { s9: 'restarting' } })
    defaultRestartDeps.whenRestarted('s9', done)
    useTabLinkStore.getState().set('s9', 'attaching')
    expect(done).not.toHaveBeenCalled()
    useTabLinkStore.getState().set('s9', null)
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('a restart that ends with its link off says no Updated, then or later', () => {
    const done = vi.fn()
    useTabLinkStore.setState({ links: { s8: 'restarting' } })
    defaultRestartDeps.whenRestarted('s8', done)
    useTabLinkStore.getState().set('s8', 'off')
    useTabLinkStore.getState().set('s8', null)
    expect(done).not.toHaveBeenCalled()
  })
})

// 2.1.3-beta.34 (FL2): the End a Restart sends first says it is a Restart's,
// so main marks the Restart before End runs and the tab's ssh client, which
// exits on its own once its tmux session ends, reads as restarted there, not
// ended (pty-manager endSshRemoteForRestart). Mutation to prove this can
// fail: send the bare id again (the End-vs-Leave dialog's End).
describe('a tab under tmux: the End its Restart sends', () => {
  it('names the tab and the Restart, and only a completed End lets the restart go on', async () => {
    const endRemote = vi.fn(async () => ({ outcome: 'completed' }))
    const before = (window as unknown as { electronAPI?: unknown }).electronAPI
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { ssh: { endRemote } }
    try {
      expect(await defaultRestartDeps.endTmux('s7')).toBe(true)
      expect(endRemote).toHaveBeenCalledWith({ sessionId: 's7', restart: true })
      endRemote.mockResolvedValueOnce({ outcome: 'failed' })
      expect(await defaultRestartDeps.endTmux('s7')).toBe(false)
    } finally {
      ;(window as unknown as { electronAPI: unknown }).electronAPI = before
    }
  })
})

describe('Tell session while the heads-up waits for a turn to end (2.1.3-beta.42, #853)', () => {
  /** A door that says it waits, and is answered when the test says. */
  function waitingDoor() {
    const drop = vi.fn()
    let answer!: (r: any) => void
    const submit = vi.fn((_a: unknown, onWaiting?: (drop: () => void) => void) => {
      onWaiting!(drop)
      return new Promise<any>((r) => { answer = r })
    })
    return { drop, submit, answer: (r: unknown) => answer(r) }
  }

  it('says so on the tab until it went', async () => {
    const d = waitingDoor()
    const setTold = vi.fn(); const notify = vi.fn(); const resolve = vi.fn()
    const told = tellSession('s9', 'Tool', 'run-1', { setTold, notify, resolve }, d.submit)
    expect(notify).toHaveBeenCalledWith('s9', expect.objectContaining({ text: expect.stringMatching(/^Waiting for /), tone: 'info', ms: null, run: 'run-1' }))
    // A second press while it waits types nothing more and marks nothing.
    expect(await tellSession('s9', 'Tool', 'run-1', { setTold, notify, resolve }, d.submit)).toBe(false)
    expect(d.submit).toHaveBeenCalledTimes(1)
    expect(setTold).not.toHaveBeenCalled()
    d.answer({ outcome: 'sent' })
    expect(await told).toBe(true)
    expect(setTold).toHaveBeenCalledWith('s9', 'run-1')
    expect(resolve).toHaveBeenCalledWith('s9', expect.any(String))
    expect(d.drop).not.toHaveBeenCalled()
  })

  it('dropped while it waits: taken back, and nothing more is said of it', async () => {
    const d = waitingDoor()
    const setTold = vi.fn(); const notify = vi.fn(); const resolve = vi.fn()
    const told = tellSession('s8', null, 'run-1', { setTold, notify, resolve }, d.submit)
    dropWaitingTell('s8')
    dropWaitingTell('s8')
    expect(d.drop).toHaveBeenCalledTimes(1)
    expect(resolve).toHaveBeenCalledTimes(1)
    d.answer({ outcome: 'not-sent', reason: 'session-gone' })
    expect(await told).toBe(false)
    expect(setTold).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledTimes(1)
  })
})

describe('Tell session while the heads-up is being typed (2.1.3-beta.45, #904)', () => {
  it('says it waits and offers no take-back: dropped, it still goes and is marked told', async () => {
    const drop = vi.fn()
    let tell!: (d: (() => void) | null) => void
    let answer!: (r: any) => void
    const submit = vi.fn((_a: unknown, onWaiting?: (d: (() => void) | null) => void) => { tell = onWaiting!; return new Promise<any>((r) => { answer = r }) })
    const setTold = vi.fn(); const notify = vi.fn(); const resolve = vi.fn()
    const told = tellSession('s7', null, 'run-1', { setTold, notify, resolve }, submit)
    // Waiting for a turn first, then being typed: the way to take it back goes.
    tell(drop)
    tell(null)
    expect(notify).toHaveBeenLastCalledWith('s7', expect.objectContaining({ text: expect.stringMatching(/^Waiting for /) }))
    dropWaitingTell('s7')
    expect(drop).not.toHaveBeenCalled()
    answer({ outcome: 'sent' })
    expect(await told).toBe(true)
    expect(setTold).toHaveBeenCalledWith('s7', 'run-1')
  })
})
