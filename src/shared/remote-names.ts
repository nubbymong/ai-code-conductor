/**
 * 2.1.3-beta.30 (lane L7 part 2f; the owner's rule of 6 Dec 2026): a remote
 * machine's user name and a session's folder there, as every gate of the app
 * reads them. Any legal Windows account name and folder works end to end: a
 * local Windows account may hold a space, letters outside ASCII and an
 * apostrophe ("Sean O'Brien"), and its profile folder (C:\Users\<name>) holds
 * them too.
 *
 * A NEGATIVE list (what is refused), not a positive one: the names are
 * Windows' own, so what Windows forbids is what is refused, with the few
 * things below that no name needs and that ssh or a reader would trip on.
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
 * cmd.exe line, or a single-quoted PowerShell string. Each of those sinks
 * quotes it for its own reader (remote-helper/session.ts). The old SSH path
 * (pty-manager.ts, ssh-shim.ts) interpolates the folder into its own setup
 * line unquoted, so it keeps its own narrow rule (USUAL_PATH_FOLDER_RE): a
 * folder outside it never starts on that path (remote-helper/index.ts).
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

/** Never in a remote folder, on any system: a control character (a line
 *  end, a tab, NUL, DEL, C1) or a lone surrogate. */
const FOLDER_NEVER_RE = /[\p{Cc}\p{Cs}]/u

/** What Windows forbids in a path: < > " | ? * (and a colon, but the one
 *  after a drive letter, checked apart). */
const WINDOWS_PATH_FORBIDDEN_RE = /[<>"|?*]/

/** Why `folder` is not a session folder the app hands to a machine, or null
 *  when it is. `windowsHost`: the machine is a Windows one, so what Windows
 *  forbids in a path is refused too; on any other a folder may hold anything
 *  but a control character (a space, an apostrophe, `$`, a backtick, `&`,
 *  `;`, brackets, `%`, `!`, `^` and letters outside ASCII included). */
export function remoteFolderProblem(folder: unknown, windowsHost: boolean): string | null {
  if (typeof folder !== 'string' || folder === '') return 'it is empty'
  if (folder.length > REMOTE_FOLDER_MAX) return `it is longer than ${REMOTE_FOLDER_MAX} characters`
  if (FOLDER_NEVER_RE.test(folder)) return 'it holds a control character (a line end, a tab, NUL or the like)'
  if (windowsHost) {
    if (WINDOWS_PATH_FORBIDDEN_RE.test(folder)) return 'it holds a character Windows forbids in a path (< > " | ? *)'
    // Lane L7 part 2f's fix round (the independent review's NIT): `C:` alone
    // and the drive-relative `C:work` name no folder from the drive's root;
    // the launch would join them under the home and refuse them there
    // (remote-helper/session.ts sessionFolderOn), so Save and the door
    // refuse them first.
    if (/^[A-Za-z]:(?![\\/])/.test(folder)) return 'it names a drive with no \\ or / after its colon (C:\\ or C:/ is the drive\'s root)'
    if (folder.indexOf(':', /^[A-Za-z]:/.test(folder) ? 2 : 0) !== -1) return 'it holds a colon other than the one after a drive letter'
  }
  return null
}

/** The folders the old SSH path takes (ssh-shim.ts SAFE_REMOTE_PATH_RE, which
 *  interpolates the folder into its setup line's `cd`): letters, digits and
 *  `_ . / - ~`. A folder outside it starts only through the session helper. */
export const USUAL_PATH_FOLDER_RE = /^[~A-Za-z0-9_./-]+$/
