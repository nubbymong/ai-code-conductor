// @vitest-environment jsdom
//
// The owner's rule for the Machines page (8 Dec 2026, #565; 2.1.3-beta.32,
// lane L6): no sentence anywhere. A state, then one to three words of
// action. Two checks hold it:
// - a walker over every text node the page draws, in each of its states:
//   at most four words, or a reason line (one per section at most), and no
//   full stop at its end. Names and numbers from data (marked
//   data-copy="data") are left out; nothing else is (How remote tabs work is
//   not on the page: the Feature Guide carries it).
// - the reason-line rule: a line of the page's own (data-reason="code") is
//   at most 60 characters with no full stop; a line of data from main
//   (data-reason="data") is one line, cut with an ellipsis, its whole text
//   in the hover, with no full stop.
// And the lane's words file holds the same rule for every word it keeps.
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { $, $$, click, heldSession, install, machine, mount, pick, remoteState, textNodes, thisStatus, tool, type, unmount } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const W = await import('../../../src/renderer/components/machines/words')
const { MACHINE_REASON_WORDS } = await import('../../../src/shared/machine-reason-words')

/** A text's words: the tokens with a letter in them (a number, a dot or a
 *  question mark on its own is not a word). */
const words = (t: string) => t.split(/\s+/).filter((x) => /\p{L}/u.test(x))
const LONG = `ssh: connect to host lab.lan port 22: Connection timed out ${'x'.repeat(300)}.`

/** The part of the page a reason line belongs to: a bar section, a card, a
 *  question, a toast or a status. */
const sectionOf = (el: Element) => el.closest('section, li, [role="group"], [role="status"]') ?? document.body

/** Every text node on the page broken against the rule, with why. */
function broken(): string[] {
  const out: string[] = []
  // A reason line, one per section at most (plan section 5).
  const lines = new Map<Element, number>()
  for (const el of document.querySelectorAll('[data-reason-line]')) {
    const at = sectionOf(el)
    lines.set(at, (lines.get(at) ?? 0) + 1)
  }
  for (const [at, n] of lines) if (n > 1) out.push(`${n} reason lines in one section: ${(at.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}`)
  for (const n of textNodes()) {
    if (n.data) continue
    if (n.reason === 'code') {
      if (n.text.length > 60) out.push(`code line over 60: ${n.text}`)
      if (n.text.endsWith('.')) out.push(`code line with a full stop: ${n.text}`)
      continue
    }
    if (n.reason === 'data') {
      const el = n.el.closest('[data-reason="data"]') as HTMLElement
      if (!/\btruncate\b/.test(el.className)) out.push(`data line not cut to one line: ${n.text}`)
      if (!el.getAttribute('title')) out.push(`data line with no hover: ${n.text}`)
      if (/\n/.test(n.el.textContent ?? '')) out.push(`data line on two lines: ${n.text}`)
      if (n.text.endsWith('.')) out.push(`data line with a full stop: ${n.text}`)
      continue
    }
    if (words(n.text).length > 4) out.push(`over four words: ${n.text}`)
    if (n.text.endsWith('.')) out.push(`full stop: ${n.text}`)
  }
  return out
}

