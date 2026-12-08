// @vitest-environment jsdom
//
// The Machines page's other machines (2.1.3-beta.32, lane L6; planning #540
// and #551, the approved mockup "Accounts and Machines" v3): each machine a
// tile, two to a row and one under 600 px of list; its state in a word
// (Reachable, Needs Check with its Check, Not reachable, Checking); the
// contexts in place of the filter bar, each with its count; its stamps; its
// name renamed in place; and its bar (Needs Check, Name and Address,
// Running, Accounts, Connection, Software with the Claude Code and Codex
// versions and Last seen with Check; Remove in the head's menu, asked first).
// A record a beta.31 or stable build saved under a config's name shows the
// host's name from its first Check on.
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { $, $$, click, fakeWidth, flush, install, key, machine, mount, pick, remoteState, rerender, tool, type, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { harnessesOf, connectionRowsOf, needsCheckOf } = await import('../../../src/renderer/components/RemoteMachinesSection')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')

const ONE = machine({ did: '1'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' })
const TWO = machine({ did: '2'.repeat(32), label: 'lab-pi', target: 'pi@lab-pi.lan:22', kind: 'pi', os: 'Raspberry Pi OS 13', arch: 'arm64', board: 'Raspberry Pi 5' })
const CHECK = machine({ did: '3'.repeat(32), label: 'mini', target: 'me@mini.lan:22', checked: false, lastCheckCode: 'other-helper' })
const DOWN = machine({ did: '4'.repeat(32), label: 'old-nas', target: 'admin@old-nas.lan:2222', reachable: false, lastCheckCode: 'no-answer' })

const page = (active = true) => <MachinesPage active={active} />
const cards = () => $$('remote-machine')
const card = (did: string) => cards().find((c) => c.dataset.did === did) ?? null
const inCard = (did: string, id: string) => card(did)?.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const toastText = () => visible($('machines-toast'))
const toastOk = () => $('machines-toast')?.querySelector('[data-ok]')?.getAttribute('data-ok')

beforeEach(() => { delete (globalThis as any).ResizeObserver })
afterEach(() => unmount())

describe('the other machines\' cards', () => {
  it('two to a row on a wide list, one under 600 px; This computer stays full width above them', async () => {
    const width = fakeWidth(900)
    install({ remote: remoteState([ONE, TWO, CHECK]) })
    await mount(page())
    expect($('remote-machines')?.dataset.cols).toBe('2')
    expect($('remote-machine-list')?.dataset.cols).toBe('2')
    expect(card(ONE.did)?.dataset.layout).toBe('tile')
    expect($('machines-this-section')?.parentElement).toBe($('machines-list'))
    await width.set(560)
    expect($('remote-machines')?.dataset.cols).toBe('1')
    expect($('remote-machine-list')?.dataset.cols).toBe('1')
    // One column: the head and its sessions share the first line, the stamps under both.
    expect(card(ONE.did)?.dataset.layout).toBe('row')
    await width.set(600)
    expect($('remote-machines')?.dataset.cols).toBe('2')
    width.restore()
  })

  it("the width it goes by is the cards' own: the list's box less its padding, from the first reading on", async () => {
    const { useListWidth } = await import('../../../src/renderer/components/machines/Cards')
    const seen: number[] = []
    const rect = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      return this.dataset.testid === 'probe' ? ({ width: 640, height: 400, top: 0, left: 0, right: 640, bottom: 400, x: 0, y: 0, toJSON: () => ({}) } as DOMRect) : rect.call(this)
    }
    function Probe() {
      const ref = React.useRef<HTMLDivElement>(null)
      seen.push(useListWidth(ref))
      return <div ref={ref} data-testid="probe" style={{ paddingLeft: 24, paddingRight: 24 }} />
    }
    try { await mount(<Probe />) } finally { HTMLElement.prototype.getBoundingClientRect = rect }
    // 640 px of box, 24 px of padding each side: 592 px of cards, so one column.
    expect(seen.at(-1)).toBe(592)
  })

  it('each card: the machine\'s own name, its state word, its facts, its stamps and its accounts count', async () => {
    install({ remote: remoteState([{ ...TWO, tools: { at: 1, tools: [tool({ tool: 'docker' }), tool({ tool: 'podman', running: false })] } }]) })
    await mount(page())
    expect(visible(inCard(TWO.did, 'remote-machine-name'))).toBe('lab-pi')
    expect(visible(inCard(TWO.did, 'remote-machine-state'))).toBe('Reachable')
    expect(visible(inCard(TWO.did, 'remote-machine-facts'))).toBe('Raspberry Pi OS 13 arm64 Raspberry Pi 5')
    expect(visible(inCard(TWO.did, 'remote-machine-tools-docker'))).toBe('Docker')
    expect(inCard(TWO.did, 'remote-machine-tools-podman')?.dataset.off).toBe('true')
    expect(card(TWO.did)?.getAttribute('aria-label')).toBe('lab-pi, Reachable')
    expect(document.body.textContent).toContain('2 machines · 0 sessions running')
  })

  it('each state in its word: Needs Check carries its own Check; Not reachable dims its mark; a Check that runs reads Checking', async () => {
    let checked: () => void = () => {}
    const f = install({ remote: remoteState([ONE, CHECK, DOWN]) })
    f.remote.check.mockImplementation(() => new Promise((r) => { checked = () => r({ ok: true, message: '' }) }))
    await mount(page())
    expect(cards().map((c) => c.dataset.state)).toEqual(['reachable', 'check', 'down'])
    expect(visible(inCard(CHECK.did, 'remote-machine-state'))).toBe('Needs Check')
    expect(inCard(ONE.did, 'remote-machine-check')).toBeNull()
    expect(inCard(DOWN.did, 'remote-machine-check')).toBeNull()
    expect(card(DOWN.did)?.querySelector('[data-testid="machine-mark"]')?.getAttribute('data-dim')).toBe('true')
    expect(visible(inCard(DOWN.did, 'remote-machine-state'))).toBe('Not reachable')
    await click(inCard(CHECK.did, 'remote-machine-check'))
    expect(f.remote.check).toHaveBeenCalledWith(CHECK.did)
    expect(visible(inCard(CHECK.did, 'remote-machine-state'))).toBe('Checking')
    // The Check's own button does not open the bar.
    expect($('machines-bar')).toBeNull()
    checked()
    await flush()
    expect(toastText()).toBe('Checked')
  })

  it('the contexts: All, Reachable, Needs Check, Not reachable, each with its count; a context with none reads No machines match', async () => {
    install({ remote: remoteState([ONE, TWO, CHECK]) })
    await mount(page())
    const counts = ['all', 'reachable', 'check', 'down'].map((k) => visible($(`machines-context-${k}`)))
    expect(counts).toEqual(['All 3', 'Reachable 2', 'Needs Check 1', 'Not reachable 0'])
    expect($('machines-context-all')?.getAttribute('aria-selected')).toBe('true')
    await click($('machines-context-check'))
    expect(cards().map((c) => c.dataset.did)).toEqual([CHECK.did])
    await click($('machines-context-down'))
    expect(cards()).toHaveLength(0)
    expect(visible($('machines-no-match'))).toBe('No machines match')
    await click($('machines-context-all'))
    expect(cards()).toHaveLength(3)
  })

  it('a machine under Check stays in its context until the Check settles', async () => {
    const f = install({ remote: remoteState([ONE, CHECK]) })
    f.remote.check.mockImplementation(() => new Promise(() => {}))
    await mount(page())
    await click($('machines-context-check'))
    await click(inCard(CHECK.did, 'remote-machine-check'))
    expect(cards().map((c) => c.dataset.did)).toEqual([CHECK.did])
  })

  it('remote sessions off: Remote sessions off, with Turn on; none added: No other machines; not in this build: Not available, with its line', async () => {
    const update = vi.fn(async () => {})
    const was = useSettingsStore.getState().updateSettings
    useSettingsStore.setState({ updateSettings: update } as never)
    install({ remote: remoteState([ONE], { switchOn: false }) })
    await mount(page())
    expect(visible($('remote-off'))).toBe('Remote sessions off Turn on')
    expect(($('remote-add') as HTMLButtonElement).disabled).toBe(true)
    await click($('remote-turn-on'))
    expect(update).toHaveBeenCalledWith({ remoteSessionsThroughHelper: true })
    useSettingsStore.setState({ updateSettings: was } as never)
    unmount()
    install({ remote: remoteState([]) })
    await mount(page())
    expect(visible($('remote-none'))).toBe('No other machines')
    expect($('machines-contexts')).toBeNull()
    unmount()
    install({ remote: remoteState([], { available: false, bundledCode: 'no-host-helper' }) })
    await mount(page())
    expect(visible($('remote-not-available'))).toBe('Not available No helper for other machines in this build')
  })
})

describe('rename in place', () => {
  it('the pencil swaps the name for a field: Enter keeps the new name at once and renames it; Escape puts it back', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(inCard(ONE.did, 'remote-machine-rename'))
    const field = inCard(ONE.did, 'remote-machine-name-input') as HTMLInputElement
    expect(document.activeElement).toBe(field)
    expect(field.value).toBe('build-box')
    expect($('machines-bar')).toBeNull()
    await type(field, 'ci runner')
    await key(field, 'Enter')
    expect(f.remote.rename).toHaveBeenCalledWith(ONE.did, 'ci runner')
    expect(visible(inCard(ONE.did, 'remote-machine-name'))).toBe('ci runner')
    expect(toastText()).toBe('Renamed')
    await click(inCard(ONE.did, 'remote-machine-rename'))
    await type(inCard(ONE.did, 'remote-machine-name-input'), 'other')
    await key(inCard(ONE.did, 'remote-machine-name-input'), 'Escape')
    expect(f.remote.rename).toHaveBeenCalledTimes(1)
    expect(inCard(ONE.did, 'remote-machine-name-input')).toBeNull()
  })

  it('an empty name gives the machine its own name back (its host\'s)', async () => {
    const f = install({ remote: remoteState([{ ...ONE, label: 'mine', hostName: 'build-box', customName: true }]) })
    await mount(page())
    await click(inCard(ONE.did, 'remote-machine-rename'))
    await type(inCard(ONE.did, 'remote-machine-name-input'), '   ')
    await key(inCard(ONE.did, 'remote-machine-name-input'), 'Enter')
    expect(f.remote.rename).toHaveBeenCalledWith(ONE.did, '')
    expect(visible(inCard(ONE.did, 'remote-machine-name'))).toBe('build-box')
  })

  it('a rename main refuses toasts its reason', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.rename.mockImplementation(async () => ({ ok: false, message: 'x', messageCode: 'name-refused', messageData: 'too long' }))
    await mount(page())
    await click($('remote-machine'))
    const field = $('machines-bar-name') as HTMLInputElement
    await type(field, 'x'.repeat(10))
    await key(field, 'Enter')
    expect(toastOk()).toBe('false')
    expect(toastText()).toContain('too long')
  })

  it('a record a beta.31 or stable build saved under a config\'s name shows its host\'s name once its first Check has run', async () => {
    const old = { ...CHECK, label: 'Saved Config Name', hostName: undefined, customName: undefined }
    const f = install({ remote: remoteState([old]) })
    await mount(page())
    expect(visible(inCard(CHECK.did, 'remote-machine-name'))).toBe('Saved Config Name')
    f.remote.state.mockImplementation(async () => remoteState([{ ...CHECK, checked: true, lastCheckCode: undefined, label: 'mini', hostName: 'mini' }]))
    await click(inCard(CHECK.did, 'remote-machine-check'))
    expect(visible(inCard(CHECK.did, 'remote-machine-name'))).toBe('mini')
    expect(visible(inCard(CHECK.did, 'remote-machine-state'))).toBe('Reachable')
  })
})

