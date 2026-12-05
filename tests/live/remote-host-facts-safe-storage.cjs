'use strict'
/**
 * Fact F21 of plan 2.1.3-beta.30 (section 6, step L7.1; aicc_planning#519):
 * on GitHub's ubuntu-latest runner, can a job run a secret service that
 * Electron's storage uses. Started by the dispatch-only `remote-host-facts-linux`
 * job of ci.yml as Electron's main script, once with no secret service and once
 * inside a D-Bus session with an unlocked GNOME keyring; it prints one
 * `AICC-F21 <json>` line with the storage back end Electron chose, whether it
 * says encryption is available, and whether a made-up value comes back from an
 * encrypt and decrypt round trip. It stores nothing and reads no real secret.
 */
const { app, safeStorage } = require('electron')

app.whenReady().then(() => {
  const out = { available: null, backend: null, roundTrip: null }
  // Availability first: the back end is chosen when storage is first used.
  try {
    out.available = safeStorage.isEncryptionAvailable()
  } catch (err) {
    out.availableError = String(err && err.message ? err.message : err)
  }
  try {
    out.backend = safeStorage.getSelectedStorageBackend()
  } catch (err) {
    out.backendError = String(err && err.message ? err.message : err)
  }
  if (out.available) {
    try {
      out.roundTrip = safeStorage.decryptString(safeStorage.encryptString('aicc-f21-made-up')) === 'aicc-f21-made-up'
    } catch (err) {
      out.roundTripError = String(err && err.message ? err.message : err)
    }
  }
  process.stdout.write(`AICC-F21 ${JSON.stringify(out)}\n`, () => app.exit(0))
})
