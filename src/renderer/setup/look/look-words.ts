// Words of the approved drawing that setup/update-words.ts does not hold yet (2.1.3-beta.45). They stand here so the views can be drawn; they belong in
// update-words.ts, with the others. The words at the end are not in the drawing: it has no case for a key's passphrase.
/** The line over the brand label, for a person who had the app under its old name. */
export const isNow = (oldName: string): string => `${oldName} is now`
export const BACK = 'Back'
export const STOP = 'Stop'
export const SETTING_UP = 'Setting up'
export const BROWSE = 'Browse'
export const PASSWORD_FIELD = 'Password'
export const KEY_FIELD = 'Key file'
export const passwordLabel = (user: string): string => `Password for ${user} on this machine`
export const keyLabel = (user: string): string => `Key file for ${user} on this machine`
export const userAt = (user: string, address: string): string => `${user} at ${address}`
export const CLOSE = 'Close'
export const FINISH_UPDATE = 'Finish the update'
export const FINISHING = 'Finishing'
export const FINISHING_LINE = 'Finishing the update.'
export const NOT_FINISHED = 'The update did not finish.'
export const NOTHING_LOST = 'Nothing is lost. Your sessions and settings are still here.'
export const COMPUTER_NAME_LABEL = "This computer's name"
export const THE_HELPER = 'The helper'
export const DONE = 'Done'
export const SESSIONS_WAIT = 'Sessions that wait for it'
export const SESSIONS_COMING = 'Sessions that are coming back'
export const SESSIONS_BACK = 'Sessions that are back'
export const SESSIONS_STAY = 'Sessions that stay in Saved'
export const pageOf = (n: number, of: number): string => `Page ${n} of ${of}`
export const DELETING = 'Deleting'
export const deletingSize = (size: string): string => `Deleting ${size}`
export const TRANSCRIPTS_DONE = 'This app lists your conversations so you can search them.'
export const LOGS_DONE = 'Recorded by older versions.'
export const savedConfig = (name: string): string => `A saved config: ${name}`
// Not in the drawing.
export const PASSPHRASE_FIELD = 'Passphrase'
export const PASSPHRASE_LINE = 'Your key has a passphrase. Type it.'
export const BAD_PASSPHRASE = 'That passphrase was not taken. Type it again.'
export const PASSPHRASE_FIRST = 'Type the passphrase first.'
export const passphraseLabel = (user: string): string => `Passphrase of the key for ${user} on this machine`
