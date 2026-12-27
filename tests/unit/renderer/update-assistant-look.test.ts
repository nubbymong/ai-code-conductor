// @vitest-environment jsdom
// What page 2's assistant card is given from the row the first install shows (2.1.3-beta.45).
import { describe, it, expect } from 'vitest'
import { assistantLook } from '../../../src/renderer/setup/assistant-look'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import type { AssistantRowModel } from '../../../src/renderer/setup/useAssistants'

const id = PROVIDER_IDS[1]
const row = (view: Partial<AssistantRowModel['view']>) => ({ id, publisher: 'Them', view: { state: 'ready', f1: '1.0', f2: '', lines: [], otherWays: [], ...view } }) as AssistantRowModel
const facts = { severalAccounts: false, theme: 'dark' as const }

describe('the card of an assistant', () => {
  it('a sign-in has no figure for how far it is', () => {
    const look = assistantLook(row({ state: 'signing-in', action: { word: 'Signing in', do: 'sign-in', busy: true }, bar: { stopWord: 'Cancel' }, lines: ['https://example.com/device'] }), facts)
    expect(look.action).toEqual({ word: 'Signing in', busy: true, stop: 'Cancel' })
    expect(look.progress).toBeUndefined()
  })

  it('an install counts the lines it has printed', () => {
    const look = assistantLook(row({ state: 'installing', action: { word: 'Installing', do: 'install', busy: true }, bar: { stopWord: 'Stop' }, lines: ['one'] }), facts)
    expect(look.progress).toBeCloseTo(0.25)
  })
})
