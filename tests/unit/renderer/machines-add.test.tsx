// @vitest-environment jsdom
//
// Add a machine (2.1.3-beta.32, lane L6; the approved
// mockup "Accounts and Machines" v3's Add panel): the machine itself, in the
// right bar. Its address, user, port and sign-in, then its name; "Fill from
// config" only fills the form in, from any saved SSH config, an inactive one
// included. Two steps (D38): Add connects first and reads the machine
// (nothing is written there), then asks to install, with Install. A machine
// added already says "Already added", with Open; one Connect found adds
// " as <its name>". An Add that worked renames the machine to the name
// typed, toasts Added and opens its bar.
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { RemoteConnectAnswer } from '../../../src/shared/remote-machines'
import { $, $$, click, flush, install, key, machine, mount, remoteState, type, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')

const ONE = machine({ did: '1'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' })
const NEW_DID = '9'.repeat(32)
const TOKEN = 't'.repeat(32)
const ADD_LIST = [
  { target: 'ops@lab-host.lan:2222', host: 'lab-host.lan', user: 'ops', port: 2222, configs: [{ configId: 'cfg-lab', label: 'Lab host' }, { configId: 'cfg-lab-2', label: 'Lab host (logs)' }] },
  { target: 'dev@build-box.lan:22', host: 'build-box.lan', user: 'dev', port: 22, configs: [{ configId: 'cfg-build', label: 'Build box' }], did: ONE.did },
]
const seen = { target: 'ops@lab-host.lan:2222', hostName: 'lab-host', kind: 'linux' as const, os: 'Ubuntu 24.04', arch: 'x86-64' }
const ask = { ok: true as const, token: TOKEN, target: 'ops@lab-host.lan:2222', details: ['Copies aicc-helper (1.2 MB) to ~/.aicc', 'Line two\nwith a break'] }
const NEW_ANSWER: RemoteConnectAnswer = { ok: true, kind: 'new', seen: seen as never, ask: ask as never }

const page = () => <MachinesPage active />
const field = (id: string) => $(`machines-add-${id}`) as HTMLInputElement
const submit = () => $('machines-add-submit') as HTMLButtonElement
const toastText = () => visible($('machines-toast'))

async function openAdd(): Promise<void> {
  await click($('remote-add'))
}
async function fillIn(host: string, user: string, port?: string): Promise<void> {
  await type(field('host'), host)
  await type(field('user'), user)
  if (port !== undefined) await type(field('port'), port)
}

beforeEach(() => {
  useConfigStore.setState({ configs: [
    { id: 'cfg-lab', label: 'Lab host', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { host: 'lab-host.lan', port: 2222, username: 'ops', remotePath: '~', hasPassword: true } },
    { id: 'cfg-lab-2', label: 'Lab host (logs)', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { host: 'lab-host.lan', port: 2222, username: 'ops', remotePath: '~' } },
  ] as never })
  useSessionStore.setState({ sessions: [{ id: 'tab-1', configId: 'cfg-lab-2', label: 'logs', sessionType: 'ssh', workingDirectory: '', status: 'idle', createdAt: 1 } as never], activeSessionId: null })
})
afterEach(() => {
  unmount()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
})

describe('the Add panel', () => {
  it('opens in the bar from Add a machine: Address, User, Port 22, Sign-in, Name; Add waits for an address and a user', async () => {
    install({ remote: remoteState([ONE], { addMachines: ADD_LIST }) })
    await mount(page())
    await openAdd()
    expect($('remote-add')?.getAttribute('aria-pressed')).toBe('true')
    expect($('machines-bar')?.dataset.mode).toBe('add-machine')
    expect(visible($('machines-bar-title'))).toBe('Add a machine')
    expect(field('port').value).toBe('22')
    expect($('machines-add-sign-in-key')?.getAttribute('aria-pressed')).toBe('true')
    expect(submit().disabled).toBe(true)
    await type(field('host'), 'lab-host.lan')
    expect(submit().disabled).toBe(true)
    await type(field('user'), 'ops')
    expect(submit().disabled).toBe(false)
    await type(field('port'), '0')
    expect(submit().disabled).toBe(true)
    await click($('remote-add'))
    expect($('machines-bar')).toBeNull()
  })

  it('Fill from config lists every saved config by name, its machine under it, inactive ones marked; picking one only fills the form in', async () => {
    const f = install({ remote: remoteState([ONE], { addMachines: ADD_LIST }) })
    await mount(page())
    await openAdd()
    await click($('machines-add-fill'))
    const items = $$('machines-add-fill-item')
    expect(items.map((i) => visible(i))).toEqual([
      'Lab host ops@lab-host.lan:2222 inactive',
      'Lab host (logs) ops@lab-host.lan:2222',
      'Build box dev@build-box.lan:22 inactive',
    ])
    await click(items[0])
    expect([field('host').value, field('user').value, field('port').value]).toEqual(['lab-host.lan', 'ops', '2222'])
    // That config keeps a password: the sign-in follows it.
    expect($('machines-add-sign-in-password')?.getAttribute('aria-pressed')).toBe('true')
    expect(f.remote.connect).not.toHaveBeenCalled()
  })

  it('a machine added already says Already added, with Open, and Add is not offered; Open opens its bar', async () => {
    install({ remote: remoteState([ONE], { addMachines: ADD_LIST }) })
    await mount(page())
    await openAdd()
    await fillIn('build-box.lan', 'dev')
    expect(visible($('machines-add-duplicate'))).toBe('Already added Open')
    expect(submit().disabled).toBe(true)
    await click($('machines-add-open'))
    expect($('machines-bar')?.dataset.mode).toBe('machine')
    expect(visible($('machines-bar-title'))).toBe('build-box')
  })

  it('Connect that finds it added under another address says Already added as its name, with Open', async () => {
    const f = install({ remote: remoteState([ONE], { addMachines: ADD_LIST }) })
    // Main's own form of the name (remote-helper/machines.ts machineName): "label (target)".
    f.remote.connect.mockImplementation(async () => ({ ok: true, kind: 'existing', existing: { did: ONE.did, name: 'build-box (dev@build-box.lan:22)' } }))
    await mount(page())
    await openAdd()
    await fillIn('192.0.2.5', 'dev')
    await click(submit())
    expect(f.remote.connect).toHaveBeenCalledWith({ host: '192.0.2.5', user: 'dev', port: 22, signIn: 'key' })
    expect(visible($('machines-add-duplicate'))).toBe('Already added as build-box Open')
    expect($('machines-add-duplicate')?.querySelector('b')?.getAttribute('data-copy')).toBe('data')
    expect(f.remote.add).not.toHaveBeenCalled()
  })

  it('the name it says is the page\'s own for that machine (one renamed here reads its new name); one the list has not read yet, main\'s name less its address', async () => {
    const renamed = { ...ONE, label: 'ci runner', customName: true }
    const f = install({ remote: remoteState([renamed], { addMachines: ADD_LIST }) })
    f.remote.connect.mockImplementation(async () => ({ ok: true, kind: 'existing', existing: { did: ONE.did, name: 'ci runner (dev@build-box.lan:22)' } }))
    await mount(page())
    await openAdd()
    await fillIn('192.0.2.5', 'dev')
    await click(submit())
    expect(visible($('machines-add-duplicate'))).toBe('Already added as ci runner Open')
    f.remote.connect.mockImplementation(async () => ({ ok: true, kind: 'existing', existing: { did: NEW_DID, name: 'lab-host (ops@lab-host.lan:2222)' } }))
    await type(field('host'), '192.0.2.6')
    await click(submit())
    expect(visible($('machines-add-duplicate'))).toBe('Already added as lab-host Open')
    expect(document.body.textContent).not.toContain('@lab-host.lan')
  })

  it('a Connect refused draws its one reason line, and the form stays', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.connect.mockImplementation(async () => ({ ok: false, message: 'x', messageCode: 'no-answer' }))
    await mount(page())
    await openAdd()
    await fillIn('lab-host.lan', 'ops')
    await click(submit())
    expect(visible($('machines-add-reason'))).toBe('No answer')
    expect(submit().disabled).toBe(false)
    f.remote.connect.mockImplementation(async () => ({ ok: false, message: 'ssh: Could not resolve hostname lab-host.lan.' }))
    await click(submit())
    expect(visible($('machines-add-reason'))).toBe('ssh: Could not resolve hostname lab-host.lan')
  })

  it('reads Checking while it connects', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.connect.mockImplementation(() => new Promise(() => {}))
    await mount(page())
    await openAdd()
    await fillIn('lab-host.lan', 'ops')
    await click(submit())
    expect(visible(submit())).toBe('Checking')
    expect(submit().disabled).toBe(true)
  })
})

describe('the two steps: connect, then install', () => {
  async function toStepTwo(f: ReturnType<typeof install>): Promise<void> {
    f.remote.connect.mockImplementation(async () => NEW_ANSWER)
    await mount(page())
    await openAdd()
    await fillIn('lab-host.lan', 'ops', '2222')
    await click(submit())
  }

  it('a machine that answered: its dot reads Answered, its name is its own, and the question asks to install there', async () => {
    const f = install({ remote: remoteState([ONE], { addMachines: ADD_LIST }) })
    await toStepTwo(f)
    expect($('machines-add-answered')?.getAttribute('aria-label')).toBe('Answered')
    expect(field('name').value).toBe('lab-host')
    expect(visible($('remote-consent-text'))).toBe('Install helper on lab-host?')
    expect(f.remote.add).not.toHaveBeenCalled()
    await click($('remote-consent-details-toggle'))
    const lines = $$('remote-consent-details').flatMap((ul) => [...ul.querySelectorAll('li')])
    expect(lines.map((l) => l.textContent)).toEqual(['Copies aicc-helper (1.2 MB) to ~/.aicc', 'Line two with a break'])
    expect(lines.every((l) => l.dataset.reason === 'data' && l.className.includes('truncate'))).toBe(true)
    expect(lines[1].getAttribute('title')).toBe('Line two\nwith a break')
  })

  it('a name typed before Add is kept over the machine\'s own', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.connect.mockImplementation(async () => NEW_ANSWER)
    await mount(page())
    await openAdd()
    await fillIn('lab-host.lan', 'ops', '2222')
    await type(field('name'), 'Lab')
    await click(submit())
    expect(field('name').value).toBe('Lab')
    expect(visible($('remote-consent-text'))).toBe('Install helper on Lab?')
  })

  it('Install sends the question\'s token; Added, renamed to the name typed, and the new machine\'s bar opens', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.add.mockImplementation(async () => ({ ok: true, message: '', did: NEW_DID }))
    await toStepTwo(f)
    await type(field('name'), 'Lab')
    // A change to the name only does not start over.
    expect($('remote-consent')).toBeTruthy()
    f.remote.state.mockImplementation(async () => remoteState([ONE, machine({ did: NEW_DID, label: 'lab-host', target: 'ops@lab-host.lan:2222' })]))
    await click($('remote-consent-install'))
    expect(f.remote.add).toHaveBeenCalledWith(TOKEN)
    expect(f.remote.rename).toHaveBeenCalledWith(NEW_DID, 'Lab')
    expect(toastText()).toBe('Added')
    expect($('machines-bar')?.dataset.mode).toBe('machine')
  })

  it('no rename when the name is the machine\'s own', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.add.mockImplementation(async () => ({ ok: true, message: '', did: NEW_DID }))
    await toStepTwo(f)
    await click($('remote-consent-install'))
    expect(f.remote.rename).not.toHaveBeenCalled()
  })

  it('an install main asks again for shows the question again, with its reason line', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.add.mockImplementationOnce(async () => ({ ok: false, message: '', again: { ...ask, token: 'u'.repeat(32), againCode: 'other-helper' } }))
    await toStepTwo(f)
    await click($('remote-consent-install'))
    expect(visible($('remote-consent-again'))).toBe('Helper file differs from this build')
    f.remote.add.mockImplementation(async () => ({ ok: true, message: '', did: NEW_DID }))
    await click($('remote-consent-install'))
    expect(f.remote.add).toHaveBeenLastCalledWith('u'.repeat(32))
  })

  it('an install refused goes back to the form with its reason; Cancel closes the bar and installs nothing', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.add.mockImplementationOnce(async () => ({ ok: false, message: 'x', messageCode: 'question-expired' }))
    await toStepTwo(f)
    await click($('remote-consent-install'))
    expect(visible($('machines-add-reason'))).toBe('Question expired Add again')
    expect($('remote-consent')).toBeNull()
    await click($('machines-add-again'))
    expect(f.remote.connect).toHaveBeenCalledTimes(2)
    await click($('remote-consent-cancel'))
    expect($('machines-bar')).toBeNull()
    expect(f.remote.add).toHaveBeenCalledTimes(1)
  })

  // 2.1.3-beta.45: a system the helper has no build for is a notice with one button, never a failure's red line.
  it('a system with no helper is a notice whose button opens an issue with the system and processor only', async () => {
    const f = install({ remote: remoteState([ONE]) })
    const openExternal = vi.fn()
    ;(window.electronAPI as unknown as { shell: unknown }).shell = { openExternal }
    f.remote.add.mockImplementationOnce(async () => ({ ok: false, message: 'no row', failure: { unsupported: { system: 'FreeBSD', processor: 'x86-64' } } }))
    await toStepTwo(f)
    await click($('remote-consent-install'))
    expect(visible($('unsupported-line'))).toBe('Remote sessions need 64-bit Linux, a Mac or Windows. This machine runs FreeBSD on x86-64.')
    expect($('machines-add-reason')).toBeNull()
    await click($('unsupported-ask'))
    const url = String(openExternal.mock.calls[0][0])
    expect(url.startsWith('https://github.com/nubbymong/ai-code-conductor/issues/new?')).toBe(true)
    expect(decodeURIComponent(url)).not.toMatch(/lab-host|ops|2222/)
  })

  it('an Install refused as added meanwhile (another window\'s Add) shows the duplicate\'s row, Already added with Open, and no reason line', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await toStepTwo(f)
    f.remote.add.mockImplementationOnce(async () => ({ ok: false, message: 'x', messageCode: 'added-already' }))
    f.remote.state.mockImplementation(async () => remoteState([ONE, machine({ did: NEW_DID, label: 'lab-host', target: 'ops@lab-host.lan:2222' })]))
    await click($('remote-consent-install'))
    expect($('remote-consent')).toBeNull()
    expect(visible($('machines-add-duplicate'))).toBe('Already added Open')
    expect($('machines-add-reason')).toBeNull()
    expect(submit().disabled).toBe(true)
    await click($('machines-add-open'))
    expect($('machines-bar')?.dataset.mode).toBe('machine')
    expect(visible($('machines-bar-title'))).toBe('lab-host')
  })

  it('a change to the address after it answered starts over: the question goes, the dot reads Not answered yet', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await toStepTwo(f)
    await type(field('host'), 'other.lan')
    expect($('remote-consent')).toBeNull()
    expect($('machines-add-answered')?.getAttribute('aria-label')).toBe('Not answered yet')
    await key($('machines-bar'), 'Escape')
    await flush()
    expect($('machines-bar')).toBeNull()
  })
})