const ONE = machine({ did: '1'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' })
const DOWN = machine({ did: '2'.repeat(32), label: 'old-nas', target: 'admin@old-nas.lan:2222', reachable: false, persistentCode: 'persistent-off', persistentTone: 'warn', wslNote: 'x', noClaudeNote: 'x', claudeVersion: undefined })
const CHECK = machine({ did: '3'.repeat(32), label: 'mini', target: 'me@mini.lan:22', checked: false, inUse: 1, lastCheck: { at: 1, ok: false, detail: LONG }, tools: { at: 1, tools: [tool({ tool: 'docker', count: 20, runningCount: 3 })] } })
const page = () => <MachinesPage active />

beforeEach(() => {
  resetHostAccountsStore()
  useAccountProfilesStore.setState({ profiles: [
    { id: 'p1', name: 'Work account with a long name', accountEmail: '', active: true },
    { id: 'p2', name: 'Spare', accountEmail: '', active: true },
  ] as never })
})
afterEach(() => unmount())

describe('the walker: every text the page draws, in each state', () => {
  it('This computer: the card, the bar with its sessions, tools, accounts and a failed self-test, and a toast', async () => {
    const f = install({
      status: thisStatus({ state: 'failed', detailCode: 'helper-not-set-up', detailData: 'EACCES: permission denied, open C:\\x.', outlivesApp: false, selfTest: { ok: false, at: Date.now(), detailCode: 'self-test-failed', detailData: 'spawn, attach.' } }, [
        heldSession({ id: 'a', kind: 'claude', accountId: 'p1', label: 'A session whose name is long and has many words in it' }),
        heldSession({ id: 'b', attached: false, tabOpen: false }),
        heldSession({ id: 'c', kind: 'partner', run: true }),
      ]),
      tools: [tool({ tool: 'hyper-v', count: 3, runningCount: 1 }), tool({ tool: 'wsl', running: false }), tool({ tool: 'docker', counted: false }), tool({ tool: 'podman', count: 30, runningCount: 2 })],
      remote: remoteState([ONE, DOWN, CHECK]),
    })
    f.machines.endSession.mockImplementation(async () => ({ ok: false, message: LONG }))
    await mount(page())
    expect(broken()).toEqual([])
    await click($('machines-this-accounts'))
    expect(broken()).toEqual([])
    await click(await pick($('machines-bar-running-menu'), 'end'))
    expect(broken()).toEqual([])
    await click($('machines-bar-running-question-confirm'))
    expect($('machines-toast')?.textContent).toContain('ssh: connect')
    expect(broken()).toEqual([])
  })

  it('another machine: its card in each state, its bar with notes, accounts, Remove asked and asked again, and a refusal\'s toast', async () => {
    const f = install({
      remote: remoteState([ONE, DOWN, CHECK]),
      accounts: { machines: [{ did: DOWN.did, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'p1', state: 'machine-own', facts: null, folder: false }, { profileId: 'p2', state: 'someone-else', facts: null, folder: true }] }] },
      sessions: { machines: [{ did: DOWN.did, ok: false, why: LONG, whyCode: 'sessions-not-listed' }] },
    })
    f.remote.remove.mockImplementation(async () => ({ ok: false, notAnswering: true, message: LONG }))
    f.remote.check.mockImplementation(async () => ({ ok: false, message: LONG }))
    await mount(page())
    expect(broken()).toEqual([])
    await click($$('remote-machine-accounts')[0])
    expect(broken()).toEqual([])
    await click(await pick($('machines-bar-menu'), 'remove'))
    expect(broken()).toEqual([])
    await click($('machines-remove-question-confirm'))
    expect(broken()).toEqual([])
    await click($('machines-bar-check'))
    expect(broken()).toEqual([])
    await click($$('remote-machine').find((c) => c.dataset.did === CHECK.did))
    // Its VMs and containers as of its last Check, and how old that is.
    expect($('machines-bar-tools-age')).toBeTruthy()
    expect(broken()).toEqual([])
  })

  it('Add a machine: the form, its fill menu, a refusal, the install question with its details, a duplicate', async () => {
    const f = install({ remote: remoteState([ONE], { addMachines: [{ target: 'ops@lab.lan:22', host: 'lab.lan', user: 'ops', port: 22, configs: [{ configId: 'c1', label: 'Lab' }] }] }) })
    f.remote.connect.mockImplementationOnce(async () => ({ ok: false, message: LONG }))
    f.remote.connect.mockImplementation(async () => ({ ok: true, kind: 'new', seen: { target: 'ops@lab.lan:22', hostName: 'lab', kind: 'linux', os: 'Ubuntu', arch: 'x86-64' }, ask: { ok: true, token: 't'.repeat(32), target: 'ops@lab.lan:22', details: [LONG, 'Writes the helper to ~/.aicc.'], againCode: 'other-helper' } }))
    await mount(page())
    await click($('remote-add'))
    expect(broken()).toEqual([])
    await click($('machines-add-fill'))
    expect(broken()).toEqual([])
    await click($('machines-add-fill-item'))
    await click($('machines-add-submit'))
    expect(broken()).toEqual([])
    await click($('machines-add-submit'))
    await click($('remote-consent-details-toggle'))
    expect(broken()).toEqual([])
    await type($('machines-add-host'), 'build-box.lan')
    await type($('machines-add-user'), 'dev')
    expect($('machines-add-duplicate')).toBeTruthy()
    expect(broken()).toEqual([])
  })

  it('the list\'s own states: remote sessions off, not available, none added, not read', async () => {
    for (const state of [remoteState([], { available: false, bundledCode: 'changed-host-helper' }), remoteState([])]) {
      install({ remote: state })
      await mount(page())
      expect(broken()).toEqual([])
      unmount()
    }
    const f = install()
    f.remote.state.mockImplementation(async () => { throw new Error('x') })
    f.machines.status.mockImplementation(async () => { throw new Error('x') })
    await mount(page())
    await click($('machines-this-card'))
    expect(broken()).toEqual([])
  })

  it('goes red on a sentence: a text of five words, or one with a full stop, is reported', async () => {
    install()
    await mount(page())
    const p = document.createElement('p')
    p.textContent = 'The session helper is ready.'
    $('machines-list')?.appendChild(p)
    expect(broken()).toEqual(['over four words: The session helper is ready.', 'full stop: The session helper is ready.'])
    p.setAttribute('data-reason', 'data')
    expect(broken()).toEqual(['data line not cut to one line: The session helper is ready.', 'data line with no hover: The session helper is ready.', 'data line with a full stop: The session helper is ready.'])
  })

  it('goes red on two reason lines in one section, and on help text: nothing is left out but data', async () => {
    install({ status: thisStatus({ state: 'failed', detailCode: 'helper-no-version' }) })
    await mount(page())
    expect(broken()).toEqual([])
    const section = $('machines-bar-problem') as HTMLElement
    const second = document.createElement('span')
    second.setAttribute('data-reason-line', '')
    const code = document.createElement('span')
    code.setAttribute('data-reason', 'code')
    code.textContent = 'No answer'
    second.appendChild(code)
    section.appendChild(second)
    const red = broken()
    expect(red).toHaveLength(1)
    expect(red[0]).toMatch(/^2 reason lines in one section: The helper gave no version/)
    second.remove()
    const help = document.createElement('p')
    help.setAttribute('data-copy', 'help')
    help.textContent = 'A config that signs in by key or with its saved password runs through the helper.'
    $('machines-list')?.appendChild(help)
    expect(broken()).toEqual([
      'over four words: A config that signs in by key or with its saved password runs through the helper.',
      'full stop: A config that signs in by key or with its saved password runs through the helper.',
    ])
  })
})

