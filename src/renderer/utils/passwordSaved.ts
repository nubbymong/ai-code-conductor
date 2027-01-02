// 2.1.3-beta.30 (lane L8 part 2, item F): a config's SSH password was saved to
// this computer's credential store from this window. Whether a machine whose
// config keeps a password can be added depends on it (the main process's Add
// list reads the store), so the Machines page, while it is in front, reads its
// Add list again then (RemoteMachinesSection) rather than when it is next
// opened. The config editor saves the password after the config itself, so a
// change of the configs alone comes too early to read it.

type Listener = () => void

const listeners = new Set<Listener>()

/** Call `listener` after each password saved from this window, until the
 *  function this returns is called. */
export function onPasswordSaved(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Save `password` as config `configId`'s SSH password (the credential
 *  store's own door), then tell the listeners, once it is stored. */
export async function saveConfigPassword(configId: string, password: string): Promise<boolean> {
  const saved = await window.electronAPI.credentials.save(configId, password)
  if (saved) {
    for (const listener of [...listeners]) {
      try { listener() } catch { /* a listener's fault is its own */ }
    }
  }
  return saved
}