describe('another machine\'s bar', () => {
  it('opens from its card: its dot and state in the head; Name and Address; Running, Accounts, Connection, Software', async () => {
    install({ remote: remoteState([{ ...DOWN, persistentCode: 'persistent-off', persistentTone: 'warn', helperVersion: '0.4.1', claudeVersion: '2.1.0', codexVersion: '0.9.2' }]) })
    await mount(page())
    await click(card(DOWN.did))
    expect(visible($('machines-bar-title'))).toBe('old-nas')
    expect(visible($('machines-bar-state'))).toBe('Not reachable')
    expect($('machines-bar-lead')?.querySelector('[data-tone]')?.getAttribute('data-tone')).toBe('red')
    expect(($('machines-bar-name') as HTMLInputElement).value).toBe('old-nas')
    expect(visible($('machines-bar-address'))).toBe('Address admin@old-nas.lan:2222')
    // Section 3.4: Not reachable, when it last answered, Check.
    expect(visible($('machines-bar-needs-check'))).toBe('Not reachable Last seen just now Check')
    expect($('machines-bar-needs-check-line')?.querySelector('[data-copy="data"]')?.textContent).toBe('just now')
    expect(visible($('machines-bar-running-empty'))).toBe('No sessions')
    expect(visible($('machines-bar-connection-persistent-off'))).toBe('SSH Persistent Off')
    expect(visible($('machines-bar-helper'))).toBe('Helper 0.4.1')
    expect(visible($('machines-bar-harness-claude'))).toBe('2.1.0')
    expect(visible($('machines-bar-harness-codex'))).toBe('0.9.2')
    expect(visible($('machines-bar-seen'))).toMatch(/^Last seen \S/)
  })

  it('Needs Check at the top with its reason and Check; Check from the bar toasts Checked, or its reason', async () => {
    const f = install({ remote: remoteState([CHECK]) })
    await mount(page())
    await click(card(CHECK.did))
    expect(visible($('machines-bar-needs-check'))).toBe('Needs Check Helper file differs from this build Check')
    await click($('machines-bar-check'))
    expect(f.remote.check).toHaveBeenCalledWith(CHECK.did)
    expect(toastText()).toBe('Checked')
    f.remote.check.mockImplementation(async () => ({ ok: false, message: 'x', messageCode: 'no-answer' }))
    await click($('machines-bar-needs-check-button'))
    expect(toastText()).toBe('No answer')
    expect(toastOk()).toBe('false')
  })

  it('Remove asks first, Keep it focused; Remove removes it, toasts Removed and closes the bar', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(card(ONE.did))
    await click(await pick($('machines-bar-menu'), 'remove'))
    expect(visible($('machines-remove-question-text'))).toBe('Remove build-box?')
    expect(document.activeElement).toBe($('machines-remove-question-keep'))
    await click($('machines-remove-question-keep'))
    expect($('machines-remove-question')).toBeNull()
    expect(f.remote.remove).not.toHaveBeenCalled()
    await click(await pick($('machines-bar-menu'), 'remove'))
    f.remote.state.mockImplementation(async () => remoteState([]))
    await click($('machines-remove-question-confirm'))
    expect(f.remote.remove).toHaveBeenCalledWith(ONE.did)
    expect(toastText()).toBe('Removed')
    expect($('machines-bar')).toBeNull()
  })

  it('Remove of a machine that does not answer says so, and Remove anyway forgets it here', async () => {
    const f = install({ remote: remoteState([DOWN]) })
    f.remote.remove.mockImplementationOnce(async () => ({ ok: false, notAnswering: true, message: 'x' }))
    await mount(page())
    await click(card(DOWN.did))
    await click(await pick($('machines-bar-menu'), 'remove'))
    await click($('machines-remove-question-confirm'))
    expect(visible($('machines-remove-question-line'))).toBe('Not reachable: its helper stays there')
    expect(visible($('machines-remove-question-confirm'))).toBe('Remove anyway')
    expect(document.activeElement).toBe($('machines-remove-question-keep'))
    await click($('machines-remove-question-confirm'))
    expect(f.remote.remove).toHaveBeenLastCalledWith(DOWN.did, { forget: true })
    expect(toastText()).toBe('Removed')
  })

  it('Remove is held back while tabs are open there, saying how many', async () => {
    install({ remote: remoteState([{ ...ONE, inUse: 2 }]) })
    await mount(page())
    await click(card(ONE.did))
    const item = await pick($('machines-bar-menu'), 'remove')
    expect(item.disabled).toBe(true)
    expect(visible($('machines-bar-menu-remove-why'))).toBe('2 tabs open')
  })

  it('renaming in the bar\'s Name field renames it on Enter, and Escape puts the name back', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(card(ONE.did))
    const field = $('machines-bar-name') as HTMLInputElement
    await type(field, 'renamed')
    await key(field, 'Escape')
    expect(field.value).toBe('build-box')
    await type(field, 'renamed')
    await key(field, 'Enter')
    expect(f.remote.rename).toHaveBeenCalledWith(ONE.did, 'renamed')
  })

  it('a machine removed elsewhere closes its bar at the next read', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(card(ONE.did))
    f.remote.state.mockImplementation(async () => remoteState([]))
    await rerender(page(false))
    await rerender(page(true))
    expect($('machines-bar')).toBeNull()
  })
})

