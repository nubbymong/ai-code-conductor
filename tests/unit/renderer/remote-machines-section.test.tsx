// @vitest-environment jsdom
//
// The Machines page's other machines (plan 2.1.3-beta.17, section A2;
// aicc_planning#411), over a fake bridge: nothing is shown where remote
// sessions are not available; Add asks first, shows what goes to the machine,
// and sends the add only on Install, with the question's token; Cancel sends
// nothing; each machine's card says whether it is checked; which kind of
// config runs through the helper is said once, beside the section's title
// (2.1.3-beta.23, aicc_planning#464); Remove asks first and is not offered
// while a tab runs there.
//
// PURE: the real section, a fake window.electronAPI.machines.remote, no IPC.
import React from 'react'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { REMOTE_OTHER_HELPER, REMOTE_ROUTE_POINTS, REMOTE_SESSIONS_SETTING, REMOTE_SWITCH_TEXT, type RemoteMachinesState } from '../../../src/shared/remote-machines'
import { DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
// The sentence the main process sends when the build carries no helper for another machine (L3: readBundledHostHelpers),
// so a fixture cannot keep quoting a sentence no code makes any more.
import { NO_HOST_HELPER } from '../../../src/main/remote-helper/manifest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: RemoteMachinesSection } = await import('../../../src/renderer/components/RemoteMachinesSection')

const TOKEN = 'c'.repeat(32)
const DID = 'd'.repeat(32)
const state = (over: Partial<RemoteMachinesState> = {}): RemoteMachinesState => ({
  available: true,
  switchOn: true,
  bundled: { ok: true, version: '0.1.0', files: [{ arch: 'x86_64', size: 3_000_000, sha12: 'abcdef012345' }, { arch: 'aarch64', size: 2_800_000, sha12: '0123456789ab' }] },
  machines: [],
  candidates: [
    { configId: 'cfg-key', label: 'Rocky', target: 'dev@rocky.lan:22', addable: true },
    { configId: 'cfg-pass', label: 'Pi', target: 'pi@pi.lan:22', addable: false, why: 'It signs in with a password.' },
  ],
  ...over,
})

let container: HTMLDivElement
let root: Root
function install(s: RemoteMachinesState) {
  const remote = {
    state: vi.fn(async () => s),
    prepare: vi.fn(async () => ({ ok: true, token: TOKEN, target: 'dev@rocky.lan:22', details: ['One file into ~/.aicc in your account there: 2.9 MB.', 'SHA-256 abcdef012345 (x86-64)'] })),
    add: vi.fn(async () => ({ ok: true, message: 'Added rocky.lan. Its self-test passed.' })),
    check: vi.fn(async () => ({ ok: true, message: 'rocky.lan passed its check.' })),
    remove: vi.fn(async () => ({ ok: true, message: 'Removed the session helper from rocky.lan.' })),
  }
  ;(window as any).electronAPI = { machines: { remote } }
  return remote
}
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve() })
}
async function mount(): Promise<void> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(<RemoteMachinesSection active />) })
  await settle()
}
const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined
async function click(b: HTMLButtonElement | undefined) {
  expect(b, 'the button is there').toBeDefined()
  await act(async () => { b!.click() })
  await settle()
}

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  delete (window as any).electronAPI
})