// 2.1.3-beta.32 step L5.5 (the approved mockup v3's Add
// panel): under the sign-in, the Key side's key file (typed, or picked with
// Browse) and the Password side's password, which Connect's first contact
// uses in place of ssh's own question. Fill from a config that keeps a
// password, with none typed, lends Connect that config's (its field reads
// From config); another address is not that config's machine.
describe('the key file and the password (step L5.5)', () => {
  const KEY = `C:\\Users\\Zo${String.fromCodePoint(0xeb)} O'Brien\\.ssh\\id ed25519`
  const sent = (f: ReturnType<typeof install>, i = 0) => f.remote.connect.mock.calls[i][0] as Record<string, unknown>

  it('the Key side shows the key file and Browse; the Password side a password field; never both', async () => {
    install({ remote: remoteState([ONE], { addMachines: ADD_LIST }) })
    await mount(page())
    await openAdd()
    expect(field('key-file').placeholder).toBe('~/.ssh/id_ed25519')
    expect(field('key-file').getAttribute('aria-label')).toBe('Key file')
    expect(visible($('machines-add-key-browse'))).toBe('Browse')
    expect($('machines-add-password')).toBeNull()
    await click($('machines-add-sign-in-password'))
    expect(field('password').type).toBe('password')
    expect(field('password').placeholder).toBe('Password')
    expect($('machines-add-key-file')).toBeNull()
    expect($('machines-add-key-browse')).toBeNull()
  })

  it('a key file typed, or picked with Browse, goes to Connect as its path; none: no key file field in the request', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.connect.mockImplementation(async () => NEW_ANSWER)
    f.remote.pickKeyFile = vi.fn(async () => KEY)
    await mount(page())
    await openAdd()
    await fillIn('lab-host.lan', 'ops', '2222')
    await click(submit())
    expect(sent(f)).toEqual({ host: 'lab-host.lan', user: 'ops', port: 2222, signIn: 'key' })
    // Browse: the path picked fills the field, and starts over.
    await click($('machines-add-key-browse'))
    expect(f.remote.pickKeyFile).toHaveBeenCalledTimes(1)
    expect(field('key-file').value).toBe(KEY)
    expect($('remote-consent')).toBeNull()
    await click(submit())
    expect(sent(f, 1)).toEqual({ host: 'lab-host.lan', user: 'ops', port: 2222, signIn: 'key', keyFile: KEY })
    // A picker closed with nothing keeps what was there.
    f.remote.pickKeyFile.mockImplementation(async () => null)
    await click($('machines-add-key-browse'))
    expect(field('key-file').value).toBe(KEY)
    await type(field('key-file'), '  ~/.ssh/id_rsa ')
    await click(submit())
    expect(sent(f, 2)).toMatchObject({ keyFile: '~/.ssh/id_rsa' })
  })

  it('a password typed goes to Connect on the Password side only; it is never in the page\'s text', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.connect.mockImplementation(async () => NEW_ANSWER)
    await mount(page())
    await openAdd()
    await fillIn('lab-host.lan', 'ops', '2222')
    await type(field('key-file'), KEY)
    await click($('machines-add-sign-in-password'))
    await type(field('password'), 'pa ss word')
    await click(submit())
    expect(sent(f)).toEqual({ host: 'lab-host.lan', user: 'ops', port: 2222, signIn: 'password', password: 'pa ss word' })
    expect(document.body.textContent).not.toContain('pa ss word')
    // Back to Key: the key file only.
    await click($('machines-add-sign-in-key'))
    await click(submit())
    expect(sent(f, 1)).toEqual({ host: 'lab-host.lan', user: 'ops', port: 2222, signIn: 'key', keyFile: KEY })
  })

  it('Fill from a config that keeps a password lends Connect that config\'s (From config); a password typed goes too; another address takes it back', async () => {
    const f = install({ remote: remoteState([ONE], { addMachines: ADD_LIST }) })
    f.remote.connect.mockImplementation(async () => NEW_ANSWER)
    await mount(page())
    await openAdd()
    await click($('machines-add-fill'))
    await click($$('machines-add-fill-item')[0])
    expect(field('password').placeholder).toBe('From config')
    await click(submit())
    expect(sent(f)).toEqual({ host: 'lab-host.lan', user: 'ops', port: 2222, signIn: 'password', fromConfig: 'cfg-lab' })
    await type(field('password'), 'typed')
    expect(field('password').placeholder).toBe('Password')
    await click(submit())
    expect(sent(f, 1)).toEqual({ host: 'lab-host.lan', user: 'ops', port: 2222, signIn: 'password', password: 'typed', fromConfig: 'cfg-lab' })
    await type(field('host'), 'other.lan')
    await click(submit())
    expect(sent(f, 2)).toEqual({ host: 'other.lan', user: 'ops', port: 2222, signIn: 'password', password: 'typed' })
  })

  it('Fill from a key config lends nothing, and clears a key file and a password typed before', async () => {
    const f = install({ remote: remoteState([ONE], { addMachines: ADD_LIST }) })
    f.remote.connect.mockImplementation(async () => NEW_ANSWER)
    await mount(page())
    await openAdd()
    await type(field('key-file'), KEY)
    await click($('machines-add-fill'))
    await click($$('machines-add-fill-item')[1])
    expect(field('key-file').value).toBe('')
    await click(submit())
    expect(sent(f)).toEqual({ host: 'lab-host.lan', user: 'ops', port: 2222, signIn: 'key' })
  })

  it('a change to the key file or the password after it answered starts over', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await toStepTwoAgain(f)
    await type(field('key-file'), KEY)
    expect($('remote-consent')).toBeNull()
    await click(submit())
    expect($('remote-consent')).toBeTruthy()
    await click($('machines-add-sign-in-password'))
    expect($('remote-consent')).toBeNull()
    await click(submit())
    await type(field('password'), 'x')
    expect($('remote-consent')).toBeNull()
  })

  async function toStepTwoAgain(f: ReturnType<typeof install>): Promise<void> {
    f.remote.connect.mockImplementation(async () => NEW_ANSWER)
    await mount(page())
    await openAdd()
    await fillIn('lab-host.lan', 'ops', '2222')
    await click(submit())
    expect($('remote-consent')).toBeTruthy()
  }
})
