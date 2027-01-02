// 2.1.3-beta.44: on a computer with no key store of its own, the person is told before a password, a GitHub sign-in or a
// protected note is saved, and goes on or stops. Asked until they have once gone on. Main answers whether there is one (key-store.ts).
import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import type { KeyStoreKind } from '../../shared/setup-token'
import { useSettingsStore } from '../stores/settingsStore'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel } from './ui/Dialog'

export const NO_KEY_STORE_TITLE = 'No key store on this computer'
export const NO_KEY_STORE_WORDS = 'Passwords, GitHub sign-ins and protected notes are saved here with a fixed key. A person or program that can read your files can read them.'

export const useNoKeyStore = create<{ kind: KeyStoreKind | null; pending: (() => void) | null; without?: (() => void) | null }>(() => ({ kind: null, pending: null }))

/** Run `save`, which keeps a secret; on a computer with no key store, only once the person has gone on. `without`: what runs
 *  instead where they do not, for a step that goes on either way and keeps nothing. */
export function savingASecret(save: () => void, without?: () => void): void {
  const go = (kind: KeyStoreKind | null): void => {
    if (kind === 'none' && !useSettingsStore.getState().settings.noKeyStoreAccepted) useNoKeyStore.setState({ kind, pending: save, without: without ?? null })
    else save()
  }
  // Pressed before main has said which it is: main is asked now, and the save waits for the answer.
  const { kind } = useNoKeyStore.getState()
  const api = kind === null ? window.electronAPI?.keyStore : undefined
  if (!api) go(kind)
  else void api.kind().then((said) => { useNoKeyStore.setState({ kind: said }); go(said) }, () => go(null))
}

export function NoKeyStoreAsk() {
  const pending = useNoKeyStore((s) => s.pending)
  const panel = useRef<HTMLDivElement>(null)
  const stop = (): void => {
    const { without } = useNoKeyStore.getState()
    useNoKeyStore.setState({ pending: null, without: null })
    without?.()
  }
  useEffect(() => {
    void window.electronAPI.keyStore?.kind().then((kind) => useNoKeyStore.setState({ kind })).catch(() => undefined)
  }, [])
  useFocusTrap(panel, !!pending)
  useEffect(() => {
    if (!pending) return
    // Escape stops this save, and does not also close the dialog or page it was asked from (their listeners are on the document).
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      stop()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [pending])
  if (!pending) return null
  const goOn = (): void => {
    useNoKeyStore.setState({ pending: null, without: null })
    void useSettingsStore.getState().updateSettings({ noKeyStoreAccepted: true })
    pending()
  }
  return (
    // Above the dialog or page the save was asked from.
    <DialogOverlay z="z-[150]" testId="no-key-store">
      <DialogPanel ariaLabel={NO_KEY_STORE_TITLE} role="alertdialog" panelRef={panel}>
        <DialogHeader title={NO_KEY_STORE_TITLE} subtitle={NO_KEY_STORE_WORDS} />
        <DialogFooter>
          <DialogButton onClick={stop} testId="no-key-store-stop">Do not save</DialogButton>
          <DialogButton variant="primary" onClick={goOn} testId="no-key-store-go">Save</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
