/**
 * A command button's secrets after its dialog's Save (2.1.3-beta.38, named
 * secrets): the one place the command bar and Settings > Custom Commands
 * write and delete them, through the two credential channels that exist
 * (save and delete; there is no read channel, and none is added).
 *
 * The keys come from the one helper (shared/command-secret
 * commandSecretKeys, through commandSecretIds and droppedSecretKeys), so the
 * keys written, the keys deleted and the keys main reads at a shell's start
 * are one list. A value goes straight to the keychain and is never kept,
 * logged or put in a record.
 *
 * A write the keychain refuses (no keyring on this Linux, a torn credentials
 * file) or that fails must not pass silently, since the record already says
 * the button has the secret: it says Secret not saved on the tab's toast,
 * once per save, and a console line that names the key only.
 */
import { commandHoldsSecret, commandSecretIds, commandSecretKey, droppedSecretKeys, type SecretFields } from '../../shared/command-secret'
import { configsShownIn, showsInConfig, type ShowsInFields } from '../../shared/command-shows-in'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_MS } from './tab-toast-words'

/** The toast's words. */
export const SECRET_SAVE_WORDS = Object.freeze({ notSaved: 'Secret not saved' })
/** What raised it: a newer one takes its place. */
export const SECRET_SAVE_ORIGIN = 'command-secret'

/**
 * What the card that asks before a button moves into All configs says of
 * its secrets, after its own sentence: nothing for a button that holds
 * none; else that its secret, or its N secrets, then ride every shell on
 * this computer (main loads each secret of every button that shows in a
 * shell's config, and an All configs button shows in all of them). Named
 * secrets count: a button can hold them with no unnamed one.
 */
export function secretsRideWords(cmd: SecretFields): string {
  if (!commandHoldsSecret(cmd)) return ''
  return rideWords('Its', commandSecretIds(cmd).length)
}

/**
 * The same for the card that asks before a SECTION moves into All configs
 * (dragged onto a Global section, or its menu's Move): every button in it
 * moves, so each secret of each of them then rides every shell on this
 * computer. Nothing when none of its buttons holds a secret; else their
 * secret, or their N secrets, counted across the buttons by the one helper,
 * in the scope card's words.
 */
export function sectionSecretsRideWords(members: readonly SecretFields[]): string {
  const holders = members.filter(commandHoldsSecret)
  if (holders.length === 0) return ''
  return rideWords('Their', holders.reduce((n, m) => n + commandSecretIds(m).length, 0))
}

/** How far a save widens where a button's secrets ride: into every shell,
 *  or into the saved configs it names. */
export type SecretReach = { every: true } | { every: false; configIds: string[] }

/**
 * Whether a save from the button dialog widens where the button's secrets
 * ride, past its stored record (Shows in: the third consent point, beside
 * the scope card and the section-band card). Main gives every secret of a
 * button to the shells of each config it shows in, by the one show rule
 * (shared/command-shows-in), so the reach is read by that rule: every shell
 * when the draft shows in All configs and the stored record did not (the
 * scope card's words, secretsRideWords); else the saved configs the draft
 * shows in that the stored record did not. Null when nothing widens, when
 * nothing was stored (a new button), or when the draft holds no secret.
 */
export function widenedSecretReach(stored: ShowsInFields | undefined, draft: ShowsInFields & SecretFields): SecretReach | null {
  if (!stored || !commandHoldsSecret(draft)) return null
  if (draft.scope === 'global') return stored.scope === 'global' ? null : { every: true }
  const configIds = configsShownIn(draft).filter((id) => !showsInConfig(stored, id))
  return configIds.length > 0 ? { every: false, configIds } : null
}

/** The one sentence both cards say, after their own. */
function rideWords(whose: 'Its' | 'Their', n: number): string {
  return n > 1
    ? ` ${whose} ${n} secrets then ride the environment of every shell you open on this computer, not only this config's.`
    : ` ${whose} secret then rides the environment of every shell you open on this computer, not only this config's.`
}

/**
 * What a Delete card says of a button's secrets, after its own sentence:
 * the bar's card and Settings' say it by this one helper, so they cannot
 * drift. Nothing for a button that holds none; else its secret, or its N
 * secrets, by the keys the one helper lists (commandSecretIds). Named
 * secrets count: a button can hold them with no unnamed one.
 */
export function secretsGoWords(cmd: SecretFields): string {
  const n = commandSecretIds(cmd).length
  return n === 0 ? '' : n === 1 ? ' Its secret is removed from the keychain.' : ` Its ${n} secrets are removed from the keychain.`
}

/** Who saved, for a failed write: the console line's tag, and the tab whose
 *  toast says it (the bar's own tab; Settings' active tab; none: the
 *  console line only). */
export interface SecretSaveTell {
  who: string
  sessionId: string | null | undefined
}

/** NEW values typed in the button dialog, by secret id: the button's own id
 *  for its unnamed secret, a named secret's id for that one. Never part of a
 *  record. */
export type SecretValues = Readonly<Record<string, string>>

/**
 * Write each new value under its secret's key, for a secret the saved record
 * holds (`after`, with its id: the record as the store will hold it), then
 * delete each key of a secret the save dropped (`before`: the record as it
 * was; none for a new button). A write the keychain refuses, or that fails,
 * is said: a console line per key, naming the key only, and the toast once.
 */
export function writeButtonSecrets(
  before: SecretFields | undefined,
  after: SecretFields,
  values: SecretValues,
  tell: SecretSaveTell,
): void {
  const held = new Set(commandSecretIds(after))
  let told = false
  const fail = (key: string) => {
    console.warn(`[${tell.who}] the secret for`, key, 'was NOT stored (keychain unavailable); the button will type an empty value')
    if (told || !tell.sessionId) return
    told = true
    usePasteHintStore.getState().notify(tell.sessionId, { text: SECRET_SAVE_WORDS.notSaved, tone: 'error', ms: TOAST_MS.paste, origin: SECRET_SAVE_ORIGIN, untilSeen: true })
  }
  for (const [id, value] of Object.entries(values)) {
    if (!held.has(id) || !value) continue
    const key = commandSecretKey(id)
    void Promise.resolve(window.electronAPI.credentials.save(key, value))
      .then((ok) => { if (ok === false) fail(key) })
      .catch(() => fail(key))
  }
  if (!before) return
  for (const key of droppedSecretKeys(before, after)) {
    void Promise.resolve(window.electronAPI.credentials.delete(key)).catch(() => {})
  }
}
