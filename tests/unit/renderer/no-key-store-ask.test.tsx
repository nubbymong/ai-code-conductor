// @vitest-environment jsdom
// 2.1.3-beta.44: on a computer with no key store, the person is told before a password, a GitHub sign-in or a protected note is
// saved, and goes on or stops; asked until they have once gone on.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, resolve } from 'path'
import type { KeyStoreKind } from '../../../src/shared/setup-token'
import { NoKeyStoreAsk, NO_KEY_STORE_WORDS, savingASecret, useNoKeyStore } from '../../../src/renderer/components/NoKeyStoreAsk'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import RemoteSignInDialog from '../../../src/renderer/components/RemoteSignInDialog'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
const update = vi.fn(async (u: { noKeyStoreAccepted?: boolean }) => {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...u } }))
})
const q = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const click = async (id: string) => { await act(async () => { q(id)!.click() }) }

async function shown(kind: KeyStoreKind) {
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { keyStore: { kind: async () => kind } }
  await act(async () => { root.render(<NoKeyStoreAsk />) })
}

beforeEach(() => {
  useNoKeyStore.setState({ kind: null, pending: null })
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, noKeyStoreAccepted: undefined }, updateSettings: update }))
  update.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => { act(() => root.unmount()); container.remove() })

describe('a save on a computer with no key store', () => {
  it('waits until the person goes on, then is not asked about again', async () => {
    await shown('none')
    const save = vi.fn()
    await act(async () => { savingASecret(save) })
    expect(save).not.toHaveBeenCalled()
    expect(q('no-key-store')!.textContent).toContain(NO_KEY_STORE_WORDS)
    await click('no-key-store-go')
    expect(save).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith({ noKeyStoreAccepted: true })
    expect(q('no-key-store')).toBeNull()
    await act(async () => { savingASecret(save) })
    expect(save).toHaveBeenCalledTimes(2)
    expect(q('no-key-store')).toBeNull()
  })

  it('is not made where the person stops, and is asked about again', async () => {
    await shown('none')
    const save = vi.fn()
    await act(async () => { savingASecret(save) })
    await click('no-key-store-stop')
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    await act(async () => { savingASecret(save) })
    expect(q('no-key-store')).not.toBeNull()
  })

  it('Escape stops it', async () => {
    await shown('none')
    const save = vi.fn()
    await act(async () => { savingASecret(save) })
    await act(async () => { q('no-key-store-go')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(q('no-key-store')).toBeNull()
    expect(save).not.toHaveBeenCalled()
  })

  it.each([['none', 0], ['own', 1]] as const)('pressed before main has said what the key store is (%s): main is asked, and the save waits', async (kind, made) => {
    await shown(kind)
    useNoKeyStore.setState({ kind: null, pending: null })
    const save = vi.fn()
    await act(async () => { savingASecret(save); expect(save).not.toHaveBeenCalled() })
    expect(save).toHaveBeenCalledTimes(made)
    expect(q('no-key-store') !== null).toBe(made === 0)
  })

  it.each(['own', 'closed'] as const)('is made at once where the key store is %s', async (kind) => {
    await shown(kind)
    const save = vi.fn()
    await act(async () => { savingASecret(save) })
    expect(save).toHaveBeenCalledTimes(1)
  })
})

// Every place the window saves one of the three asks first.
describe('every place that saves a password, a GitHub sign-in or a protected note', () => {
  const root2 = resolve(__dirname, '../../../src/renderer')
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : []
  })
  const rel = (p: string) => p.slice(root2.length + 1).replace(/\\/g, '/')
  const saving = (re: RegExp) => files(root2).filter((p) => re.test(readFileSync(p, 'utf8'))).map(rel).sort()

  it('a GitHub sign-in and a protected note are saved from places that ask', () => {
    const places = saving(/github\.(addPat|oauthStart)\(|notes\.save\(/)
    expect(places).toEqual(['components/command-bar/NotesTool.tsx', 'components/github/config/AddProfileModal.tsx', 'onboarding/GitHubStep.tsx'])
    for (const p of places) expect(readFileSync(join(root2, p), 'utf8'), p).toContain('savingASecret(')
  })

  // A password is written by these two helpers, and each of their callers asks: the config editor and the button dialog.
  // A machine's password is kept by its Add.
  it('a password is saved from places that ask', () => {
    expect(saving(/credentials\.save\(/)).toEqual(['lib/command-secret-save.ts', 'utils/configSecrets.ts', 'utils/passwordSaved.ts'])
    for (const p of ['components/ConfigEditor.tsx', 'components/CommandDialog.tsx', 'components/machines/AddMachinePanel.tsx']) {
      expect(readFileSync(join(root2, p), 'utf8'), p).toContain('savingASecret(')
    }
  })
})

// A machine's password typed in answer to ssh's own question, during an Add, is kept: the window it is typed in asks too.
describe('the window a machine\'s password is typed in, on a computer with no key store', () => {
  const ASK = { id: 'a'.repeat(32), kind: 'password' as const, machine: 'dev@box:22', subject: 'dev@box', firstConnection: true, waitMs: 60_000 }
  const answer = vi.fn(async () => true)
  async function asked(kind: KeyStoreKind, over: Partial<typeof ASK> | { kind: 'passphrase' } = {}) {
    let push: (a: unknown) => void = () => {}
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { keyStore: { kind: async () => kind }, machines: { remote: { onSignInAsk: (cb: (a: unknown) => void) => { push = cb; return () => {} }, signInAnswer: answer } } }
    await act(async () => { root.render(<><RemoteSignInDialog /><NoKeyStoreAsk /></>) })
    await act(async () => { push({ ...ASK, ...over }) })
    const input = q('remote-sign-in-value') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'made up words')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click('remote-sign-in-send')
  }
  beforeEach(() => { answer.mockClear() })

  it('asks before the password is kept; Save keeps it from here on, and the answer goes after that was saved', async () => {
    await asked('none')
    expect(q('no-key-store')!.textContent).toContain(NO_KEY_STORE_WORDS)
    expect(answer).not.toHaveBeenCalled()
    await click('no-key-store-go')
    expect(answer).toHaveBeenCalledWith({ id: ASK.id, answer: 'made up words', keep: false })
    expect(update.mock.invocationCallOrder[0]).toBeLessThan(answer.mock.invocationCallOrder[0])
    expect(q('remote-sign-in')).toBeNull()
  })

  it('Do not save signs in with the password and keeps nothing', async () => {
    await asked('none')
    await click('no-key-store-stop')
    expect(answer).toHaveBeenCalledTimes(1)
    expect(answer).toHaveBeenCalledWith({ id: ASK.id, answer: 'made up words', keep: false })
    expect(update).not.toHaveBeenCalled()
    expect(q('remote-sign-in')).toBeNull()
  })

  it.each([
    ['a computer with a key store', 'own' as const, {}],
    ['a password no Add asks for, which is never kept', 'none' as const, { firstConnection: false }],
    ['a key passphrase, which is never kept', 'none' as const, { kind: 'passphrase' as const }],
  ])('asks nothing on %s', async (_what, kind, over) => {
    await asked(kind, over)
    expect(q('no-key-store')).toBeNull()
    expect(answer).toHaveBeenCalledTimes(1)
  })
})
