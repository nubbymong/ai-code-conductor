/**
 * 2.1.3-beta.30 (lane L7 part 2f; the owner's rule of 6 Dec 2026): a remote
 * machine's user name and a session's folder there, as every gate of the app
 * reads them. Any legal Windows account name and folder works end to end: a
 * local Windows account may hold a space, letters outside ASCII and an
 * apostrophe ("Sean O'Brien"), and its profile folder (C:\Users\<name>) holds
 * them too.
 *
 * The user name rule is a NEGATIVE list (what is refused): the names are
 * Windows' own, so what Windows forbids is what is refused, with the few
 * things below that no name needs and that ssh or a reader would trip on.
 * The folder rule is a POSITIVE list (lane L7 part 2g, the orchestrator's
 * decision of 6 Dec 2026: no more than the owner's rule needs while the
 * adversarial pass waits for #320): letters of any script, digits, spaces,
 * an apostrophe and `. _ - ~ /`, on a Windows machine also `\` and a drive
 * letter with its colon at the start (remoteFolderProblem).
 * The spawn's IPC door (ipc/pty-handlers.ts), the old path's argv builder
 * (ssh-args.ts), the session helper's ssh (remote-helper/ssh-exec.ts, which
 * Add, Check and the machine records use) and the New Session dialog all ask
 * these rules, so they cannot drift apart. The old path's two gates ask the
 * user name rule for a machine their config names Windows, and for any
 * other what they took before (usualPathUserNameProblem).
 *
 * Where a name or folder goes: a user name is one argument of ssh's (after
 * `-l`, or the `user@host` destination of the old path), never part of a
 * command a shell reads; a folder is a field of the helper's launch, or one
 * argument of the sh wrapper (`cd -- "$1"`), or carried in a variable of a
 * cmd.exe line, or a single-quoted PowerShell string (remote-helper/
 * session.ts); on the usual SSH path it is one operand of its setup line's
 * `cd --`, quoted (posixFolderOperand). Each of those sinks quotes it for
 * its own reader, a second layer behind the folder rule.
 */

/** The most characters (code points) a remote user name may hold. */
export const REMOTE_USER_MAX = 64

/** Never in a user name: a control character (C0, DEL, C1), a format
 *  character (an invisible one, a direction mark), a line or paragraph
 *  separator, a lone surrogate. */
const USER_NEVER_RE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u

/** The characters Windows forbids in a user name (" / \ [ ] : ; | = , + * ? <
 *  > @), but the separators of the two qualified forms the app takes: `\`
 *  once (DOMAIN\user) and `@` (user@domain). */