describe('Other machines on the Machines page', () => {
  it('shows nothing where remote sessions are not available, or with no bridge', async () => {
    install(state({ available: false }))
    await mount()
    expect(container.querySelector('[data-testid="remote-machines"]')).toBeNull()
    act(() => root.unmount())
    container.remove()
    ;(window as any).electronAPI = { machines: {} }
    await mount()
    expect(container.querySelector('[data-testid="remote-machines"]')).toBeNull()
  })

  it('asks before anything is sent, and adds only on Install, with the question\'s token', async () => {
    const remote = install(state())
    await mount()
    await click(button('Add a machine'))
    expect(remote.prepare).toHaveBeenCalledWith('cfg-key')
    expect(remote.add).not.toHaveBeenCalled()
    expect(container.querySelector('[data-testid="remote-consent"]')?.textContent).toContain('SHA-256 abcdef012345')
    await click(button('Install'))
    expect(remote.add).toHaveBeenCalledWith(TOKEN)
    expect(container.querySelector('[data-testid="remote-notice"]')?.textContent).toContain('Added rocky.lan')
  })

  it('Cancel sends nothing', async () => {
    const remote = install(state())
    await mount()
    await click(button('Add a machine'))
    await click(button('Cancel'))
    expect(remote.add).not.toHaveBeenCalled()
    expect(container.querySelector('[data-testid="remote-consent"]')).toBeNull()
  })

  it('says when the switch is off, and offers no Add without a session helper for another machine in the build', async () => {
    install(state({ switchOn: false, bundled: { ok: false, why: NO_HOST_HELPER } }))
    await mount()
    expect(container.querySelector('[data-testid="remote-switch-off"]')?.textContent).toContain('Settings, General, under Terminal')
    expect(container.querySelector('[data-testid="remote-no-helper"]')?.textContent).toContain('no session helper for another machine')
    expect(button('Add a machine')?.disabled).toBe(true)
  })

  it('a card says whether the machine is checked and which configs run through the helper, Check checks it, Remove asks first', async () => {
    const m = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: false, lastCheck: { at: Date.now(), ok: false, detail: 'its self-test failed (pty)' }, helperVersion: '0.1.0', kind: 'linux' as const, os: 'Linux', arch: 'x86-64', reachable: true, inUse: 0 }
    const remote = install(state({ machines: [m] }))
    await mount()
    expect(container.querySelector('[data-testid="remote-machine-state"]')?.textContent).toContain('Not checked: its self-test failed (pty)')
    // The Not checked words are a warning.
    expect((container.querySelector('[data-testid="remote-machine-state"]') as HTMLElement).dataset.tone).toBe('warn')
    expect((container.querySelector('[data-testid="remote-machine-state"]') as HTMLElement).style.color).toBe('var(--status-warning)')
    // 2.1.3-beta.23: no card carries the paragraph of which tabs go through the helper (text smoke #32 put it on checked cards only).
    expect(container.querySelector('[data-testid="remote-machine"]')?.textContent).not.toContain(REMOTE_ROUTE_POINTS[0])
    await click(button('Check'))
    expect(remote.check).toHaveBeenCalledWith(DID)
    await click(button('Remove'))
    expect(remote.remove).not.toHaveBeenCalled()
    await click(button('Remove'))
    expect(remote.remove).toHaveBeenCalledWith(DID)
  })

  // The Raspberry Pi line of 2.1.3-beta.19 (the owner's Raspberry Pi 5 (arm64)
  // and Ubuntu 24.04 (x86-64)): after the update the card said "another
  // version" beside 0.1.0, the version both builds' helpers carry; the file is
  // compared by its SHA-256, so the line names the file, never a version.
  it('a machine holding another helper file than this build\'s says Check installs this one, and never claims another version', async () => {
    install(state({ machines: [{ did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: false, lastCheck: { at: Date.now(), ok: false, detail: REMOTE_OTHER_HELPER }, helperVersion: '0.1.0', kind: 'linux' as const, os: 'Linux', arch: 'x86-64', reachable: true, inUse: 0 }] }))
    await mount()
    const line = container.querySelector('[data-testid="remote-machine-state"]')?.textContent
    expect(line).toBe('Not checked: this build of the app carries a different session helper file; press Check to install it; until then a new tab there takes the usual SSH path, and a tab whose session the helper keeps there opens again after that Check and a Restart')
    expect(line).not.toMatch(/version/i)
    expect(button('Check')?.disabled).toBe(false)
  })

  // 2.1.3-beta.18 release smoke (u-remove-confirm.png): the Remove question
  // opened under the green notice of the machine's Add five minutes before,
  // so the page showed an old answer beside a new question.
  it('opening the Remove question clears the last action\'s notice', async () => {
    const m = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: Date.now(), ok: true }, helperVersion: '0.1.0', kind: 'linux' as const, os: 'Linux', arch: 'x86-64', reachable: true, inUse: 0 }
    const remote = install(state({ machines: [m] }))
    await mount()
    const notice = () => container.querySelector('[data-testid="remote-notice"]')?.textContent
    await click(button('Check'))
    expect(notice()).toBe('rocky.lan passed its check.')
    await click(button('Remove'))
    expect(container.querySelector('[aria-label="Confirm removing Rocky"]')).not.toBeNull()
    expect(remote.remove).not.toHaveBeenCalled()
    expect(notice()).toBe('')
    // Keep it sends nothing and brings no old notice back.
    await click(button('Keep it'))
    expect(remote.remove).not.toHaveBeenCalled()
    expect(notice()).toBe('')
  })

  // PR 763 fix round 9 (the 2.1.3-beta.19 release smoke re-read, its item 5):
  // the four notices name a machine as its label, then user@host:port
  // (machines.ts machineName), but the Remove question still named only
  // user@host:port. It now names it the same way, from the card's name, which
  // main builds with that same helper. Red on 38e0edcb: the question read
  // "Remove the session helper from dev@rocky.lan:22?".
  it('the Remove question names the machine as the notices do: its label, then user@host:port', async () => {
    const m = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: Date.now(), ok: true }, helperVersion: '0.1.0', kind: 'linux' as const, os: 'Linux', arch: 'x86-64', reachable: true, inUse: 0 }
    install(state({ machines: [m] }))
    await mount()
    await click(button('Remove'))
    const question = container.querySelector('[aria-label="Confirm removing Rocky"]')
    expect(question?.querySelector('span')?.textContent).toBe('Remove the session helper from Rocky (dev@rocky.lan:22)? Its folder in ~/.aicc there is deleted.')
  })

  // 2.1.3-beta.19 release smoke (j03-kept-left.png): an Add's notice still sat
  // under the card 7 minutes and other pages later. The page stays mounted
  // while another tab is in front, so leaving it clears the notice.
  it('leaving the page clears the last action\'s notice', async () => {
    const m = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: Date.now(), ok: true }, helperVersion: '0.1.0', kind: 'linux' as const, os: 'Linux', arch: 'x86-64', reachable: true, inUse: 0 }
    install(state({ machines: [m] }))
    await mount()
    const notice = () => container.querySelector('[data-testid="remote-notice"]')?.textContent
    await click(button('Check'))
    expect(notice()).toBe('rocky.lan passed its check.')
    // Another page in front: the section is kept, with active false.
    await act(async () => { root.render(<RemoteMachinesSection active={false} />) })
    await settle()
    expect(notice()).toBe('')
    // Back on the page: no old answer comes back.
    await act(async () => { root.render(<RemoteMachinesSection active />) })
    await settle()
    expect(notice()).toBe('')
  })

  it('Remove is not offered while a tab runs through the helper there', async () => {
    install(state({ machines: [{ did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: Date.now(), ok: true }, helperVersion: '0.1.0', kind: 'linux' as const, os: 'Linux', arch: 'x86-64', reachable: true, inUse: 1 }] }))
    await mount()
    expect(button('Remove')?.disabled).toBe(true)
    expect(container.querySelector('[data-testid="remote-machine-state"]')?.textContent).toBe('A tab runs through the helper here')
    expect((container.querySelector('[data-testid="remote-machine-state"]') as HTMLElement).dataset.tone).toBe('none')
  })

  // Recheck of the fixes: on a Not reachable card (its last Check failed, so
  // not checked) the line keeps only the tabs: its pill says Not reachable,
  // and the line is not a warning, as it carries no Not checked words.
  it('a Not reachable card with a tab running: the tabs line in the quiet colour, not a warning', async () => {
    install(state({ machines: [{ did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: false, lastCheck: { at: Date.now(), ok: false, detail: 'rocky.lan could not be reached: it did not answer.' }, helperVersion: '0.1.0', kind: 'linux' as const, os: 'Linux', arch: 'x86-64', reachable: false, inUse: 1 }] }))
    await mount()
    const line = container.querySelector('[data-testid="remote-machine-state"]') as HTMLElement
    expect(line.textContent).toBe('A tab runs through the helper here')
    expect(line.dataset.tone).toBe('none')
    expect(line.style.color).toBe('var(--text-muted)')
    expect(container.querySelector('[data-testid="remote-machine-status"]')?.textContent).toBe('Not reachable')
  })

  // planning #498: the versions of Claude Code and of Codex its last Check
  // found there, shown only (no install or update button).
  it('a card names the CLIs\' versions its last Check found, and offers nothing to install or update them', async () => {
    const base = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: Date.now(), ok: true }, helperVersion: '0.1.0', kind: 'linux' as const, os: 'Linux', arch: 'x86-64', reachable: true, inUse: 0 }
    install(state({ machines: [{ ...base, claudeVersion: '2.1.332', codexVersion: '0.157.1' }] }))
    await mount()
    const line = container.querySelector('[data-testid="remote-machine-clis"]') as HTMLElement
    // Planning #518: each CLI is a fact of its own (the dots between facts are
    // drawn, not text); 2.1.3-beta.30 (screens S3/S4): first on the line of what
    // runs there, the helper's version after them.
    expect([...line.querySelectorAll('.machine-fact')].map((f) => f.textContent)).toEqual(['Claude Code 2.1.332', 'Codex 0.157.1'])
    expect(line.title).toBe('As its last Check found them')
    expect(line.nextElementSibling).toBe(container.querySelector('[data-testid="remote-machine-helper"]'))
    expect([...container.querySelectorAll('button')].map((b) => b.textContent ?? '').filter((t) => /install|update/i.test(t))).toEqual([])
    act(() => root.unmount())
    container.remove()
    install(state({ machines: [{ ...base, codexVersion: '0.157.1' }] }))
    await mount()
    expect(container.querySelector('[data-testid="remote-machine-clis"]')?.textContent).toBe('Codex 0.157.1')
    act(() => root.unmount())
    container.remove()
    install(state({ machines: [base] }))
    await mount()
    expect(container.querySelector('[data-testid="remote-machine-clis"]')).toBeNull()
  })

  // 2.1.3-beta.23 (aicc_planning#464): which tabs go through the helper, and
  // how accounts sign in, are said once, behind How remote tabs work beside
  // the section's title, closed until asked, whether the switch is on or off.
  it('says once, beside its title, how remote tabs work, closed until asked', async () => {
    const m = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: Date.now(), ok: true }, helperVersion: '0.1.0', kind: 'linux' as const, os: 'Linux', arch: 'x86-64', reachable: true, inUse: 0 }
    for (const switchOn of [true, false]) {
      if (!switchOn) { act(() => root.unmount()); container.remove() }
      install(state({ switchOn, machines: [m, { ...m, did: 'e'.repeat(32), label: 'Ubuntu' }] }))
      await mount()
      // Planning #518 (section 6): the title, then its count and its note ("Other machines 2 · preview").
      expect(container.querySelector('h2')?.textContent).toBe('Other machines')
      expect(container.querySelector('h2')?.parentElement?.textContent).toMatch(/^Other machines2 machines· preview/)
      const notes = container.querySelectorAll('[data-testid="remote-route-note"]')
      expect(notes).toHaveLength(1)
      const note = notes[0] as HTMLDetailsElement
      expect(note.tagName).toBe('DETAILS')
      expect(note.open).toBe(false)
      expect(note.querySelector('summary')?.textContent).toBe('How remote tabs work')
      expect([...note.querySelectorAll('li')].map((li) => li.textContent)).toEqual([...REMOTE_ROUTE_POINTS])
      // It sits in the section's head, not on a card.
      for (const card of container.querySelectorAll('[data-testid="remote-machine"]')) expect(card.contains(note)).toBe(false)
    }
  })
})

