// @vitest-environment jsdom
//
// 2.1.3-beta.44: a conversation of another machine is found on the Transcripts page under that machine's name, never its id: in a
// list row, a search match, the machines' group and the open conversation's head; one the app no longer holds reads Another
// machine. Every machine here is made up.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, it, expect, beforeEach } from 'vitest'
import { useMachineName } from '../../../src/renderer/components/logs/ConversationList'
import { groupLabel } from '../../../src/renderer/components/logs/list-words'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import type { ConversationGroup } from '../../../src/shared/logs-conversations'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const DID = 'a'.repeat(32)
const GONE = 'b'.repeat(32)
const group = (key: string): ConversationGroup => ({ key, name: key || null, count: 1, live: 0, lastTs: 1 }) as ConversationGroup

const named = async (): Promise<(id: string) => string> => {
  let name!: (id: string) => string
  const Probe = () => { name = useMachineName(); return null }
  const root = createRoot(document.createElement('div'))
  await act(async () => { root.render(<Probe />) })
  return name
}

beforeEach(() => {
  useHostAccountsStore.setState({ machines: [{ did: DID, label: 'build\u202Ebox', target: 'dev@build-box.lan:22' }] as never })
})

describe('a machine on the Transcripts page', () => {
  it('is named as the app names it, cleared of control characters; a removed one is Another machine', async () => {
    const name = await named()
    expect(name(DID)).toBe('build box')
    expect(name(GONE)).toBe('Another machine')
    expect(name('pi')).toBe('pi')
  })

  it('heads its group by that name', async () => {
    const name = await named()
    expect(groupLabel('machines', group(DID), 0, undefined, name)).toBe('build box')
    expect(groupLabel('machines', group(''), 0, undefined, name)).toBe('This computer')
  })
})