describe('what the bar reads of a machine', () => {
  it('the assistants: Claude Code and Codex by version; no build for that machine, or Claude Code not found, as their lines', () => {
    expect(harnessesOf({ claudeVersion: '2.1.0', codexVersion: '0.9.2' })).toEqual([
      { provider: 'claude', name: 'Claude Code', version: '2.1.0' },
      { provider: 'codex', name: 'Codex', version: '0.9.2' },
    ])
    expect(harnessesOf({ noCliNote: 'x' }).map((h) => [h.provider, h.code])).toEqual([['claude', 'no-cli-build'], ['codex', 'no-cli-build']])
    expect(harnessesOf({ noClaudeNote: 'x', codexVersion: '0.9.2' }).map((h) => [h.provider, h.code ?? h.version])).toEqual([['claude', 'no-claude'], ['codex', '0.9.2']])
    expect(harnessesOf({})).toEqual([])
  })

  it('Connection: SSH Persistent, a WSL distribution\'s sessions, and sessions not listed; nothing while remote sessions are off', () => {
    const m = { persistentCode: 'persistent-kept' as const, persistentTone: 'none' as const, wslNote: 'x' }
    expect(connectionRowsOf(m, true, { did: 'd', ok: false, why: 'timed out' }).map((r) => [r.code, r.warn ?? false])).toEqual([['persistent-kept', false], ['wsl', false], ['sessions-not-listed', true]])
    expect(connectionRowsOf(m, false, undefined)).toEqual([])
  })

  it('why it needs a Check: its last Check\'s code and data, else its detail as data; none while it is reachable', () => {
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false }, lastCheckCode: 'other-helper' }, 'check')).toEqual({ code: 'other-helper' })
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false, detail: 'refused' } }, 'down')).toEqual({ data: 'refused' })
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false, detail: 'refused' } }, 'down', '08:15')).toEqual({ seen: '08:15' })
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false } }, 'down')).toEqual({ code: 'no-answer' })
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false }, lastCheckCode: 'other-helper' }, 'reachable')).toBeNull()
  })
})
