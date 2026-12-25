# ADR-072: On a computer with no key store, the app says how a secret is kept there, and saves it when the person goes on

- Status: Accepted (2.1.3-beta.44)
- Date: 2026-12-25
- Related: ADR-009 (adversarial review), ADR-043 (private windows)

## Context

The app keeps passwords, GitHub sign-ins and protected notes encrypted with what Electron's `safeStorage` offers.
Windows and macOS have a key store of their own. A Linux computer may have none, and the engine can then encrypt only
with a fixed key that is part of it.

## Decision

1. **One place answers** (`src/main/key-store.ts`): `own` (a key store's key), `none` (the engine's fixed key) or
   `closed` (nothing can be encrypted). Every writer and reader of a secret asks it.
2. **`none`: the person is told and chooses.** Before the first password, GitHub sign-in or protected note saved on such
   a computer, the window says how it is kept there (`NoKeyStoreAsk`), and the person saves it or stops. After going on
   it is not asked again. Where the engine chose no key store on Linux, main asks it to use its fixed key, so that the
   save goes through.
3. **A password typed in answer to ssh's own question while a machine is added** is kept with that machine, so the window
   it is typed in asks the same question before the answer goes. **Do not save** signs in with the password all the same
   and keeps nothing. Main keeps such a password only where the person has gone on (`keepMachinePassword`).
4. **`closed`: nothing is saved**, as where the desktop names a key store and it gives no key.
5. **A Claude setup token is kept only with `own`.** It is made to be used on other machines for a year.
6. The built-in browser's kept stores have their own rule (`src/main/browser-store/door.ts`), which reads the same fact
   about a key.

## Consequences

- A fixed key keeps a value from a casual look only: a person or program that can read the app's files can read what is
  saved with it. The app says so where it asks.
- A value saved with a key store's key cannot be read in a run that has none. It stays as it is, and a note that did not
  read is not saved over.
- On a Linux desktop that names a key store none of which answers, the save is refused.
