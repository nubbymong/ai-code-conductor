// 2.1.3-beta.42 (lane WAIT42, PR 1): keptOnMachine, the one reading of "its
// machine keeps this tab's session" (shared/ssh-persistent.ts). It is the saved
// mark (remoteVia 'helper' with the machine's device id) AND an SSH Persistent
// Connection that is not a Terminal only tab. Read by the app for a declined
// tab and later by the Resume window and by main, so it is pinned alone.
import { describe, it, expect } from 'vitest'
import { keptOnMachine, persistentTab } from '../../../src/shared/ssh-persistent'

const DID = '0123456789abcdef0123456789abcdef'
const tab = (over: Record<string, unknown> = {}) => ({
  sessionType: 'ssh', remoteVia: 'helper', remoteDid: DID, sshConfig: { host: 'box.example' }, ...over,
})

describe('keptOnMachine', () => {
  it('a marked SSH tab on an SSH Persistent Connection is kept: a config that never chose, and one that chose it', () => {
    expect(keptOnMachine(tab())).toBe(true)
    expect(keptOnMachine(tab({ sshConfig: { detachable: true } }))).toBe(true)
    expect(keptOnMachine(tab({ shellOnly: false }))).toBe(true)
  })

  it('the mark alone is not enough: a tab whose own record says SSH (detachable false) ended with the app', () => {
    expect(keptOnMachine(tab({ sshConfig: { detachable: false } }))).toBe(false)
  })

  it('a Terminal only tab is never kept', () => {
    expect(keptOnMachine(tab({ shellOnly: true }))).toBe(false)
  })

  it('an SSH Persistent Connection alone is not enough: no mark, no kept session the app knows of', () => {
    expect(keptOnMachine(tab({ remoteVia: undefined }))).toBe(false)
    expect(keptOnMachine(tab({ remoteVia: 'tmux' }))).toBe(false)
    expect(keptOnMachine(tab({ remoteVia: undefined, remoteDid: undefined }))).toBe(false)
  })

  it('the mark needs the machine: a device id that is missing or is not one reads as not kept (main reads the saved file the same way)', () => {
    for (const remoteDid of [undefined, '', 'not-a-device-id', 'ABCDEF0123456789ABCDEF0123456789', `${DID}0`, DID.slice(1), 42, null, {}]) {
      expect(keptOnMachine(tab({ remoteDid }))).toBe(false)
    }
  })

  it('a local tab and a tab with no SSH block are not kept, whatever else they say', () => {
    expect(keptOnMachine(tab({ sessionType: 'local' }))).toBe(false)
    expect(keptOnMachine(tab({ sessionType: undefined }))).toBe(false)
    expect(keptOnMachine(tab({ sshConfig: undefined }))).toBe(false)
    expect(keptOnMachine(tab({ sshConfig: null }))).toBe(false)
    expect(keptOnMachine(tab({ sshConfig: 'host' }))).toBe(false)
  })

  it('nothing to read is not kept, and nothing throws', () => {
    expect(keptOnMachine(null)).toBe(false)
    expect(keptOnMachine(undefined)).toBe(false)
    expect(keptOnMachine({})).toBe(false)
  })

  it('agrees with persistentTab on the Connection, for every pair of its two inputs', () => {
    for (const detachable of [undefined, true, false]) {
      for (const shellOnly of [undefined, true, false]) {
        expect(keptOnMachine(tab({ sshConfig: { detachable }, shellOnly }))).toBe(persistentTab({ detachable }, shellOnly === true))
      }
    }
  })
})