// The switch (Settings, General, under Terminal), as held-terminal-tab.test.ts
// pins its two siblings: off by default, Windows only, after the agent
// sessions' switch, and it saves the key main reads.
describe('the remote sessions switch in Settings', () => {
  it('is off by default', () => {
    expect(DEFAULT_SETTINGS.remoteSessionsThroughHelper).toBe(false)
    expect(REMOTE_SESSIONS_SETTING).toBe('remoteSessionsThroughHelper')
  })

  // 2.1.3-beta.30 (planning #491, plan step L2.4, screen S1): until then a
  // Windows gate opened right before it, and its label named the host
  // systems ("Linux and Mac, preview").
  it('is shown on every system, after the agent sessions\' switch, with a label that names no system, and saves remoteSessionsThroughHelper', () => {
    const page = readFileSync(resolve(__dirname, '../../../src/renderer/components/SettingsPage.tsx'), 'utf8').replace(/\r\n/g, '\n')
    const agents = page.indexOf('data-testid="setting-agent-sessions-helper"')
    const remote = page.indexOf('data-testid="setting-remote-sessions-helper"')
    expect(agents).toBeGreaterThan(0)
    expect(remote).toBeGreaterThan(agents)
    expect(page.match(/data-testid="setting-remote-sessions-helper"/g)).toHaveLength(1)
    // Between the agent sessions' label and this one: its comment, and no gate.
    const between = page.slice(page.indexOf('</label>', agents) + '</label>'.length, remote)
    expect(between).not.toMatch(/electronPlatform|&&/)
    expect(between).toMatch(/^\s*\{\/\*[^]*?\*\/\}\s*<label [^>]*$/)
    const label = /<span>\s*([^<]+?)\s*<span/.exec(page.slice(remote))?.[1]
    expect(label).toBe('Remote sessions through the session helper (preview)')
    expect(label).not.toMatch(/Linux|Mac|Windows/)
    const block = page.slice(remote, page.indexOf('</label>', remote))
    expect(block).toContain('checked={settings.remoteSessionsThroughHelper === true}')
    expect(block).toContain('onChange={(e) => save({ remoteSessionsThroughHelper: e.target.checked })}')
    expect(block).toContain('{REMOTE_SWITCH_TEXT}')
  })

  // 2.1.3-beta.19 release smoke (f01-switch-on.png): the text was one
  // 16-line paragraph, with what the preview lacks buried in its second-to-last
  // line. Four short paragraphs now, shown apart on the Settings page.
  it('its text is four short paragraphs, the last one saying what the preview does not take yet, shown apart', () => {
    const parts = REMOTE_SWITCH_TEXT.split('\n\n')
    expect(parts).toHaveLength(4)
    expect(parts[0]).toMatch(/^Preview, off by default\. A Claude Code tab /)
    expect(parts[1]).toMatch(/^Its status line, its hooks /)
    expect(parts[2]).toMatch(/^A tab whose Connection is SSH /)
    expect(parts[3]).toMatch(/^Not through the helper yet: /)
    for (const p of parts) expect(p).not.toMatch(/\n|^\s|\s$/)
    const page = readFileSync(resolve(__dirname, '../../../src/renderer/components/SettingsPage.tsx'), 'utf8').replace(/\r\n/g, '\n')
    const remote = page.indexOf('data-testid="setting-remote-sessions-helper"')
    const block = page.slice(remote, page.indexOf('</label>', remote))
    expect(block).toMatch(/<span className="[^"]*\bwhitespace-pre-line\b[^"]*" data-testid="remote-switch-text">\{REMOTE_SWITCH_TEXT\}<\/span>/)
  })

  // aicc_planning#475 review (2.1.3-beta.25): the start-up list of a
  // machine's sessions removes none of a session's files now; only a Check
  // does, and its message names them. The switch's text said the next start.
  it('says a session\'s settings that a quit or a dropped connection left go at the next Check, not at the next start', () => {
    const files = REMOTE_SWITCH_TEXT.split('\n\n')[1]
    expect(files).toContain('ones left by quitting the app or by a dropped connection are removed at the next Check on the Machines page, and its message says how many sessions\' files it removed.')
    expect(files).not.toMatch(/next start/)
  })
})