const WINDOWS_USER_FORBIDDEN_RE = /["/[\]:;|=,+*?<>]/

/** The words of a refused user name, for every gate that refuses one. */
export const REMOTE_USER_RULE = 'a user name may hold up to 64 characters: letters of any script, digits, spaces inside it, an apostrophe and the other characters Windows allows in a user name; never a control or invisible character, white space at either end, a dash first or right after a space, more than one backslash or one at either end, @ first, a name of dots alone, or a character Windows forbids in one (" / [ ] : ; | = , + * ? < >)'

/** Why `name` is not a user name any machine's could be, whatever its
 *  system, or null: empty, a control or invisible character, white space at
 *  either end, a dash first or right after white space. */
function userNameBasicsProblem(name: unknown): string | null {
  if (typeof name !== 'string' || name === '') return 'it is empty'
  if (USER_NEVER_RE.test(name)) return 'it holds a control, invisible or direction character'
  if (/^\s|\s$/.test(name)) return 'it starts or ends with white space'
  // ssh reads an argument that starts with `-` as an option (#265); OpenSSH
  // from 9.6 refuses white space then `-` in a user name on its command line.
  if (name.startsWith('-')) return 'it starts with a dash'
  if (/\s-/.test(name)) return 'it has a dash right after white space'
  return null
}

/** Why `name` is not a user name the app hands to ssh, or null when it is. */
export function remoteUserNameProblem(name: unknown): string | null {
  if (typeof name !== 'string' || name === '') return 'it is empty'
  if ([...name].length > REMOTE_USER_MAX) return `it is longer than ${REMOTE_USER_MAX} characters`
  const basic = userNameBasicsProblem(name)
  if (basic) return basic
  if (WINDOWS_USER_FORBIDDEN_RE.test(name)) return 'it holds a character Windows forbids in a user name (" / [ ] : ; | = , + * ? < >)'
  const parts = name.split('\\')
  if (parts.length > 2 || parts.some((p) => p === '')) return 'it holds more than one backslash, or one at either end'
  if (name.startsWith('@')) return 'it starts with @'
  if (/^[.\s]+$/.test(parts[parts.length - 1])) return 'it is made of dots alone'
  return null
}

/**
 * Lane L7 part 2f's fix round (the independent review: the usual SSH path's
 * door narrowed without saying so): the user name rule of the usual SSH
 * path (its IPC door, ipc/pty-handlers.ts, and its argv builder,
 * ssh-args.ts). On a machine its config names Windows (`windowsHost`), the
 * shared rule above. On any other, what that door took before this lane (no
 * dash first, no white space), widened as the owner's rule widens it (white
 * space inside the name): a character Windows forbids in a user name is
 * taken there, as before, because a Linux or Mac account may hold one (a
 * winbind name such as `CORP+jdoe`), and so are a name past 64 characters,
 * two backslashes, `@` first and dots alone. Still refused on every machine:
 * empty, a control or invisible character, white space at either end, a
 * dash first or right after white space. The name stays one argv entry
 * there (`<user>@<host>`, which ssh splits at its last `@`), which no shell
 * reads; ssh says its own words for a character it refuses. The session
 * helper's gates (remote-helper/ssh-exec.ts, machines.ts) keep the shared
 * rule on every machine, as their positive list refused those characters
 * before this lane too.
 */
export function usualPathUserNameProblem(name: unknown, windowsHost: boolean): string | null {
  return windowsHost ? remoteUserNameProblem(name) : userNameBasicsProblem(name)
}

/** The most characters a remote folder may hold (Windows' long paths reach
 *  32,767; no folder a person types comes near this). */
export const REMOTE_FOLDER_MAX = 4096

/**
 * Lane L7 part 2g (the orchestrator's decision of 6 Dec 2026: the beta takes
 * no more than the owner's rule needs, while the adversarial pass waits for
 * #320): a character any session folder may hold, on any machine: a letter
 * of any script with its marks (`\p{L}`, `\p{M}`), a digit of any script
 * (`\p{N}`), a space, an apostrophe and `. _ - ~ /`. The owner's rule (6 Dec
 * 2026) names spaces, accented letters and apostrophes; nothing else a shell
 * acts on is taken. On a Windows machine also the backslash, and a drive
 * letter with its colon at the start (remoteFolderProblem).
 */
const FOLDER_CHAR_RE = /^[\p{L}\p{M}\p{N} '._~/-]$/u

/** What a folder may hold, in the words of a refusal. */
const FOLDER_TAKES = 'letters, digits, spaces, an apostrophe and . _ - ~ / only'
const WINDOWS_FOLDER_TAKES = 'letters, digits, spaces, an apostrophe, . _ - ~ / \\ and a drive such as C:\\ at its start only'

/** One refused character, named so a person can find it: the character and
 *  its code point, or for one that cannot be seen, what it is. */
function folderCharacterWords(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0
  const u = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
  if (ch === '\t') return `a tab (${u})`
  if (ch === '\n' || ch === '\r') return `a line end (${u})`
  if (cp === 0) return `NUL (${u})`
  if (/[\p{C}\p{Z}]/u.test(ch)) return `an invisible character (${u})`
  return `${ch} (${u})`
}

/**
 * Why `folder` is not a session folder the app hands to a machine, or null
 * when it is: one clause, lower case and without its full stop, that names
 * the refused character (remoteFolderRefusal makes it the sentence a person
 * reads). `windowsHost`: the machine is a Windows one, so a backslash and a
 * drive letter with its colon at the start (`C:\`, `C:/`) are taken too.
 * Refused: any other character (`$ & ; \` % ! ^ ( ) { } [ ] < > | " , = + * ?
 * # @`, a colon elsewhere, a control or invisible character, a line end,
 * NUL), a space at either end, a folder of dots alone, a drive with no `\` or
 * `/` after its colon (`C:`, `C:work`), and on any other machine a backslash
 * and every colon.
 */
export function remoteFolderProblem(folder: unknown, windowsHost: boolean): string | null {
  const takes = windowsHost ? WINDOWS_FOLDER_TAKES : FOLDER_TAKES
  if (typeof folder !== 'string' || folder === '') return 'the remote directory is empty'
  if (folder.length > REMOTE_FOLDER_MAX) return `the remote directory is longer than ${REMOTE_FOLDER_MAX} characters`
  const drive = windowsHost && /^[A-Za-z]:/.test(folder)
  let at = 0
  for (const ch of folder) {
    const taken = FOLDER_CHAR_RE.test(ch) || (windowsHost && (ch === '\\' || (ch === ':' && drive && at === 1)))
    if (!taken) return `the remote directory cannot hold ${folderCharacterWords(ch)}: it takes ${takes}`
    at += ch.length
  }
  // Lane L7 part 2f's fix round (the independent review's NIT): `C:` alone
  // and the drive-relative `C:work` name no folder from the drive's root.
  if (drive && !/^[A-Za-z]:[\\/]/.test(folder)) return 'the remote directory names a drive with no \\ or / after its colon (C:\\ or C:/ is the drive\'s root)'
  if (folder.startsWith(' ') || folder.endsWith(' ')) return 'the remote directory cannot start or end with a space'
  if (/^\.+$/.test(folder)) return 'the remote directory cannot be made of dots alone'
  return null
}

/** The one sentence a refused folder is told with, where its config is
 *  added or edited (the New Session dialog) and by the spawn's door
 *  (ipc/pty-handlers.ts), or null when the folder is taken. */
export function remoteFolderRefusal(folder: unknown, windowsHost: boolean): string | null {
  const why = remoteFolderProblem(folder, windowsHost)
  return why === null ? null : `${why.charAt(0).toUpperCase()}${why.slice(1)}.`
}

/** Never in the folder a launch starts in, on any system: a control
 *  character (a line end, a tab, NUL, DEL, C1) or a lone surrogate. */
const FOLDER_NEVER_RE = /[\p{Cc}\p{Cs}]/u

/** What Windows forbids in a path: < > " | ? * (and a colon, but the one
 *  after a drive letter, checked apart). */
const WINDOWS_PATH_FORBIDDEN_RE = /[<>"|?*]/

/**
 * The second layer, lane L7 part 2f's rule (kept by part 2g): why the whole
 * folder a launch starts in through the session helper (the machine's own
 * home joined with the config's folder, remote-helper/session.ts remoteCwd)
 * cannot be given to the shell lines that start it, or null. The config's
 * folder is held to remoteFolderProblem first; the home is the machine's
 * own (read by Add and Check), so it may hold what the account's name holds
 * (a `$`, `&`, `(`, `%` or `!` Windows allows in a user name), and each sink
 * quotes it for its reader (the sh wrapper's `cd -- "$aicc_dir"`, cmd.exe's
 * CMD_FOLDER_ENV, PowerShell's single-quoted literal), proved on the real
 * shells (tests/unit/remote-helper/session-folder-real-shell.test.ts). Never
 * a control character, and on a Windows machine nothing Windows forbids in
 * a path.
 */
export function launchFolderProblem(folder: unknown, windowsHost: boolean): string | null {
  if (typeof folder !== 'string' || folder === '') return 'it is empty'
  if (folder.length > REMOTE_FOLDER_MAX) return `it is longer than ${REMOTE_FOLDER_MAX} characters`
  if (FOLDER_NEVER_RE.test(folder)) return 'it holds a control character (a line end, a tab, NUL or the like)'
  if (windowsHost) {
    if (WINDOWS_PATH_FORBIDDEN_RE.test(folder)) return 'it holds a character Windows forbids in a path (< > " | ? *)'
    if (/^[A-Za-z]:(?![\\/])/.test(folder)) return 'it names a drive with no \\ or / after its colon (C:\\ or C:/ is the drive\'s root)'
    if (folder.indexOf(':', /^[A-Za-z]:/.test(folder) ? 2 : 0) !== -1) return 'it holds a colon other than the one after a drive letter'
  }
  return null
}


/** A folder word that a POSIX shell reads as itself, left bare: `~`, `~/`
 *  then such a word, or a word of ASCII letters, digits and `_ . / -` with
 *  no `~` in it. */
const BARE_FOLDER_OPERAND_RE = /^(?:~(?:\/[A-Za-z0-9_./-]*)?|[A-Za-z0-9_./-]+)$/

/** Lane L7 part 2g (item F): a session folder of the folder rule's set
 *  (remoteFolderProblem) as one operand of a POSIX shell's `cd --`, for the
 *  usual SSH path's setup line (ssh-shim.ts getRemoteSetupCommand) and its
 *  partner shell's line (ssh-partner-folder.ts partnerFolderLine). A folder
 *  of the old bare set stays bare (`/srv/app`, `~/repo`). Any other is
 *  single-quoted, a single quote in it closed, given escaped and opened
 *  again (`'\''`), with a leading `~/` left outside the quotes, so the shell
 *  still reads it as the home: `~/my work` is `~/'my work'`. A `~` anywhere
 *  else is the character itself (`~bob/x` is `'~bob/x'`, under the home),
 *  as the session helper's path and the setup's own trust mark read it
 *  (remote-helper/session.ts remoteCwd).
 *
 *  Lane L7 part 2g's fix round (the independent review's MINOR 4): the
 *  operand is ASCII only. Both lines are TYPED into the remote's interactive
 *  shell, through its line editor (and, from a Windows app machine, through
 *  ConPTY and ssh.exe first), and a Windows ssh.exe sends no LANG, so a remote
 *  in the C locale reads bash readline's convert-meta default: a byte of a
 *  UTF-8 letter with its high bit set (0xA3, the second byte of the "a" with a
 *  tilde) is a Meta key (M-#, insert-comment), which can end the line early.
 *  So each run of characters outside ASCII is given as the bytes printf
 *  writes, `"$(printf '\303\243')"`, which every POSIX shell reads the same
 *  and the line editor never reads as a key: a folder of any script is typed
 *  as ASCII characters, whatever the locale. */
export function posixFolderOperand(folder: string): string {
  if (BARE_FOLDER_OPERAND_RE.test(folder)) return folder
  const quoted = (s: string): string => `'${s.split("'").join("'\\''")}'`
  const bytes = (s: string): string => Array.from(new TextEncoder().encode(s), (b) => `\\${b.toString(8).padStart(3, '0')}`).join('')
  const word = (s: string): string => {
    let out = ''
    let at = 0
    for (const run of s.matchAll(/[^\x00-\x7f]+/g)) {
      if (run.index > at) out += quoted(s.slice(at, run.index))
      out += `"$(printf '${bytes(run[0])}')"`
      at = run.index + run[0].length
    }
    return at < s.length ? out + quoted(s.slice(at)) : out
  }
  return folder.startsWith('~/') ? `~/${word(folder.slice(2))}` : word(folder)
}