// 2.1.3-beta.42 (lane MACP41, stage 8): the Setup section and the card's count, on a Mac, a Windows PC and a Linux machine, with the
// longest state (a time in hours) and a Windows machine that signs in by key and keeps its sessions.
describe('the walker: the Setup section of each system, and the count on the card', () => {
  const MAC = machine({ did: '4'.repeat(32), label: 'mac-studio', kind: 'macos', os: 'macOS 27.2.1', setup: { system: 'mac', desktop: 'missing', sleep: 'missing' } } as never)
  const WIN = machine({ did: '5'.repeat(32), label: 'office-pc', kind: 'windows', os: 'Windows 11', signIn: 'key', persistentCode: 'persistent-kept', persistentNote: 'x', persistentTone: 'none', setup: { system: 'windows', sshStart: 'missing', sleep: 'missing', sleepSeconds: 18_000 }, tools: { at: 1, tools: [tool({ tool: 'docker-desktop', count: 2, runningCount: 1 })] } } as never)
  const LIN = machine({ did: '6'.repeat(32), label: 'rack-7', setup: { system: 'linux', sleep: 'missing', sleepSeconds: 90 } } as never)

  it('the cards with their counts, each bar with its rows and Works, a Check again that is running, and its toast', async () => {
    const f = install({ remote: remoteState([MAC, WIN, LIN]) })
    let done: (() => void) | undefined
    f.remote.check.mockImplementation(() => new Promise((res) => { done = () => res({ ok: true, message: '' }) }))
    await mount(page())
    expect($$('remote-machine-setup').map((b) => b.textContent)).toEqual(['2 to set up', '2 to set up', '1 to set up'])
    expect(broken()).toEqual([])
    for (const card of $$('remote-machine')) {
      await click(card)
      expect($('machines-bar-setup'), card.dataset.did).toBeTruthy()
      expect(broken(), card.dataset.did).toEqual([])
    }
    await click($('machines-bar-setup-check'))
    expect(broken()).toEqual([])
    await act(async () => { done?.() })
    expect(broken()).toEqual([])
  })
})

describe('the words the lane keeps', () => {
  it('every word: at most four words, no full stop', () => {
    for (const [k, v] of Object.entries(W.MACHINES_PAGE_WORDS)) {
      expect(words(v).length, k).toBeLessThanOrEqual(4)
      expect(v.endsWith('.'), k).toBe(false)
    }
  })

  it('every line the words make, from its data: the same rule, the data left out', () => {
    const made = [
      W.accountsCountText(1), W.accountsCountText(13), W.signedInCountText(13), W.sessionsCountText(1), W.sessionsCountText(4),
      W.tabsOpenText(1), W.tabsOpenText(2), W.machinesScopeText(3, 8), W.endedText('x'), W.selfTestAtText(true, '09:14'), W.selfTestAtText(false, '09:14'),
      W.inUseLabel(2), W.installQuestion('x'), W.setUpCountText(1), W.setUpCountText(2),
    ]
    expect(made).toEqual([
      '1 account', '13 accounts', '13 signed in', '1 session', '4 sessions', '1 tab open', '2 tabs open', '3 machines · 8 sessions running',
      'x ended', 'Passed 09:14', 'Failed 09:14', 'In use: 2 sessions', 'Install helper on x?', '1 to set up', '2 to set up',
    ])
    for (const t of made) {
      expect(words(t.replace(/\bx\b/, '')).length, t).toBeLessThanOrEqual(4)
      expect(t.endsWith('.'), t).toBe(false)
    }
  })

  it('every reason line the page can draw: at most 60 characters, no full stop', () => {
    for (const [code, w] of Object.entries(MACHINE_REASON_WORDS)) {
      expect(w.line.length, code).toBeLessThanOrEqual(60)
      expect(w.line.endsWith('.'), code).toBe(false)
    }
  })
})