// 2.1.3-beta.19 text smoke (#34): with every saved SSH config added, the list
// was an empty greyed box beside a greyed Add (select value '', selectedIndex
// -1, all three options disabled '... - Added already.'). It says so now.
describe('the Add list when no saved SSH config is left to add', () => {
  it('every one added already: one line that says so, not an empty box; Add stays off', async () => {
    install(state({ candidates: [
      { configId: 'cfg-a', label: 'Rocky', target: 'dev@rocky.lan:22', addable: false, why: 'Added already.' },
      { configId: 'cfg-b', label: 'Ubuntu', target: 'dev@ubuntu.lan:22', addable: false, why: 'Added already.' },
    ] }))
    await mount()
    const select = container.querySelector('select[aria-label="Saved SSH config to add"]') as HTMLSelectElement
    expect(select.value).toBe('')
    expect(select.selectedOptions[0]?.textContent).toBe('No saved SSH config left to add: each one is added already, or cannot be added in this preview')
    expect(button('Add a machine')?.disabled).toBe(true)
  })

  // Second pass: a config is also left out for a password sign-in, a remote OS set to Windows or a
  // target the helper does not take (machines.ts candidates), so the line names both cases.
  it('one added and one with key sign-in to a Windows host: the same line, true for both', async () => {
    install(state({ candidates: [
      { configId: 'cfg-a', label: 'Rocky', target: 'dev@rocky.lan:22', addable: false, why: 'Added already.' },
      { configId: 'cfg-w', label: 'Win box', target: 'dev@win.lan:22', addable: false, why: 'Its remote OS is set to Windows. This preview adds Linux and Mac machines only.' },
    ] }))
    await mount()
    const select = container.querySelector('select[aria-label="Saved SSH config to add"]') as HTMLSelectElement
    expect(select.selectedOptions[0]?.textContent).toBe('No saved SSH config left to add: each one is added already, or cannot be added in this preview')
    expect(container.textContent).not.toContain('Every saved SSH config')
  })

  it('a list with one config still to add does not show that line', async () => {
    install(state())
    await mount()
    expect(container.textContent).not.toContain('No saved SSH config left to add')
  })
})
