/**
 * The fixed scripts remote step 1 runs on a Linux host (2.1.3-beta.17, plan
 * section A2; docs/remote/helper-protocol.md sections 1, 4, 6 and 13).
 *
 * Each one runs as `/bin/sh -c '<script>' aicc <values...>`. ssh joins those
 * words into one string the host's login shell parses, so the script text
 * holds no single quote, backslash or line end, and no `!` that csh and tcsh
 * read as history (NEGATE; checked when this module loads), and every value is
 * checked against its own alphabet here, before ssh starts. No value a host
 * reported is put on a command line: every path is built from `$HOME` in the
 * script. The one exception is the first contact
 * (`probe`), which may meet any ssh shell: it runs as `/bin/sh -s <values...>`
 * with the script's text as the first line of the exec's input, so that
 * cmd.exe, which would run the pieces of a `-c` text as commands of its own,
 * is given nothing of it (2.1.3-beta.43).
 *
 * Every script first checks, before it writes, runs or deletes anything:
 * the device id's shape; that `$HOME` is an absolute real folder (not a link,
 * not `/`) owned by the user, and that neither it nor any folder above its
 * real path can be written by its group or by others (each owned by the user
 * or root); then, but for the probe and the install (which may make them),
 * that `~/.aicc` and `~/.aicc/<did>` are real folders the user owns with mode
 * 0700, and that the `owner` marker holds this install's ids. Owner and mode
 * come from `ls -ldn` against `id -u`. A failed check prints
 * `AICC-RESULT <nonce> end refused <reason>` and changes nothing.
 *
 * A script reports in marked lines, `AICC-RESULT <nonce> <key> <value>`, and
 * ends with `AICC-RESULT <nonce> end ok` (or `end refused <reason>`). Script
 * text with no quote or backslash cannot write JSON, so these results are
 * words, not section 6's JSON; the helper's own commands (the self-test)
 * still print theirs. The launcher scripts (version, selftest, list, hold,
 * bridge, sweep and, from 2.1.3-beta.19, field) hash the helper's
 * file before every start and print section 13's
 * `AICC-HASH <nonce> <state> <hex>` line, and run the helper only on `ok`.
 *
 * Layout (section 1): `~/.aicc/<did>/owner` (the marker),
 * `~/.aicc/<did>/helper/<version>-<hash12>/aicc-helper` (0700, never on PATH),
 * `~/.aicc/<did>/store` (the holders' records; the helper makes it 0700). A
 * new file is written to `helper/.new-<nonce>/` first and moved into its
 * folder only once the app has compared its hash with the installer's
 * manifest (commit), or removed (discard). An earlier build's folder is not
 * removed by the commit that installs this build's (a kept session runs the
 * helper its launch named): a Check's `sweep` removes it once no kept
 * session's own files name it, at that same Check when none does then, else
 * at a later one, and says which it removed and which it kept
 * (2.1.3-beta.19; per folder and named from 2.1.3-beta.24).
 * From 2.1.3-beta.18 (plan section
 * 3.2) `~/.aicc/<did>/sessions/<sid>/` (0700) holds one session's own files,
 * which its provider's launch gives (`files`): written before its launch,
 * removed at its end (`unsession`), and by the next Check once its holder is
 * gone (`sweep`, which names each one it removes from 2.1.3-beta.25).
 * From 2.1.3-beta.19 to 2.1.3-beta.24 (section 6.3) the
 * list of kept sessions the app takes at start-up and when the Machines page
 * opens (a script of its own then, `sessions`) removed them too, on a
 * connection the user did not start; from 2.1.3-beta.25 that list is `list`,
 * which removes none, so a folder a quit leaves goes, named, at the next
 * Check (at most SWEEP_SESSIONS_MAX a Check). From
 * 2.1.3-beta.21 (ADR-032) a session's folder may also hold `bin/` (0700), the
 * clipboard stand-in's two scripts; it goes with the folder (`unsession`).
 * Until 2.1.3-beta.41 the `files` script wrote them there and a start that
 * attached to a kept session read whether they were still there (`standin`);
 * from 2.1.3-beta.42 (lane MACP41, stage 6) the session helper makes them
 * itself, for a launch that names its CLI's way to read a picture
 * (`pictures`), and this table has neither the writer nor the reader. From
 * 2.1.3-beta.25 plan phase 5 (ADR-032 R4) a session's folder may also hold
 * `wl`, the session's private Wayland data-control socket, which the holder
 * itself makes for a launch that asks (from stage 6: a CLI that reads the
 * clipboard itself, `pictures: 'clipboard'`); the table's own read of it
 * (`wlsock`) went the same way.
 *
 * From 2.1.3-beta.20 (section 3, Sign in on this machine) each account
 * signed in on the machine has a folder of its own,
 * `~/.aicc/accounts/<profile id>/` (0700, beside the device folders: an
 * account's sign-in is the machine user's, not one install's), which is the
 * CLI's config folder for that account: its sign-in files are its own, and
 * the provider's shared folders and files are links into the CLI's own
 * folder in the home folder (`~/.claude`), never anywhere else. A marker
 * (`.aicc-account`, `aicc-account 1 <profile id> <install id>`) says which
 * install of the app made it; no script reads or removes a folder there
 * without this install's, and another computer's is left as it is
 * (2.1.3-beta.20 fix round, MAJOR-1). `account` makes or
 * refreshes one (its links, and its settings copy from standard input),
 * `accounts` reads every sign-in there and the machine's own through the
 * helper's field mode (only the fields on its list), and `signout` runs the
 * CLI's own sign-out in one, then removes that folder only. Besides
 * `~/.aicc`, the only writes are the shared folders `account` makes in
 * `~/.claude` when one is missing (as the CLI would make it), what the
 * CLI's own sign-out changes, (2.1.3-beta.33) the
 * copies `journals` makes in `~/.claude/projects/<project folder>/`: one
 * conversation's `subagents/`, under the id a switched session goes on
 * under, never replacing a file there, and, from 2.1.3-beta.44, the app's
 * marked skill folders that `homeskills` places in, and takes out of, a CLI's
 * `skills` folder, and what `carryservers` adds to the machine user's own
 * settings file when a tab switches to the machine's own sign-in: MCP servers
 * by name, with the start folder's approvals of its own server file, never
 * replacing an entry there (the new file is staged beside that one and moved
 * over it).
 */
import { APP_PTY_ID_RE, HELPER_FOLDER_RE, NONCE_RE, SHA256_RE, SID_RE } from '../session-helper/protocol'
import { REVIEW_DIFF_MAX_BYTES } from '../review-diff'
import { MAX_PROJECT_SETTINGS_BYTES } from '../settings-text'
import { CONTAINER_NAME_RE } from '../../shared/container-command'
import { PLUGIN_SKILLS, PLUGIN_TREE, STAGED_SKILL_MARK } from '../canvas/canvas-plugin-text'
import { CARRY_MAX_BYTES, CARRY_MAX_ENTRIES, CONVERSATION_ID_RE, PROJECT_FOLDER_RE } from '../sessions/carried-journals'

/** A container's id as the engines print it: 64 lower-case hex. */
export const CONTAINER_ID_RE = /^[0-9a-f]{64}$/

/**
 * Where a machine's container engine is usually installed when its PATH does not say (2.1.3-beta.39, PR 4): ssh runs a command
 * on a Mac through a non-login `/bin/sh -c`, whose PATH is only the system's four folders, while Docker Desktop keeps `docker`
 * in /usr/local/bin and in `.docker/bin` of the user's home (and in its application's own folder), Homebrew keeps it in
 * /opt/homebrew/bin, and podman keeps its in /opt/podman/bin. A fixed list, never text of a config, an entry or a reading of
 * the machine: `$HOME` is the machine's own variable, read by its own shell inside double quotes. The folders are appended
 * AFTER the machine's own PATH, so an engine the machine's PATH names is still the one that runs.
 */
export const ENGINE_FOLDERS: readonly string[] = Object.freeze([
  '/usr/local/bin', '/opt/homebrew/bin', '/opt/podman/bin', '$HOME/.docker/bin', '/Applications/Docker.app/Contents/Resources/bin',
])

/** The one assignment that appends ENGINE_FOLDERS to PATH: no single quote, no backslash, no line end (scriptTextProblem). */
export const ENGINE_PATH_WORDS = `PATH="$PATH:${ENGINE_FOLDERS.join(':')}"`

/**
 * The same list as the head before a Mac's container exec. The exec line is read by the account's own login shell (ssh runs
 * `$SHELL -c <line>`), not by /bin/sh, and a login shell passes a single-quoted word through unchanged (the sh family, csh, tcsh and fish;
 * protocol section 4), so the assignment goes in one: a `/bin/sh -c '...' aicc` head, the shape of the sudo head (host-scripts.ts SUDO_STDIN_HEAD),
 * that sets PATH and runs the rest of the line's words under it (`exec "$@"` looks the engine, or `sudo`, up on the PATH it set).
 * Neither of the forms outside it is read the same everywhere: a leading `PATH=... docker` is sh's own, csh, tcsh and fish (before 3.1)
 * take no `NAME=value command`; and `env "PATH=$PATH:..."` is expanded by the login shell before `env` runs, where csh and tcsh read
 * `$PATH:/` as a variable with a modifier and stop (Bad : modifier in $), and PowerShell and nu read `$PATH` as their own. Same list as
 * ENGINE_PATH_WORDS (no single quote, no backslash), so the head's one single-quoted word has none inside it.
 */
export const ENGINE_PATH_HEAD = `/bin/sh -c '${ENGINE_PATH_WORDS}; export PATH; exec "$@"' aicc `

/**
 * The machine-side `container` script's step that puts the folders on its PATH, and only where the machine's `uname -s` says Darwin. The
 * script is one text for every POSIX machine, while the execs that follow it carry the folders on a Mac alone (host-scripts.ts
 * containerExecCommand): a Linux machine's facts must not find an engine its execs could not run (a 127 and a generic start error, where
 * the facts should have said No engine). A machine with no uname on its PATH is not read as a Mac.
 */
export const ENGINE_FOLDERS_STEP = `case "$(uname -s 2>/dev/null)" in Darwin) mac=1; ${ENGINE_PATH_WORDS}; export PATH;; esac`

/** The container script's operations, engines and sudo policies (a closed set of words, never text of a config). */
export const CONTAINER_OPERATION_RE = /^(inspect|start)$/
export const CONTAINER_ENGINE_RE = /^(docker|podman)$/
export const CONTAINER_SUDO_POLICY_RE = /^(plain|n|stdin)$/
/** A container's name as the script takes it: the name rule every container command is built from, at most 255 (the entry reader's bound). */
export const CONTAINER_SCRIPT_NAME_RE = new RegExp(`^(?=.{1,255}$)${CONTAINER_NAME_RE.source.slice(1, -1)}$`)

/** A device id (section 1): 32 random lower-case hex characters. */
export const DID_RE = /^[0-9a-f]{32}$/
/** This app install's id: 32 lower-case hex characters. */
export const INSTALL_ID_RE = /^[0-9a-f]{32}$/
/** A size in bytes: a plain decimal of at most 9 digits (under 1 GB). */
const SIZE_RE = /^[1-9][0-9]{0,8}$/
/** A holder's label: an app session id that starts with a letter or digit. */
export const LABEL_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

/** The away clock a holder of a remote session gets (section 15's default). */
export const REMOTE_AWAY_SECS = 120

/** A holder's kind, as the hold script takes it (2.1.3-beta.19 section 1.2):
 *  `away`, a plain SSH tab's, with the away clock (REMOTE_AWAY_SECS); or
 *  `until-ended`, an SSH Persistent tab's, which no clock ends: it ends with
 *  its CLI, at term.end, or with the host (section 1.1's `--until-ended`). */
export type HolderKind = 'away' | 'until-ended'
export const HOLDER_KIND_RE = /^(away|until-ended)$/

/** The result line the `anchor` script prints once its hold
 *  printed the holder's record (`AICC-RESULT <nonce> anchored yes`); its exec
 *  stays open from then on. */
export const ANCHOR_HELD = 'anchored yes'

// ── the characters the scripts' patterns name ───────────────────────────────

/** Digits and letters written out one by one, for the brackets of a shell
 *  pattern (2.1.3-beta.25). A range there, such
 *  as `a-z` or `0-9`, follows the host's locale in bash before 5.0, where
 *  globasciiranges is off (RHEL and Rocky 8 run bash 4.4 as /bin/sh): under
 *  a UTF-8 locale `[a-z]` also takes `Z` and an e with an acute accent,
 *  `[a-f]` takes `B`, and `[0-9]` takes a superscript two. A list of the
 *  characters themselves takes those and no other, in every shell and
 *  locale. So no script's pattern holds a range, and a `grep` given one (the
 *  helper folder check, HELPER_FOLDER_ERE, and the pick of git's variables)
 *  runs under `LC_ALL=C`, whose ranges go by the characters' codes
 *  (tests/unit/remote-helper/scripts-locale-ranges.test.ts). */
const DIGITS = '0123456789'
const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
/** csh and tcsh as the login shell read a `!` as a history word, inside single
 *  quotes too, unless a blank, a `=` or a `(` follows it, and stop there
 *  (#911). So a script keeps its `!` in `nt`, set here, once, before its first
 *  pattern (CHECKS; the container script's own head), and a pattern names `nt`: an unquoted expansion's
 *  characters are the pattern's own in every sh. */
const NEGATE = 'nt="! "; nt="${nt% }"'
/** A pattern's one character that is none of `chars`. */
const noneOf = (chars: string): string => `[\${nt}${chars}]`
/** A digit. */
const DIGIT = `[${DIGITS}]`
/** Not a digit; not a lower-case hex digit. */
const NOT_DIGIT = noneOf(DIGITS)
const NOT_HEX = noneOf(`${DIGITS}abcdef`)
/** Not a lower-case letter; not an upper-case one. */
const NOT_LOWER = noneOf(LOWER)
const NOT_UPPER = noneOf(UPPER)
/** Not a letter or digit; not a lower-case letter or digit. */
const NOT_ALNUM = noneOf(`${DIGITS}${UPPER}${LOWER}`)
const NOT_LOWER_ALNUM = noneOf(`${DIGITS}${LOWER}`)
/** Not one of a session id's characters (SID_RE): letters, digits, `_` and `-`. */
const NOT_SID = noneOf(`${DIGITS}${UPPER}${LOWER}_-`)
/** Not one of an account profile id's (ACCOUNT_PROFILE_RE) or a CLI word's
 *  (CLI_WORD_RE): lower-case letters, digits and `-`; nor, with `,`, of a
 *  list of them. */
const NOT_PROFILE = noneOf(`${DIGITS}${LOWER}-`)
const NOT_PROFILES = noneOf(`${DIGITS}${LOWER},-`)
/** Not one of a config variable's (CONFIG_VAR_RE): upper-case letters, digits and `_`. */
const NOT_VARIABLE = noneOf(`${DIGITS}${UPPER}_`)
/** Not one of a plain file name's (PLAIN_NAME_RE): letters, digits, `.`, `_` and `-`. */
const NOT_NAME = noneOf(`${DIGITS}${UPPER}${LOWER}._-`)
/** Not one of a helper folder name's (HELPER_FOLDER_RE): letters, digits, `.` and `-`. */
const NOT_HELPER_FOLDER = noneOf(`${DIGITS}${UPPER}${LOWER}.-`)
/** Not one of a git revision range's: letters, digits and `._/~^@{}-`. */
const NOT_REVISION = noneOf(`${DIGITS}${UPPER}${LOWER}._/~^@{}-`)
/** Not one of a conversation id's (CONVERSATION_ID_RE): hex digits of either case and `-`. */
const NOT_CONVERSATION = noneOf(`${DIGITS}abcdefABCDEF-`)
/** Not one of a relative path's of plain names: letters, digits, `.`, `_`, `/` and `-`. */
const NOT_PLAIN_PATH = noneOf(`${DIGITS}${UPPER}${LOWER}._/-`)

// ── the parts ────────────────────────────────────────────────────────────────

/** The checks every script makes first (the module comment). `N`, `D` and `I`
 *  are set before it from the first three values. `pv`: a private folder of
 *  the user's. 2.1.3-beta.29 (plan decision D13): macOS writes `@` after the
 *  mode of a folder with extended attributes, and then no `+` for an access
 *  list, so `@` is taken only when `ls -lde` on the path (kept in `pq`, as
 *  `set --` replaces it) prints that one line, no access list; `+` is still
 *  refused. Neither GNU nor BusyBox `ls` prints `@`. */
const CHECKS = [
  'set -f',
  NEGATE,
  'u=$(id -u)',
  'r() { echo "AICC-RESULT $N $*"; }',
  'no() { r end refused "$1"; exit 0; }',
  'pv() { pq=$1; set -- $(ls -ldn "$1" 2>/dev/null); [ "$3" = "$u" ] || return 1; case "$1" in drwx------|drwx------.) return 0;; drwx------@) pn=$(ls -lde "$pq" 2>/dev/null | wc -l); pn=$((pn+0)); [ "$pn" -eq 1 ] && return 0;; esac; return 1; }',
  `case "$D" in *${NOT_HEX}*|"") no bad-device-id;; esac`,
  '[ ${#D} -eq 32 ] || no bad-device-id',
  'case "$HOME" in /*) ;; *) no home-not-absolute;; esac',
  '[ "$HOME" != / ] || no home-is-root',
  '[ -d "$HOME" ] && [ ! -L "$HOME" ] || no home-not-a-folder',
  'h=$(cd "$HOME" && pwd -P) || no home-not-a-folder',
  'set -- $(ls -ldn "$h"); [ "$3" = "$u" ] || no home-not-yours',
  'd=$h; while :; do set -- $(ls -ldn "$d"); case "$1" in ?????w*|????????w*) no home-open-to-others;; esac; [ "$3" = "$u" ] || [ "$3" = 0 ] || no home-folder-owner; [ "$d" = / ] && break; d=$(dirname "$d"); done',
  'A=$HOME/.aicc/$D',
  'mk() { [ -f "$A/owner" ] && [ ! -L "$A/owner" ] && [ "$(cat "$A/owner" 2>/dev/null)" = "aicc-owner 1 $D $I" ]; }',
]

/** The device folder is there, private, and this install's. */
const EXISTING = [
  'pv "$HOME/.aicc" || no aicc-folder-not-private',
  'pv "$A" || no device-folder-not-private',
  'mk || no not-this-install',
]

/** `x` = the SHA-256 of "$P" in 64 lower-case hex, or empty when no tool
 *  (sha256sum, shasum, openssl, in that order) gave one. */
const HASH_OF_P = [
  'x=',
  'if command -v sha256sum >/dev/null 2>&1; then set -- $(sha256sum "$P" 2>/dev/null); x=$1; elif command -v shasum >/dev/null 2>&1; then set -- $(shasum -a 256 "$P" 2>/dev/null); x=$1; elif command -v openssl >/dev/null 2>&1; then for w in $(openssl dgst -sha256 "$P" 2>/dev/null); do x=$w; done; fi',
  `case "$x" in *${NOT_HEX}*) x=;; esac`,
  '[ ${#x} -eq 64 ] || x=',
]

/** The launcher (section 13): the helper's file is hashed before every start,
 *  and run only when its hash is the one the app gave (`H`). `F` is its
 *  folder. Nothing it prints before the hash line is the helper's. */
const LAUNCH = [
  ...EXISTING,
  'case "$F" in */*|.*|"") no bad-helper-folder;; esac',
  'P=$A/helper/$F/aicc-helper',
  '[ -f "$P" ] && [ ! -L "$P" ] || { echo "AICC-HASH $N missing"; exit 97; }',
  ...HASH_OF_P,
  '[ -n "$x" ] || { echo "AICC-HASH $N no-tool"; exit 97; }',
  '[ "$x" = "$H" ] || { echo "AICC-HASH $N mismatch $x"; exit 97; }',
  'echo "AICC-HASH $N ok $x"',
]

/** Remove's one delete: the device folder, by the host's own home variable and
 *  the device id, each required to be set and not empty. A list of its own so
 *  the profile-home guard in tests/wp1/managed-launch.test.ts can name this one
 *  line: it reads the home of the host's account in a shell script and composes
 *  no environment. */
const DELETE_DEVICE_FOLDER = [
  'rm -rf -- "${HOME:?}/.aicc/${D:?}" || no cannot-remove',
]

/** The end's one delete (2.1.3-beta.18 section 3.2): one session's own folder,
 *  by the device folder and the session id, each required to be set and not
 *  empty, once it is found a real folder of the user's, mode 0700. */
const DELETE_SESSION_FOLDER = [
  'rm -rf -- "${A:?}/sessions/${X:?}" || no cannot-remove',
]

/** The most session folders one Check's sweep removes, and the most the app
 *  names from one answer (machines.ts readSwept): every tab a quit or a
 *  dropped connection left since the last Check, with room to spare
 *  (2.1.3-beta.25). */
export const SWEEP_SESSIONS_MAX = 1024

/** `z`: the bytes of the regular files in session folder "$S/$X", all the
 *  way down, from their metadata (2.1.3-beta.25).
 *  `find -type f`, which follows no link, gives each file to `ls -lnq`, which
 *  follows none either, and the fifth word of its line (after the mode, the
 *  link count, the owner and the group) is that file's size. No file's bytes
 *  are read, so this takes as long for a large file as for a small one. A
 *  block size the user's environment gives `ls` (`LS_BLOCK_SIZE`,
 *  `BLOCK_SIZE`) is set back to one byte. `-q` prints a character it
 *  cannot show, a line end among them, as `?`, so a file name always stays
 *  on its own line and the fifth word is always the size; a word that is
 *  not a plain number is not counted. The case inside this `$( )` writes its
 *  pattern with the leading `(` POSIX allows: bash 3.2, macOS's /bin/sh,
 *  ends a `$( )` at the `)` that balances its `(`, so a bare pattern's `)`
 *  ended it there and the whole sweep was a syntax error on a Mac
 *  (tests/unit/remote-helper/case-in-substitution.test.ts). */
const FOLDER_BYTES = 'z=$(LS_BLOCK_SIZE=1 BLOCK_SIZE=1 find "$S/$X" -type f -exec ls -lnq -- {} + 2>/dev/null | { t=0; while read -r m k o g s n; do case "$s" in (*' + NOT_DIGIT + '*|""|0?*) continue;; esac; t=$((t+s)); done; echo $t; }); z=$((z+0))'

/** At a Check only (`sweep`; 2.1.3-beta.18 section 3.2, per folder and named
 *  from 2.1.3-beta.25): every session folder whose holder
 *  has no record goes, and one whose holder has a record is kept. A folder is
 *  read only when `sessions/` itself is a real folder of the user's, mode 0700,
 *  and it is one of those itself (`pv`: a link is not), with a session id's
 *  name (the protocol's SID_RE: a letter or digit, then 7 to 31 letters,
 *  digits, `_` or `-`, each written out, so the check is the same in every
 *  locale); any other is left as it is and not named, so the app can name
 *  every folder that goes. Its files' size is read before it goes, from their
 *  metadata (FOLDER_BYTES); it is named only once it is gone. Each that went
 *  is printed with that size (`sessions-removed <sid>:<bytes> ...`), and each
 *  kept (`sessions-kept <sid> ...`), so the app names them. At most
 *  SWEEP_SESSIONS_MAX go at one Check, the most the app names from one
 *  answer (`c` counts them; the loop stops there): the rest stay, unread, for
 *  the next Check, so no folder goes that the app does not name. The sweep's
 *  time grows with how many folders and files it goes through, not with how
 *  many bytes they hold. */
const SWEEP_GONE_FOLDERS = [
  'S=$A/sessions; e=; w=; c=0',
  '[ -d "$S" ] && [ ! -L "$S" ] || { r sessions-removed; r sessions-kept; r end ok; exit 0; }',
  'pv "$S" || no sessions-folder-not-private',
  'for X in $(ls -A "$S"); do [ $c -lt ' + SWEEP_SESSIONS_MAX + ' ] || break; case "$X" in ' + NOT_ALNUM + '*|*' + NOT_SID + '*|"") continue;; esac; [ ${#X} -ge 8 ] && [ ${#X} -le 32 ] || continue; pv "$S/$X" || continue; if [ -e "$A/store/$X.json" ]; then w="$w $X"; continue; fi; ' + FOLDER_BYTES + '; rm -rf -- "${A:?}/sessions/${X:?}"; [ -e "$S/$X" ] && continue; e="$e $X:$z"; c=$((c+1)); done',
  'r sessions-removed $e',
  'r sessions-kept $w',
  'r end ok',
]

/** An earlier build's helper folder name as `grep -E -x` reads it: the
 *  protocol's HELPER_FOLDER_RE (`<version>-<hash12>`), written with no
 *  backslash so it can sit in a fixed script's text. */
export const HELPER_FOLDER_ERE = '[0-9]+[.][0-9]+[.][0-9]+(-[0-9A-Za-z.]+)?-[0-9a-f]{12}'

/** At a Check only (`sweep`; 2.1.3-beta.19, per folder and named from
 *  2.1.3-beta.24): the helper folders of earlier builds
 *  (`helper/<version>-<hash12>/`, which the commit that installed this build's
 *  left in place) that no kept session uses go. A kept session's CLI runs the
 *  helper by the path its launch wrote into the session's own folder
 *  (`sessions/<sid>/`: settings.json with the status line and the hooks,
 *  mcp.json, and the clipboard stand-in's scripts, which the holder writes), so an earlier folder stays
 *  while the folder of any session whose holder has a record in the store
 *  names it: `grep -F` for `/helper/<folder>/`, and any answer but "not
 *  there" (a session folder that is missing or does not read included) keeps
 *  it. List mode has just removed the records of holders that are gone. A
 *  store that is not a real folder or does not read, a record being written
 *  (`<sid>.json.<...>`), or a record of another name keeps every earlier
 *  folder. Never this build's folder (`F`), a name that is not
 *  HELPER_FOLDER_ERE's, a link, or a folder that holds anything but its one
 *  helper file; nothing outside `helper/`, and nothing at all unless
 *  `helper/` itself is a private real folder of the user's (`pv`, as the
 *  install requires): under a link, no folder is read, removed or kept, and
 *  both lines below are empty. Each folder that went is printed
 *  with its helper file's size (`helpers-removed <folder>:<bytes> ...`), and
 *  each one kept (`helpers-kept <folder> ...`), so the app names them. The
 *  scripts run with globbing off (`set -f`), so folders are read by `ls`. */
const SWEEP_EARLIER_HELPERS = [
  'k=0; l=; q=; g=; j=',
  'if [ -e "$A/store" ] || [ -L "$A/store" ]; then { [ -d "$A/store" ] && [ ! -L "$A/store" ] && l=$(ls -A "$A/store"); } || k=1; fi',
  'for R in $l; do case "$R" in *.json.*) k=1;; *.json) s=${R%.json}; case "$s" in *' + NOT_SID + '*|"") k=1;; *) q="$q $s";; esac;; esac; done',
  `if pv "$A/helper"; then for V in $(ls -A "$A/helper" 2>/dev/null); do [ "$V" = "$F" ] && continue; case "$V" in ${DIGIT}*) ;; *) continue;; esac; case "$V" in *${NOT_HELPER_FOLDER}*) continue;; esac; echo "$V" | LC_ALL=C grep -q -x -E "${HELPER_FOLDER_ERE}" || continue; [ -d "$A/helper/$V" ] && [ ! -L "$A/helper/$V" ] || continue; [ "$(ls -A "$A/helper/$V")" = aicc-helper ] && [ -f "$A/helper/$V/aicc-helper" ] && [ ! -L "$A/helper/$V/aicc-helper" ] || continue; y=$k; for s in $q; do [ "$y" = 1 ] && break; grep -r -q -F -e "/helper/$V/" -- "$A/sessions/$s" </dev/null >/dev/null 2>&1; [ $? = 1 ] || y=1; done; if [ "$y" = 1 ]; then j="$j $V"; continue; fi; z=$(wc -c < "$A/helper/$V/aicc-helper"); z=$((z+0)); rm -f -- "\${A:?}/helper/\${V:?}/aicc-helper"; [ -e "$A/helper/$V/aicc-helper" ] && continue; rmdir -- "\${A:?}/helper/\${V:?}" 2>/dev/null; g="$g $V:$z"; done; fi`,
  'r helpers-removed $g',
  'r helpers-kept $j',
]

/** A file a launch reads on the host, at most (2.1.3-beta.18 section 3.2). */
export const HOST_READ_MAX = 256 * 1024

/**
 * The host reads' checks (2.1.3-beta.18 section 3.2). `ow` answers 0 for a
 * path that is the user's own and not writable by others, and writable by
 * its group only when that group is the user's own per-user group (the
 * primary group, numbered as the user id), the rule
 * hooks/session-hooks-writer.ts notPrivateWhy applies to a project file on
 * this computer; 1 for another user's; 2 for one others may write. `ab`: the
 * first folder is the second or a folder above it.
 */
const OWN = [
  'g=$(id -g)',
  'ow() { set -- $(ls -ldn "$1" 2>/dev/null); [ "$3" = "$u" ] || return 1; case "$1" in ????????w*) return 2;; ?????w*) [ "$4" = "$g" ] && [ "$g" = "$u" ] || return 2;; esac; return 0; }',
  'ab() { [ "$1" = / ] && return 0; case "$2/" in "$1"/*) return 0;; esac; return 1; }',
]

/**
 * `cr` sets `K` to the root of the git checkout the session folder (`w`) is
 * in, whose local settings Claude Code also reads, or leaves it empty: the
 * rule ../git-local-settings-root.ts applies on this computer (the usual SSH
 * setup, deleted in 2.1.3-beta.40, applied it on the host the same way). git is asked in the
 * session folder with every GIT_ variable removed and discovery across
 * filesystems allowed. A `.git` folder or file strictly below git's top
 * level, nearest the session folder, is the root instead; a linked worktree
 * is followed to its main checkout only when its git folder sits in the
 * common folder's `worktrees` and its `gitdir` file points back at the
 * worktree's `.git`. No root when it is the session folder, the home folder
 * or a folder above it, or when it, its `.git` or its `.claude` is another
 * user's (`J` is then set, for a read that says so).
 */
const CHECKOUT_ROOT = [
  'gw() { (cd "$w" && git rev-parse "$1" </dev/null 2>/dev/null); }',
  'cr() { command -v git >/dev/null 2>&1 || return 0',
  'for v in $(env | cut -d= -f1 | LC_ALL=C grep -E "^GIT_[A-Za-z0-9_]+$"); do unset "$v"; done',
  'GIT_DISCOVERY_ACROSS_FILESYSTEM=1; export GIT_DISCOVERY_ACROSS_FILESYSTEM',
  't=$(gw --show-toplevel) || return 0',
  't=$(cd "$t" 2>/dev/null && pwd -P) || return 0',
  '[ -n "$t" ] && ab "$t" "$w" || return 0',
  'gd=$(gw --git-dir); gc=$(gw --git-common-dir)',
  'case "$gd" in /*) ;; ?*) gd=$w/$gd;; esac; case "$gc" in /*) ;; ?*) gc=$w/$gc;; esac',
  '[ -n "$gd" ] && gd=$(cd "$gd" 2>/dev/null && pwd -P)',
  '[ -n "$gc" ] && gc=$(cd "$gc" 2>/dev/null && pwd -P)',
  'R=$t; d=$w',
  'while [ "$d" != "$t" ]; do if [ ! -L "$d/.git" ] && { [ -d "$d/.git" ] || [ -f "$d/.git" ]; }; then R=$d; break; fi; [ "$d" = / ] && break; d=$(dirname "$d"); done',
  'z=0',
  'if [ "$R" = "$t" ] && [ -n "$gd" ] && [ -n "$gc" ] && [ "$gd" != "$gc" ] && [ "$(dirname "$gd")" = "$gc/worktrees" ] && [ -f "$gd/gitdir" ] && [ ! -L "$gd/gitdir" ]; then q=$(wc -c < "$gd/gitdir"); q=$((q+0)); if [ $q -le 4096 ]; then q=$(cat "$gd/gitdir"); case "$q" in /*) ;; *) q=$gd/$q;; esac; qd=$(cd "$(dirname "$q")" 2>/dev/null && pwd -P); [ "$qd/$(basename "$q")" = "$t/.git" ] && z=1; fi; fi',
  'if [ $z = 1 ]; then case "$gc" in */.git) R=$(dirname "$gc");; *) [ -e "$gc/.git" ] || [ -L "$gc/.git" ] || return 0;; esac; fi',
  '[ "$R" != "$w" ] || return 0',
  'ab "$R" "$h" && return 0',
  'set -- $(ls -ldn "$R" 2>/dev/null); [ "$3" = "$u" ] || { J=1; return 0; }',
  'set -- $(ls -ldn "$R/.git" 2>/dev/null); [ "$3" = "$u" ] || { J=1; return 0; }',
  'if [ -e "$R/.claude" ] || [ -L "$R/.claude" ]; then set -- $(ls -ldn "$R/.claude" 2>/dev/null); [ "$3" = "$u" ] || { J=1; return 0; }; fi',
  'K=$R; }',
]

/**
 * `one <i> <base> <path>`: the host read `i`, `path` under `base`. Prints
 * `f<i> ok <hex>` (its bytes as lower-case hex), or `f<i> skip <why>` for one
 * that is there and is not taken; nothing for one that is not there. Either
 * way the file must be a regular one of at most `mx` bytes (`type`, `size`):
 * HOST_READ_MAX, or MAX_PROJECT_SETTINGS_BYTES for a followed read.
 *
 * The user's own file (`hm` = 1, a `home` read) is read as Claude Code reads
 * it, and as hooks/session-hooks-writer.ts resolveInheritedHooks reads it
 * (the usual SSH setup, deleted in 2.1.3-beta.40, did too): links followed, so
 * a settings file or a `~/.claude` that is a dotfiles link (stow, chezmoi,
 * Home Manager) keeps its hooks in the session's settings. A followed read
 * (`cwd-followed`, `checkout-followed`) is read the same way. A project file
 * (`cwd`, `checkout`: a repository controls it) is taken only when every
 * folder on the way and the file are no link (`link`) and pass `ow` (`owner`,
 * `mode`).
 */
const ONE_READ = [
  'sk() { r "f$1" skip "$2"; }',
  'one() { j=$1; x=$2; if [ $hm = 1 ]; then x=$x/$3; [ -e "$x" ] || return 0; [ -f "$x" ] || { sk $j type; return 0; }; else IFS=/; set -- $3; IFS=$o',
  'while [ $# -gt 0 ]; do x=$x/$1; shift; if [ -L "$x" ]; then sk $j link; return 0; fi; [ -e "$x" ] || return 0; if [ $# -gt 0 ]; then [ -d "$x" ] || { sk $j type; return 0; }; else [ -f "$x" ] || { sk $j type; return 0; }; fi; ow "$x"; e=$?; if [ $e = 1 ]; then sk $j owner; return 0; fi; if [ $e != 0 ]; then sk $j mode; return 0; fi; done; fi',
  // A file there that cannot be read is said to be there, never read as an empty one: nor is one whose size cannot be
  // told (a wc that fails told none: GNU wc prints 0 for a read that failed), or one whose read gave other than that
  // many bytes (two hex digits each; at most one byte past that size is read).
  `[ -r "$x" ] || { sk $j mode; return 0; }; n=$(wc -c < "$x") || n=; [ -n "$n" ] || { sk $j mode; return 0; }; n=$((n+0)); [ "$n" -le "$mx" ] || { sk $j size; return 0; }`,
  'set -- "$(od -A n -v -N $((n+1)) -t x1 "$x" | tr -d "[:space:]")"; [ ${#1} -eq $((n*2)) ] || { sk $j mode; return 0; }; r "f$j" ok "$1"; }',
]

/** 2.1.3-beta.19 section 3: a field read's file, a path
 *  relative to the host user's home folder: plain names joined by `/`, none
 *  of them `.` or `..`. */
export const FIELD_FILE_RE = /^(?!\.\.?(?:\/|$))[A-Za-z0-9._-]{1,128}(?:\/(?!\.\.?(?:\/|$))[A-Za-z0-9._-]{1,128}){0,15}$/
/** A field read's key: plain names joined by `.`. */
export const FIELD_KEY_RE = /^[A-Za-z0-9_-]{1,64}(?:\.[A-Za-z0-9_-]{1,64}){0,15}$/
/** The most a field read answers: the helper's field mode prints at most 1 KiB. */
export const FIELD_VALUE_MAX = 1024

/** A session's files as the `files` script takes them: `<name>:<size>` for
 *  each, joined by commas, in the order their bytes follow on standard input.
 *  A name never starts with a dot (the script's staging names do). At most
 *  eight files. */
export const FILES_LAYOUT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}:(0|[1-9][0-9]{0,8})(,[A-Za-z0-9][A-Za-z0-9._-]{0,63}:(0|[1-9][0-9]{0,8})){0,7}$/

/** 2.1.3-beta.42 (PARI42 PR 6, D45): the `plugin` script's value: the names of the plugin's files in the session folder, flat, as the
 *  `files` script wrote them: any of the closed four (canvas/canvas-plugin-text.ts PLUGIN_TREE), comma-joined, at most four. No other
 *  name is taken, here or in the script (its `case` has an arm for each of the four and refuses the rest). */
const PLUGIN_NAME_ALTERNATIVES = PLUGIN_TREE.map(([flat]) => flat.split('.').join('\\.')).join('|')
/** The `homeskills` script's two values: the CLI's folder name in the host user's home, and the skill files it places there
 *  (the closed three, comma-joined, or `-` for none). */
export const CLI_HOME_RE = /^\.[a-z][a-z0-9-]{0,31}$/
const SKILL_NAME_ALTERNATIVES = PLUGIN_SKILLS.map(([flat]) => flat.split('.').join('\\.')).join('|')
export const SKILL_FILES_RE = new RegExp(`^(?:-|(?:${SKILL_NAME_ALTERNATIVES})(?:,(?:${SKILL_NAME_ALTERNATIVES})){0,2})$`)
export const PLUGIN_NAMES_RE = new RegExp(`^(?:${PLUGIN_NAME_ALTERNATIVES})(?:,(?:${PLUGIN_NAME_ALTERNATIVES})){0,3}$`)

// ── 2.1.3-beta.20 section 3: accounts signed in on the machine ────────────

/** An account's folder name there: its profile id (Q4: never its email), the
 *  app's own shape (shared/profile-id.ts), at most 128 characters. */
export const ACCOUNT_PROFILE_RE = /^[a-z0-9][a-z0-9-]{0,127}$/
/** A sign-in the `carryservers` script reads or writes: an account's profile id, or `-`, the machine's own. */
export const ACCOUNT_SOURCE_RE = /^(-|[a-z0-9][a-z0-9-]{0,127})$/
/** The largest settings file `carryservers` merges: a larger one is left as it is, so a start does not wait on it. */
export const CARRY_SERVERS_MAX_BYTES = 4 * 1048576
/** One plain name in a folder: no `/`, not `.` or `..`, not starting with a
 *  dot unless the provider's own file is (`.claude.json`). */
export const PLAIN_NAME_RE = /^(?!\.\.?$)[A-Za-z0-9._-]{1,128}$/
/** Plain names joined by commas, at most 16 (the folder's links). */
export const PLAIN_NAMES_RE = /^(?!\.\.?(?:,|$))[A-Za-z0-9._-]{1,128}(?:,(?!\.\.?(?:,|$))[A-Za-z0-9._-]{1,128}){0,15}$/
/** Field keys joined by commas, at most 8 (the helper's `--keys`). */
export const FIELD_KEYS_RE = /^[A-Za-z0-9_-]{1,64}(?:\.[A-Za-z0-9_-]{1,64}){0,15}(?:,[A-Za-z0-9_-]{1,64}(?:\.[A-Za-z0-9_-]{1,64}){0,15}){0,7}$/
/** The variable that names the CLI's config folder. */
export const CONFIG_VAR_RE = /^[A-Z][A-Z0-9_]{0,63}$/
/** The CLI's program name, and its words joined by commas (at most 8). */
export const CLI_WORD_RE = /^[a-z][a-z0-9-]{0,63}$/
export const CLI_WORDS_RE = /^[a-z][a-z0-9-]{0,63}(?:,[a-z][a-z0-9-]{0,63}){0,7}$/
/** `signout`'s profile ids: `-` (none), or 1 to 64 account folder names
 *  joined by commas (Remove names each it signs out). */
export const ACCOUNT_IDS_RE = /^(-|[a-z0-9][a-z0-9-]{0,127}(?:,[a-z0-9][a-z0-9-]{0,127}){0,63})$/
/** `account`'s settings copy: `keep` (left as it is: a sign-in), `0` (none:
 *  removed) or its size in bytes (at most 7 digits; the copy comes from a
 *  host read of at most HOST_READ_MAX bytes). */
export const ACCOUNT_SETTINGS_RE = /^(keep|0|[1-9][0-9]{0,6})$/
/** `account`'s word for the settings file the new text goes over, or that is
 *  removed (ADR-068): the SHA-256 of the bytes the app read before it made
 *  the new one, `-` for no file, `any` for a file that is the app's own
 *  copy. A file that is not that one is left, and the script says so. */
export const ACCOUNT_SETTINGS_HELD_RE = /^(any|-|[0-9a-f]{64})$/
/** #862: `account`'s name for the link an account's folder holds to itself
 *  (RemoteAccounts.configLink), a plain name that starts with a dot, or `-`
 *  for none. */
export const ACCOUNT_CONFIG_LINK_RE = /^(-|\.[a-z][a-z0-9-]{0,31})$/
/** 2.1.3-beta.44: the `account` script's first run value, `<file>:<key>` (a plain file name and a word), or `-`. */
export const ACCOUNT_FIRST_RUN_RE = /^(-|\.?[a-z][a-z0-9.-]{0,31}:[A-Za-z]{1,64})$/
/** The marker line an account folder holds: the profile id and the install
 *  that made it (2.1.3-beta.20 fix round, MAJOR-1: two computers of one user
 *  may sign in on the same host login; each touches only its own folders). */
export const accountMarker = (profileId: string, installId: string): string => `aicc-account 1 ${profileId} ${installId}`

/** `am <folder> <profile id>`: the folder is a real folder of the user's,
 *  mode 0700, holding this install's marker for that profile id (a regular
 *  file, not a link; `I` is this install's id). `ao <folder> <profile id>`:
 *  it holds the app's marker for that profile id, by any install: with `am`
 *  false, the folder is another computer's (or this computer's from an
 *  earlier install whose id was lost), left as it is unless the user adopts
 *  it (`account adopt`). `aw <folder> <profile id>`: it holds the marker of
 *  the 2.1.3-beta.20 builds before the install id was in it (`aicc-account 1
 *  <profile id>`); a folder so marked whose profile id the app names (one of
 *  this computer's accounts) is taken as this computer's, and `account`
 *  rewrites its marker (round 2, R1). */
const ACCOUNT_MARK = [
  'am() { pv "$1" && [ -f "$1/.aicc-account" ] && [ ! -L "$1/.aicc-account" ] && [ "$(head -c 200 "$1/.aicc-account" 2>/dev/null)" = "aicc-account 1 $2 $I" ]; }',
  'ao() { pv "$1" && [ -f "$1/.aicc-account" ] && [ ! -L "$1/.aicc-account" ] && case "$(head -c 200 "$1/.aicc-account" 2>/dev/null)" in "aicc-account 1 $2 "*) return 0;; esac; return 1; }',
  'aw() { pv "$1" && [ -f "$1/.aicc-account" ] && [ ! -L "$1/.aicc-account" ] && [ "$(head -c 200 "$1/.aicc-account" 2>/dev/null)" = "aicc-account 1 $2" ]; }',
]

/** `mw <profile id> <folder>`: writes this install's marker, by a staging file
 *  moved over it; `account` only, so the read and the sign-out write no marker. */
const MARK_WRITE = [
  'mw() { echo "aicc-account 1 $1 $I" > "$2/.aicc-account.$N" && mv -f -- "$2/.aicc-account.$N" "$2/.aicc-account"; }',
]

/** Sign out's one delete (section 3.1.8): one account's folder, by the
 *  accounts folder (`B`, set from the host's own home variable as
 *  `$HOME/.aicc/accounts`) and the profile id, each required to be set and
 *  not empty, once the id has its shape and the folder holds the app's
 *  marker for it. A list of its own, as DELETE_DEVICE_FOLDER is. */
const DELETE_ACCOUNT_FOLDER = [
  'rm -rf -- "${B:?}/${P:?}" || no cannot-remove',
]

const join = (parts: readonly string[]): string => parts.join('; ')

/** 2.1.3-beta.19 section 1.2: the probe's three reads of whether logind ends
 *  the user's processes at logout, as helper/probes/p3-p6-linux.cjs reads it
 *  (the manager's KillUserProcesses and KillExcludeUsers, the user's Linger);
 *  each prints '' when it does not read (no loginctl, or no logind). They
 *  only ask (show-session, show-user): no script sets a linger or ends a
 *  session, and no other script names loginctl. */
export const LOGIND_READS: readonly string[] = [
  'r logind-kill "$(loginctl show-session -p KillUserProcesses --value </dev/null 2>/dev/null)"',
  'r logind-exclude "$(loginctl show-session -p KillExcludeUsers --value </dev/null 2>/dev/null)"',
  'r linger "$(loginctl show-user "$(id -un)" -p Linger --value </dev/null 2>/dev/null)"',
]

/**
 * 2.1.3-beta.42 (lane MACP41, stage 7): the setup script's reads, each only
 * an ask (`launchctl print`, `pmset -g custom`, `loginctl show-session`): nothing is
 * set, started, stopped or written. Each runs under `timeout 3` where there is
 * a `timeout` (a Mac has none; the exec's own limit, REMOTE_SETUP_TIMEOUT_MS,
 * ends a read that hangs there). A read that exits non-zero gives no value, so
 * what it printed with that exit is not used. The host's words never reach the
 * output as text: the desktop is its exit status (digits), the others are hex
 * of one line, cut at 200, 128 and 64 bytes, or only the words `ok` and `Type=`
 * and a type kept to the session types. `u` is the user's id (CHECKS). A Linux
 * laptop's lid setting is not read. A Linux machine's reads (five, 15 seconds
 * at the most, inside the exec's 20) are logind's two idle properties, whether
 * both sleep targets are masked (`systemctl is-enabled`, which prints masked
 * with an exit of 1, so its exit says nothing of the words; it is printed as
 * digits only to tell a systemctl that is not there, 127, from one that gave no
 * answer), whether the machine is a container (`systemd-detect-virt --container
 * --quiet`: only its exit status, as digits; a container's logind says nothing
 * of the machine it runs on) and the types of the sessions. A list the script
 * cannot ask about whole gives no `ok` (the sessions are then not known, not
 * none): more than sixteen ids, or one that is not letters and digits (such an
 * id is never handed to a command; the list is read as far as a seventeenth
 * line). What a host printed is passed on by `pt` (printf "%s" and a bare echo for the
 * line end), never by echo of the text itself: an echo that reads backslash
 * escapes would cut or split a user name such as `CORP\carol`, and this text
 * holds no backslash for a printf format to carry the line end.
 */
export const SETUP_READS: readonly string[] = [
  'W=command; command -v timeout >/dev/null 2>&1 && W="timeout 3"',
  'pt() { printf "%s" "$1"; echo; }',
  'os=$(uname -s)',
  '[ "$os" = Darwin ] && { $W launchctl print "gui/$u" >/dev/null 2>&1 </dev/null; r setup-desktop $?; }',
  '[ "$os" = Darwin ] && { p=$($W pmset -g custom 2>/dev/null </dev/null) || p=; r setup-pmset "$(pt "$p" | sed -n "/^AC Power:/,/^[^ ]/p" | grep "^ *sleep " | head -n 1 | head -c 200 | hx)"; }',
  '[ "$os" = Linux ] && { i=$($W loginctl show-session -p IdleAction -p IdleActionUSec 2>/dev/null </dev/null) || i=; r setup-idle "$(printf "%s" "$i" | head -n 2 | head -c 128 | hx)"; }',
  '[ "$os" = Linux ] && { m=$($W systemctl is-enabled sleep.target suspend.target 2>/dev/null </dev/null); e=$?; r setup-masked "$(printf "%s" "$m" | head -n 2 | head -c 64 | hx)"; r setup-maskexit $e; }',
  '[ "$os" = Linux ] && { $W systemd-detect-virt --container --quiet >/dev/null 2>&1 </dev/null; r setup-container $?; }',
  'gs() { l=$($W loginctl list-sessions --no-legend 2>/dev/null </dev/null) || return 1; ids=$(pt "$l" | head -n 17 | while read -r a b; do case "$a" in ("") ;; (*[${nt}abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789]*) printf "! ";; (*) printf "%s " "$a";; esac; done); case "$ids" in (*"$nt"*) return 1;; esac; set -- $ids; [ $# -le 16 ] || return 1; if [ $# -gt 0 ]; then t=$($W loginctl show-session $ids -p Type 2>/dev/null </dev/null) || return 1; fi; echo ok; pt "$t" | grep "^Type="; return 0; }',
  '[ "$os" = Linux ] && r setup-sessions "$(gs | head -n 17 | head -c 300 | hx)"',
]

/** `hx`: standard input as one run of lower-case hex (the probe's system
 *  reads below, and the review's git, REVIEW_GIT). */
const HEX = 'hx() { od -A n -v -t x1 | tr -d "[:space:]"; }'

/** 2.1.3-beta.23: the probe's reads of what the machine
 *  is, for its card's mark and name: the first 4 KiB of os-release (where
 *  os-release(5) puts it: /etc, else /usr/lib), the first 128 bytes of the
 *  device tree's model (an Arm board's, a Raspberry Pi's included), each
 *  printed as hex (`hx`, HEX, defined with them), so nothing in either file can
 *  end its line or reach `echo` as an escape; and whether Raspberry Pi OS's
 *  own file is there (a word, nothing read from it). They only read, as the
 *  user, and nothing read is used again on the machine. A file that is not
 *  there reads as an empty line. 2.1.3-beta.29 (plan section 5.4): a Mac has
 *  no os-release, so on a Mac (`uname -s` says Darwin) the first 64 bytes of
 *  `sw_vers -productVersion`'s answer are read too, as hex, and the app keeps
 *  them only when they are a version (os-release.ts macosVersion). Like the
 *  other reads, it sends nothing anywhere but its errors to /dev/null. */
export const SYSTEM_READS: readonly string[] = [
  HEX,
  'f=/etc/os-release; [ -f "$f" ] || f=/usr/lib/os-release',
  'r os-release "$(head -c 4096 "$f" 2>/dev/null | hx)"',
  'r board "$(head -c 128 /proc/device-tree/model 2>/dev/null | hx)"',
  '[ -f /etc/rpi-issue ] && r rpi-os yes',
  '[ "$(uname -s)" = Darwin ] && r macos-version "$(sw_vers -productVersion 2>/dev/null | head -c 64 | hx)"',
]

/** 2.1.3-beta.32 (plan D39, D43): the probe's read of the
 *  machine's own name. A Mac's LocalHostName (`scutil`), else `hostname`,
 *  else `uname -n` where there is no `hostname`: the first line of the first
 *  that answers, its first 256 bytes, printed as hex (`hx`, SYSTEM_READS),
 *  so nothing in it can end its line or reach `echo` as an escape. It only
 *  reads. The app keeps it as text from another machine
 *  (machines.ts readHostName): one line, no control character, at most
 *  REMOTE_MACHINE_NAME_MAX characters. */
export const HOST_NAME_READS: readonly string[] = [
  'hn=; [ "$(uname -s)" = Darwin ] && hn=$(scutil --get LocalHostName </dev/null 2>/dev/null | head -n 1)',
  '[ -n "$hn" ] || hn=$(hostname </dev/null 2>/dev/null | head -n 1)',
  '[ -n "$hn" ] || hn=$(uname -n 2>/dev/null | head -n 1)',
  'r host-name "$(printf "%s" "$hn" | head -c 256 | hx)"',
]

/** 2.1.3-beta.32 (plan D40): the machine's own ssh host public
 *  keys, so Connect can tell a machine added already at another address
 *  (machines.ts readHostKeys keeps each as its SHA-256 fingerprint). The
 *  first line of each file, its first 4096 bytes, printed as hex (`hx`,
 *  SYSTEM_READS); '' where there is none. They only read. They are the
 *  machine's own claim, not the key ssh checked. */
export const HOST_KEY_TYPES = ['ed25519', 'ecdsa', 'rsa'] as const
export const HOST_KEY_READS: readonly string[] = HOST_KEY_TYPES.map((t) => `r host-key-${t} "$(head -c 4096 /etc/ssh/ssh_host_${t}_key.pub 2>/dev/null | head -n 1 | hx)"`)

/** 2.1.3-beta.30 (plan section 4.3 C4, step L5.2): the probe's two reads that
 *  tell WSL behind a Windows ssh server from a distribution's own ssh server
 *  (windows-probe.ts readPosixProbe): the kernel release, the first 256 bytes
 *  of `uname -r`'s answer as hex (`hx`, SYSTEM_READS), and whether the exec
 *  has ssh's own connection variable (`yes`, else empty). They only read. */
export const WSL_READS: readonly string[] = [
  'r kernel "$(uname -r 2>/dev/null | head -c 256 | hx)"',
  'r ssh-connection "${SSH_CONNECTION:+yes}"',
]

/** A CLI name the probe looks up: a fixed word of this file, never a value. */
const CLI_NAME_RE = /^[a-z][a-z0-9-]{0,31}$/

/**
 * Where a CLI is on a shell's PATH, past a shell function or an alias of the
 * same name (2.1.3-beta.30, plan step L5.8): an rc file's
 * `claude() { ... }` or `alias claude=...` made `command -v claude` answer
 * the name, not a path, so a Check found no Claude Code on a machine that
 * has it. In a subshell, so nothing of the user's shell changes; `unalias`
 * and `unset -f` are POSIX, and bash, zsh, dash and the rest of the sh
 * family take both (each says nothing and goes on when there is none). Its
 * answer is still read as a path only when it is one (machines.ts hostPath).
 */
export function cliLookup(cli: string): string {
  if (!CLI_NAME_RE.test(cli)) throw new Error('remote-helper: a CLI lookup takes a fixed name')
  return `(unalias ${cli}; unset -f ${cli}; command -v ${cli}) 2>/dev/null`
}

/** The probe's read of where `cli` is on the exec's PATH. */
export const cliPathRead = (cli: string): string => `r ${cli} "$( ${cliLookup(cli)})"`
/** The probe's read of the version of the `cli` that lookup found, when it
 *  found one. `$W` runs the program, never a function or an alias of the same
 *  name: `timeout 10`, or `command` where the machine has no timeout. */
export const cliVersionRead = (cli: string): string => `${cliLookup(cli)} >/dev/null && r ${cli}-version "$($W ${cli} --version </dev/null 2>/dev/null | head -n 1)"`
/** The same two reads in the login shell's `-il` run, inside its double
 *  quotes: `${v}` is a `$` the login shell expands, and `$W` is this exec's
 *  (in an interactive shell an alias is in force too, and the
 *  name after `command` or `timeout 10` is never read as one). */
export const ilCliReads = (cli: string): string =>
  'echo AICC-RESULT $N il-' + cli + ' ${v}( ' + cliLookup(cli) + '); ' +
  'echo AICC-RESULT $N il-' + cli + '-version ${v}( ' + cliLookup(cli) + ' >/dev/null && $W ' + cli + ' --version </dev/null 2>/dev/null | head -n 1)'

// ── 2.1.3-beta.21: a review on the machine a remote session runs on ──────────

/** The probe's reads for a review on the machine: where
 *  `codex` is on the exec's PATH and its version, for every login shell (a
 *  Codex only the exec finds is the record's, with this version: the path
 *  and the version come from the same lookup, machines.ts), and the exec's
 *  git version. `W` is `timeout 10` where the machine has it, so a
 *  `codex --version` that does not answer cannot hold the probe, else
 *  `command` (2.1.3-beta.30: the program, not a function of
 *  its name). Whether reviews run on a machine is not read there: it is this
 *  build's record of the probes PV1 and PV2 by row (codex-review-remote.ts
 *  REMOTE_REVIEW_PROVEN). */
const REVIEW_PROBE_READS = [
  'W=command; command -v timeout >/dev/null 2>&1 && W="timeout 10"',
  cliPathRead('codex'),
  cliVersionRead('codex'),
  'r git "$(git --version </dev/null 2>/dev/null | head -n 1)"',
]

/** The run mode's timeout, in whole seconds: 30 to 900, a review's own
 *  (docs/remote/helper-protocol.md section 4; helper/src/run.rs parse_timeout). */
export const RUN_TIMEOUT_RE = /^([3-9][0-9]|[1-8][0-9]{2}|900)$/

/** The most of a review's material a host read prints (the change, or the
 *  named files with their names): REVIEW_DIFF_MAX_BYTES, as on this computer. */
export const REVIEW_READ_MAX = REVIEW_DIFF_MAX_BYTES

/** The most a CLI read (`cliread`) keeps, its marker line and anything a
 *  login shell's rc files print before it included: a model list of at most
 *  4 MiB (model-catalogue.ts CODEX_CATALOGUE_MAX_CHARS) and 64 KiB more. */
export const CLI_READ_MAX = 4 * 1024 * 1024 + 64 * 1024

/** A CLI read's words: plain words, each a letter or one or two dashes then
 *  letters, digits and dashes, joined by commas (at most 8). */
export const CLI_ARGS_RE = /^-{0,2}[a-z][a-z0-9-]{0,63}(?:,-{0,2}[a-z][a-z0-9-]{0,63}){0,7}$/

/**
 * The hardened git of review-diff.ts, as a fixed script:
 * `dg` runs a diff with its output bounded and refused past the bound, never
 * cut (`M`); `gr` runs one small read. Both in the project folder `w`, with
 * every GIT_ variable removed, no optional index lock, no prompt and no lazy
 * fetch, git by the absolute path the exec's PATH finds, and every run's
 * switches (`X`, GIT_HARDENING) before the subcommand. `gf` refuses with git's
 * first line of standard error (hex, at most 200 bytes).
 */
const REVIEW_GIT = [
  'G=$(command -v git 2>/dev/null); case "$G" in /*) ;; *) no no-git;; esac',
  'for v in $(env | cut -d= -f1 | LC_ALL=C grep -E "^GIT_[A-Za-z0-9_]+$"); do unset "$v"; done',
  'GIT_OPTIONAL_LOCKS=0; GIT_TERMINAL_PROMPT=0; GIT_NO_LAZY_FETCH=1; export GIT_OPTIONAL_LOCKS GIT_TERMINAL_PROMPT GIT_NO_LAZY_FETCH',
  'X="--no-pager -c core.fsmonitor=false -c core.pager=cat -c diff.external= -c protocol.allow=never"',
  'Y="--no-ext-diff --no-textconv --no-color --ignore-submodules=all"',
  'gf() { r why "$(head -n 1 "$T/err" 2>/dev/null | head -c 200 | hx)"; no "$1"; }',
  'gr() { ( cd "$w" && "$G" $X --work-tree="$w" "$@" ) </dev/null > "$T/out" 2> "$T/err"; }',
  'dg() { { ( cd "$w" && "$@" ) </dev/null 2> "$T/err"; echo $? > "$T/code"; } | head -c $((M+1)) > "$T/out"; n=$(wc -c < "$T/out"); n=$((n+0)); [ "$n" -le "$M" ] || no too-large; [ "$(cat "$T/code" 2>/dev/null)" = 0 ] || gf git-failed; r diff "$(hx < "$T/out")"; }',
]

/**
 * Mode `working` on the host, as review-diff.ts produceReviewDiff makes it:
 * where the repository keeps its index and objects, what HEAD is (a commit,
 * or none yet; anything else is refused), the work tree's value-only
 * settings carried over (each checked against its own tokens), then the diff
 * through a PRIVATE git dir in the run's own folder (`T`): its own minimal
 * config, HEAD as a commit id, the repository's objects by an alternates
 * entry, its index by GIT_INDEX_FILE, a split index's shared part copied in,
 * and every filter driver the user's configuration names emptied. The
 * diffing git reads no repository configuration.
 */
const REVIEW_WORKING = [
  'gr rev-parse --absolute-git-dir --git-common-dir --show-object-format || gf git-failed',
  'gd=; gc=; fm=; { IFS= read -r gd; IFS= read -r gc; IFS= read -r fm; } < "$T/out"',
  '[ -n "$gd" ] && [ -n "$gc" ] && [ -n "$fm" ] || gf git-failed',
  'case "$gc" in /*) ;; *) gc=$w/$gc;; esac',
  'case "$fm" in sha1) E=4b825dc642cb6eb9a060e54bf8d69288fbee4904;; sha256) E=6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321;; *) no bad-object-format;; esac',
  'hd=; if gr rev-parse --verify --quiet --end-of-options "HEAD^{commit}"; then IFS= read -r hd < "$T/out"; case "$hd" in *' + NOT_HEX + '*|"") no bad-head;; esac; [ ${#hd} -eq 40 ] || [ ${#hd} -eq 64 ] || no bad-head; elif gr rev-parse --verify --quiet --end-of-options HEAD; then no head-not-a-commit; fi',
  'gr config --get-regexp "^core[.](filemode|symlinks|ignorecase|precomposeunicode|trustctime|autocrlf|safecrlf|eol|checkstat)$"; e=$?; [ $e = 0 ] || [ $e = 1 ] || gf git-failed',
  'c1=; c2=; c3=; c4=; c5=; c6=; c7=; c8=; c9=',
  'while read -r ky vl xs; do [ -z "$xs" ] || continue; l=$(echo "$vl" | tr ' + UPPER + ' ' + LOWER + '); case "$ky" in core.filemode) case "$l" in true|false|yes|no|on|off|1|0) c1=$l;; esac;; core.symlinks) case "$l" in true|false|yes|no|on|off|1|0) c2=$l;; esac;; core.ignorecase) case "$l" in true|false|yes|no|on|off|1|0) c3=$l;; esac;; core.precomposeunicode) case "$l" in true|false|yes|no|on|off|1|0) c4=$l;; esac;; core.trustctime) case "$l" in true|false|yes|no|on|off|1|0) c5=$l;; esac;; core.autocrlf) case "$l" in true|false|input|yes|no|on|off|1|0) c6=$l;; esac;; core.safecrlf) case "$l" in true|false|warn|yes|no|on|off|1|0) c7=$l;; esac;; core.eol) case "$l" in lf|crlf|native) c8=$l;; esac;; core.checkstat) case "$l" in default|minimal) c9=$l;; esac;; esac; done < "$T/out"',
  'O=$T/git; mkdir "$O" "$O/refs" "$O/objects" "$O/objects/info" || no cannot-prepare',
  'if [ -n "$hd" ]; then echo "$hd" > "$O/HEAD"; else echo "ref: refs/heads/unborn" > "$O/HEAD"; fi',
  '{ echo "[core]"; if [ "$fm" = sha1 ]; then echo "repositoryformatversion = 0"; else echo "repositoryformatversion = 1"; fi; echo "bare = false"; [ -n "$c1" ] && echo "filemode = $c1"; [ -n "$c2" ] && echo "symlinks = $c2"; [ -n "$c3" ] && echo "ignorecase = $c3"; [ -n "$c4" ] && echo "precomposeunicode = $c4"; [ -n "$c5" ] && echo "trustctime = $c5"; [ -n "$c6" ] && echo "autocrlf = $c6"; [ -n "$c7" ] && echo "safecrlf = $c7"; [ -n "$c8" ] && echo "eol = $c8"; [ -n "$c9" ] && echo "checkstat = $c9"; if [ "$fm" != sha1 ]; then echo "[extensions]"; echo "objectformat = $fm"; fi; } > "$O/config" || no cannot-prepare',
  'echo "$gc/objects" > "$O/objects/info/alternates" || no cannot-prepare',
  'for n in $(ls -A "$gd" 2>/dev/null); do case "$n" in sharedindex.*) s=${n#sharedindex.}; case "$s" in *' + NOT_HEX + '*) continue;; esac; [ ${#s} -ge 40 ] && [ ${#s} -le 64 ] && cp -- "$gd/$n" "$O/$n";; esac; done',
  'GIT_INDEX_FILE=$gd/index; export GIT_INDEX_FILE',
  '( cd "$T" && "$G" $X --git-dir="$O" config --get-regexp "^filter[.]" ) </dev/null > "$T/out" 2> "$T/err"; e=$?; [ $e = 0 ] || [ $e = 1 ] || gf git-failed',
  'Z=; while read -r ky xs; do case "$ky" in [Ff][Ii][Ll][Tt][Ee][Rr].*) ;; *) continue;; esac; x=${ky#*.}; nm=${x%.*}; [ "$nm" != "$x" ] && [ -n "$nm" ] || no bad-filter; case "$nm" in *' + NOT_NAME + '*) no bad-filter;; esac; [ ${#nm} -le 100 ] || no bad-filter; case " $Z " in *" $nm "*) ;; *) Z="$Z $nm";; esac; done < "$T/out"',
  'K=; for nm in $Z; do K="$K -c filter.$nm.clean= -c filter.$nm.smudge= -c filter.$nm.process= -c filter.$nm.required=false"; done',
  'dg "$G" $X $K --git-dir="$O" --work-tree="$w" diff $Y --end-of-options "${hd:-$E}" --',
]

/** Mode `range` on the host: tree against tree (no work-tree file is read),
 *  the range on the next line of standard input, of the range's own
 *  characters, after --end-of-options. */
const REVIEW_RANGE = [
  'IFS= read -r q || q=',
  `case "$q" in -*|*${NOT_REVISION}*|"") no bad-range;; esac`,
  'case "$q" in *..*) ;; *) no bad-range;; esac',
  'dg "$G" $X --work-tree="$w" diff $Y --end-of-options "$q" --',
]

/**
 * Mode `paths` on the host, as review-diff.ts produceReviewFiles reads them:
 * each named file (one relative path a line on standard input, as the app
 * made it: plain names joined by `/`, never `.` or `..`) only inside the
 * project folder, every folder on the way and the name itself not a link, a
 * plain file with one name; a NUL in its first 8000 bytes says it is binary
 * (its content not sent); its content read once with one byte more than its
 * size, so one that grew is refused, never cut. The bound counts each name,
 * each file's line and each file's text together (`t`), and past it the read
 * is refused. Each file is printed as `file <hex name> <hex text>` or
 * `binary <hex name>`; a refusal names the file first (`path <hex name>`).
 */
const REVIEW_PATHS = [
  'fl() { r path "$(printf "%s" "$2" | hx)"; no "$1"; }',
  't=0; U=',
  'while IFS= read -r p; do [ -n "$p" ] || continue; case "$p" in /*) fl file-outside "$p";; esac; hp=$(printf "%s" "$p" | hx); case " $U " in *" $hp "*) continue;; esac; U="$U $hp"; IFS=/; set -- $p; IFS=$o; x=$w; while [ $# -gt 0 ]; do e=$1; shift; case "$e" in ""|.|..) fl file-outside "$p";; esac; x=$x/$e; [ -L "$x" ] && { [ $# -gt 0 ] && fl file-through-link "$p"; fl file-link "$p"; }; [ -e "$x" ] || fl file-not-found "$p"; if [ $# -gt 0 ]; then [ -d "$x" ] || fl file-not-found "$p"; else [ -d "$x" ] && fl file-folder "$p"; [ -f "$x" ] || fl file-not-a-file "$p"; fi; done; set -- $(ls -ldn "$x"); [ "$2" = 1 ] || fl file-hard-link "$p"; t=$((t+${#p}+66)); [ $t -le $M ] || no files-too-large; if head -c 8000 "$x" | od -A n -v -t x1 | grep -q " 00"; then r binary "$hp"; continue; fi; z=$(wc -c < "$x"); z=$((z+0)); [ $((t+z)) -le $M ] || no files-too-large; head -c $((z+1)) "$x" > "$T/f" 2>/dev/null; y=$(wc -c < "$T/f"); y=$((y+0)); [ $y -le $z ] || fl file-changed "$p"; t=$((t+y)); r file "$hp" "$(hx < "$T/f")"; done',
]

// ── the scripts ──────────────────────────────────────────────────────────────

/** What a script takes, in order, after its nonce, device id and install id. */
interface ScriptSpec {
  /** The values after N, D and I, each with its pattern. */
  values: ReadonlyArray<{ name: string; re: RegExp }>
  text: string
  /** The text goes on the exec's input, as its first line, not in the command (scriptCommand): the first contact, before the app knows what the machine's ssh shell is. */
  onInput?: true
}

const FOLDER = { name: 'helper folder', re: HELPER_FOLDER_RE }
const HASH = { name: 'expected hash', re: SHA256_RE }
const SESSION = { name: 'session id', re: SID_RE }

const SPECS = {
  /** The first contact with a machine, so it closes its input before anything
   *  else: no program it starts reads or waits on it. What the host is
   *  (section 1, step 1's part of R3's probe): its OS and
   *  architecture, home, user, login shell, the exec's PATH and LANG, and
   *  where `claude` is: on the exec's PATH, and on the PATH of the user's
   *  login shell started interactive (`-il`), P6's fallback (ADR-030), when
   *  that shell is of the sh family. From 2.1.3-beta.23 also its system for
   *  its card (SYSTEM_READS); from 2.1.3-beta.30 whether it is WSL behind a
   *  Windows ssh server (WSL_READS); from 2.1.3-beta.32 its own name
   *  (HOST_NAME_READS) and its ssh host keys (HOST_KEY_READS,
   *  D40). Writes nothing. A Windows machine has
   *  its own probe (scripts-windows.ts). */
  probe: {
    values: [],
    onInput: true,
    text: join([
      'exec </dev/null',
      'N=$1; D=$2; I=$3',
      ...CHECKS,
      'r os "$(uname -s)"',
      'r arch "$(uname -m)"',
      ...SYSTEM_READS,
      ...HOST_NAME_READS,
      ...HOST_KEY_READS,
      ...WSL_READS,
      'r home "$HOME"',
      'r user "$(id -un)"',
      'S=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7); [ -n "$S" ] || S=${SHELL:-/bin/sh}',
      'r shell "$S"',
      'r path "$PATH"',
      'r lang "${LANG:-}"',
      ...LOGIND_READS,
      // 2.1.3-beta.30: each CLI is looked up past a shell
      // function or an alias of its name (cliLookup), here and in the -il run.
      cliPathRead('claude'),
      // 2.1.3-beta.21: where `codex` is and its version,
      // by the same lookup (its version only within 10 s where `timeout` is
      // there), and the exec's git, for a review on the machine.
      ...REVIEW_PROBE_READS,
      // 2.1.3-beta.25 plan phase 4, fix round 1: Claude Code's version, by the
      // same lookup and bound, for a Claude review there (its read-only argv
      // needs a Claude Code that knows its flags).
      cliVersionRead('claude'),
      // `$` alone, so the PATH and the lookup expand in the login shell, not here.
      'v="$"',
      'case "${S##*/}" in bash|zsh|sh|dash|ksh|mksh|ash|yash) "$S" -ilc "echo AICC-RESULT $N il-path ${v}PATH; ' + ilCliReads('claude') + '; ' + ilCliReads('codex') + '" </dev/null 2>/dev/null;; esac',
      'r end ok',
    ]),
  },
  /**
   * 2.1.3-beta.42 (lane MACP41, stage 7): what the machine needs, read by a
   * Check whose self-test passed (machines.ts readSetup; src/shared/machine-
   * setup.ts says what each answer means): on a Mac, whether a desktop is
   * signed in (the exit status of `launchctl print gui/<uid>`) and its sleep
   * (the `sleep` line of the AC Power block of `pmset -g custom`: the adapter's, which is the
   * setting the row's place names, not the power source in use now); on a Linux machine, logind's idle action.
   * Read-only (SETUP_READS), as the probe's logind reads are, and its own exec
   * so that a read that hangs ends this exec and not the probe. Only the
   * Check's own user's reads, with the checks every script makes first.
   */
  setup: {
    values: [],
    text: join([
      'N=$1; D=$2; I=$3',
      ...CHECKS,
      HEX,
      ...SETUP_READS,
      'r end ok',
    ]),
  },
  /** Section 13's install, its first half: the folders made if missing (and
   *  the marker with them), the file read from standard input into
   *  `helper/.new-<N>/` (exactly `S` bytes), set 0700 and hashed. It reports
   *  the hash (`none` when no tool gave one) and leaves the file there for the
   *  app's commit or discard. */
  install: {
    values: [{ name: 'size', re: SIZE_RE }],
    text: join([
      'N=$1; D=$2; I=$3; S=$4',
      ...CHECKS,
      'umask 077',
      `case "$S" in *${NOT_DIGIT}*|"") no bad-size;; esac`,
      '[ -e "$HOME/.aicc" ] || mkdir "$HOME/.aicc" || no cannot-make-aicc-folder',
      'pv "$HOME/.aicc" || no aicc-folder-not-private',
      'if [ -e "$A" ]; then pv "$A" || no device-folder-not-private; mk || no not-this-install; else mkdir "$A" || no cannot-make-device-folder; echo "aicc-owner 1 $D $I" > "$A/owner" || no cannot-write-owner; fi',
      '[ -e "$A/helper" ] || mkdir "$A/helper" || no cannot-make-helper-folder',
      'pv "$A/helper" || no helper-folder-not-private',
      'T=$A/helper/.new-$N',
      'mkdir "$T" || no busy',
      'P=$T/aicc-helper',
      'head -c "$S" > "$P" 2>/dev/null',
      'n=$(wc -c < "$P"); n=$((n+0))',
      '[ "$n" -eq "$S" ] || { rm -f -- "$P"; rmdir -- "$T"; no short-upload; }',
      'chmod 700 "$P" || { rm -f -- "$P"; rmdir -- "$T"; no cannot-set-mode; }',
      ...HASH_OF_P,
      'r hash "${x:-none}"',
      'r end ok',
    ]),
  },
  /** Section 13's install, its second half: the file the app found equal to
   *  its manifest goes into its folder (`F`); one already there by that name
   *  is replaced. `K` is the install exec's nonce. */
  commit: {
    values: [FOLDER, { name: 'staged nonce', re: NONCE_RE }],
    text: join([
      'N=$1; D=$2; I=$3; F=$4; K=$5',
      ...CHECKS,
      ...EXISTING,
      'case "$F" in */*|.*|"") no bad-helper-folder;; esac',
      `case "$K" in *${NOT_HEX}*|"") no bad-nonce;; esac`,
      'T=$A/helper/.new-$K; Q=$A/helper/$F',
      '[ -d "$T" ] && [ ! -L "$T" ] && [ -f "$T/aicc-helper" ] && [ ! -L "$T/aicc-helper" ] || no nothing-staged',
      'if [ -e "$Q" ]; then [ -d "$Q" ] && [ ! -L "$Q" ] || no helper-folder-not-a-folder; rm -f -- "$Q/aicc-helper"; rmdir -- "$Q" || no cannot-replace; fi',
      'mv -- "$T" "$Q" || no cannot-place',
      'r end ok',
    ]),
  },
  /** The upload the app did not take (its hash was not the manifest's) is removed. */
  discard: {
    values: [{ name: 'staged nonce', re: NONCE_RE }],
    text: join([
      'N=$1; D=$2; I=$3; K=$4',
      ...CHECKS,
      ...EXISTING,
      `case "$K" in *${NOT_HEX}*|"") no bad-nonce;; esac`,
      'T=$A/helper/.new-$K',
      'rm -f -- "$T/aicc-helper"; rmdir -- "$T" 2>/dev/null',
      '[ -e "$T" ] && no still-there',
      'r end ok',
    ]),
  },
  /** Remove (plan finding 8): deletes only `~/.aicc/<did>`, after reading the
   *  marker with this install's ids, then `~/.aicc` when that is left empty.
   *  A device id that breaks its pattern, or is empty, stops at the first
   *  check; another install's folder stops at the marker. The app asks the
   *  holders first (`list`) and refuses while one runs. Last, the holders' run
   *  folder `/tmp/aicc-<uid>` (helper/src/transport/unix.rs `run_dir`; Add's
   *  self-test makes it) goes when it is the user's, 0700 and empty: rmdir
   *  only, never a recursive delete, since another session of the same
   *  account may hold a socket there. */
  remove: {
    values: [],
    text: join([
      'N=$1; D=$2; I=$3',
      ...CHECKS,
      '[ -e "$A" ] || [ -L "$A" ] || { r gone yes; r end ok; exit 0; }',
      ...EXISTING,
      ...DELETE_DEVICE_FOLDER,
      // 2.1.3-beta.20: the accounts folder too, when Remove's sign-outs left it empty (rmdir only).
      'rmdir -- "$HOME/.aicc/accounts" 2>/dev/null',
      'rmdir -- "$HOME/.aicc" 2>/dev/null',
      'pv "/tmp/aicc-$u" && rmdir -- "/tmp/aicc-$u" 2>/dev/null',
      '[ -e "$A" ] && no still-there',
      'r end ok',
    ]),
  },
  /**
   * 2.1.3-beta.39 (containers under machines): the machine-side facts of one container, read by its name from
   * the machine's own engine: its id (64 hex), its state, its platform, and how the machine ran the engine
   * (`sudo` is plain, n or stdin, the first the policy allows that FINDS THE CONTAINER: the user's own rights
   * first, so a config that never used sudo is never refused for an entry that says sudo). A way is chosen by
   * the container being there under it, never by the engine answering `ps` (podman keeps one store for the user
   * and another for root: its `ps` answers for the user either way, and a container of root's is not in the
   * user's), and with sudo on the entry podman's own-rights store is not tried at all. Only when no way finds
   * it does `ps` say whether the engine or the container was not there. The id is read once, by the name; the
   * state and the platform are read by that id (a container made again under the name between two reads never
   * gives facts of two containers), and `start` starts it by that id. Runs on the MACHINE, never in a
   * container, so it takes no home, device folder or install check; it writes nothing but the container's own
   * state. With policy `stdin` the engine's password is the FIRST line of standard input, read once (blanks at
   * either end kept) and handed to sudo only: `-S -v` once to find the way, checked by a `sudo -n` of the same
   * shell (a ticket is keyed on the process that asked: the way the exec runs, host-scripts.ts SUDO_STDIN_HEAD),
   * and `-S -k` for each later call; it is never an argument of any command and never printed, and sudo is given
   * it once. The name is checked here again, after the pattern the app checked, and is only ever an argument of
   * the engine.
   *
   * What it answers when no way finds the container (`miss`): `no-engine` where the engine (or, for an entry that
   * says sudo, sudo) is not installed, where the entry says no sudo and its user cannot run the engine, and where
   * the engine's daemon is down; `no-container` where a way that works does not hold the container; `no-sudo`
   * where the entry says sudo and the machine's sudo took no password (none saved, or the saved one refused);
   * `no-ticket` where it took the saved password and a `sudo -n` of the same shell then finds no ticket (a machine
   * whose timestamp_timeout is 0).
   */
  container: {
    values: [
      { name: 'operation', re: CONTAINER_OPERATION_RE },
      { name: 'engine', re: CONTAINER_ENGINE_RE },
      { name: 'sudo policy', re: CONTAINER_SUDO_POLICY_RE },
      { name: 'container name', re: CONTAINER_SCRIPT_NAME_RE },
    ],
    text: join([
      // 2.1.3-beta.39 (PR 4): the engine's usual folders after the machine's own PATH, on a Mac alone (its non-login sh holds neither /usr/local/bin nor ~/.docker/bin).
      // 2.1.3-beta.39 (lane CPC39): the same uname test says what the machine is NOW, as one fixed fact (`mac`, 0 here and 1 in the step's Darwin branch): a Mac's
      // container execs carry the engine's folders from it, never from the system the record saved, so the facts' folders and the execs' cannot disagree.
      'mac=0',
      ENGINE_FOLDERS_STEP,
      'N=$1; O=$4; E=$5; P=$6; C=$7; set -f; pw=; M=plain; A=',
      NEGATE,
      'r() { echo "AICC-RESULT $N $*"; }',
      'no() { r end refused "$1"; exit 0; }',
      'qn() { sudo -n "$E" "$@"; }',
      'au() { { printf "%s" "$pw"; echo; } | sudo -S -v -p ""; }',
      'q() { case "$M" in plain) "$E" "$@";; n) qn "$@";; stdin) { printf "%s" "$pw"; echo; } | sudo -S -k -p "" "$E" "$@";; esac; }',
      'fits() { [ "$E" != podman ] || [ "$P" = plain ] || [ "$1" != plain ]; }',
      'try() { M=$1; fits "$1" || return 1; if [ "$1" = stdin ]; then au >/dev/null 2>&1 || { A=bad; return 1; }; A=ok; qn inspect --type container --format "{{.Id}}" "$C" >/dev/null 2>&1; else q inspect --type container --format "{{.Id}}" "$C" >/dev/null 2>&1; fi; }',
      'alive() { M=$1; fits "$1" || return 1; q ps -q >/dev/null 2>&1; }',
      'miss() { command -v "$E" >/dev/null 2>&1 || no no-engine; [ "$P" = plain ] || command -v sudo >/dev/null 2>&1 || no no-engine; alive plain && no no-container; [ "$P" = plain ] && no no-engine; [ "$A" = bad ] && no no-sudo; qn --version >/dev/null 2>&1 || { [ "$A" = ok ] && no no-ticket; no no-sudo; }; alive n && no no-container; no no-engine; }',
      `case "$C" in -*|.*|"") no bad-name;; *${NOT_NAME}*) no bad-name;; esac`,
      'case "$O" in inspect|start) ;; *) no bad-operation;; esac',
      'if [ "$P" = stdin ]; then IFS= read -r pw || pw=; fi',
      'try plain || { [ "$P" != plain ] && try n; } || { [ "$P" = stdin ] && try stdin; } || miss',
      'f=$(q inspect --type container --format "{{.Id}}" "$C" 2>/dev/null) || no no-container',
      'id=$f',
      `case "$id" in *${NOT_HEX}*|"") no no-container;; esac`,
      '[ ${#id} -eq 64 ] || no no-container',
      'if [ "$O" = start ]; then q start "$id" >/dev/null 2>&1 || no cannot-start; fi',
      'st=$(q inspect --type container --format "{{.State.Status}}" "$id" 2>/dev/null) || no no-container',
      `case "$st" in *${NOT_LOWER}*|"") st=unknown;; esac`,
      'pl=$(q inspect --type container --format "{{.Platform}}" "$id" 2>/dev/null); case "$pl" in windows) pl=windows;; *) pl=linux;; esac',
      'r id "$id"',
      'r state "$st"',
      'r platform "$pl"',
      'r sudo "$M"',
      'r mac "$mac"',
      'r end ok',
    ]),
  },
  /** `aicc-helper version`, through the launcher. */
  version: {
    values: [FOLDER, HASH],
    text: join(['N=$1; D=$2; I=$3; F=$4; H=$5', ...CHECKS, ...LAUNCH, 'exec "$P" version']),
  },
  /** 2.1.3-beta.32 (plan D34): `aicc-helper tools`, through
   *  the launcher: one line of JSON, the virtual machine and container tools
   *  there, as counts only (machine-tools.ts readToolsLine). It only reads. */
  tools: {
    values: [FOLDER, HASH],
    text: join(['N=$1; D=$2; I=$3; F=$4; H=$5', ...CHECKS, ...LAUNCH, 'exec "$P" tools']),
  },
  /** 2.1.3-beta.34 (lane MB): `aicc-helper memory`, through the launcher:
   *  one line of JSON, Claude Code's memory and rules there as counts and
   *  sizes (memory-remote.ts readMemoryLine). It only reads. */
  memory: {
    values: [FOLDER, HASH],
    text: join(['N=$1; D=$2; I=$3; F=$4; H=$5', ...CHECKS, ...LAUNCH, 'exec "$P" memory']),
  },
  /** `aicc-helper selftest --nonce <N>`, through the launcher: its result line
   *  carries this exec's nonce. */
  selftest: {
    values: [FOLDER, HASH],
    text: join(['N=$1; D=$2; I=$3; F=$4; H=$5', ...CHECKS, ...LAUNCH, 'exec "$P" selftest --nonce "$N"']),
  },
  /** `aicc-helper list --store ~/.aicc/<did>/store`, through the launcher:
   *  the sessions the helper keeps (section 1.2; list mode's one line,
   *  printed as it is: the app reads it), and nothing else. The list Remove
   *  and a tab's start take, and (kept.ts listKept) the one the app takes at
   *  start-up, when the Machines page opens, before an End or a sign-out, and
   *  for a session left running. It removes no session folder and no helper
   *  copy: those lists run on connections the user did not start for a
   *  clean-up, so a folder whose holder is gone goes, named, at the next
   *  Check (`sweep`). From 2.1.3-beta.19 (section 6.3) to 2.1.3-beta.24 the
   *  start-up list was a script of its own, `sessions`, that also removed
   *  those folders, unnamed; from 2.1.3-beta.25 it is
   *  this one. The helper's list mode still drops the store's records of
   *  holders that have ended, with their socket files, and the store's old
   *  temporary files (helper/src/store.rs list). */
  list: {
    values: [FOLDER, HASH],
    text: join(['N=$1; D=$2; I=$3; F=$4; H=$5', ...CHECKS, ...LAUNCH, 'exec "$P" list --store "$A/store"']),
  },
  /** `aicc-helper hold --detach` for one session (section 15), through the
   *  launcher: it prints the holder's record, or exits 3 when a holder for
   *  that session runs already. `K`, the holder's kind (2.1.3-beta.19 section
   *  1.2, HolderKind): `away` gives today's away clock, `until-ended` none. */
  hold: {
    values: [FOLDER, HASH, SESSION, { name: 'label', re: LABEL_RE }, { name: 'holder kind', re: HOLDER_KIND_RE }],
    text: join([
      'N=$1; D=$2; I=$3; F=$4; H=$5; X=$6; L=$7; K=$8',
      ...CHECKS,
      'case "$K" in away|until-ended) ;; *) no bad-kind;; esac',
      ...LAUNCH,
      'if [ "$K" = until-ended ]; then exec "$P" hold --store "$A/store" --session "$X" --label "$L" --until-ended --detach; fi',
      `exec "$P" hold --store "$A/store" --session "$X" --label "$L" --away ${REMOTE_AWAY_SECS} --detach`,
    ]),
  },
  /** ADR-030 probe P3 on a clean-up host: the `hold` above
   *  with the away clock, in an exec that stays open. It prints the holder's
   *  record, or exits with the hold's own status (3 when a holder for that
   *  session runs already); once the record is out it prints ANCHOR_HELD and
   *  waits on its standard input, which the app ends when the tab ends
   *  (session.ts RemoteDriver). On a machine whose logind ends the user's
   *  processes when the login that started them ends, the holder, which
   *  stays in that login's scope, lives as long as this exec: P3 found every
   *  holder of the one-shot hold gone 10 s after its exec ended. Never the
   *  until-ended kind: a session kept until it is ended must outlive every
   *  connection. Nothing here moves the holder out of the login (no
   *  systemd-run, no linger: the Pi's note 3). */
  anchor: {
    values: [FOLDER, HASH, SESSION, { name: 'label', re: LABEL_RE }],
    text: join([
      'N=$1; D=$2; I=$3; F=$4; H=$5; X=$6; L=$7',
      ...CHECKS,
      ...LAUNCH,
      `"$P" hold --store "$A/store" --session "$X" --label "$L" --away ${REMOTE_AWAY_SECS} --detach; c=$?`,
      '[ $c = 0 ] || exit $c',
      `r ${ANCHOR_HELD}`,
      'while read -r x; do :; done',
    ]),
  },
  /** `aicc-helper bridge` for one session (A1's mode), through the launcher:
   *  after the hash line, standard input and output are the holder's
   *  connection, byte for byte. */
  bridge: {
    values: [FOLDER, HASH, SESSION],
    text: join(['N=$1; D=$2; I=$3; F=$4; H=$5; X=$6', ...CHECKS, ...LAUNCH, 'exec "$P" bridge --store "$A/store" --session "$X"']),
  },
  /** 2.1.3-beta.18 section 3.2: the host files a session's launch reads
   *  first (its provider's hostReads), printed as data and written nowhere.
   *  Standard input: the session folder's absolute path on one line, then one
   *  line per read, `<from> <path>` (home, cwd or checkout, and plain names
   *  joined by `/`). The session folder counts only when it is not the home
   *  folder or a folder above it (that is the user's own source), and the
   *  checkout root only then. Each read is ONE_READ's: a `home` one as Claude
   *  Code reads the user's own file, `cwd` and `checkout` as project files.
   *  `cwd-followed` and `checkout-followed` read the same files as Claude
   *  Code reads them there: a link followed, no owner asked, up to
   *  MAX_PROJECT_SETTINGS_BYTES, the session folder also when it is the home
   *  folder; and a repository root of another user is said (`owner`). */
  reads: {
    values: [],
    text: join([
      'N=$1; D=$2; I=$3',
      ...CHECKS,
      ...EXISTING,
      ...OWN,
      ...CHECKOUT_ROOT,
      ...ONE_READ,
      'o=$IFS; K=; kd=0; w=; hm=0; J=',
      'cro() { [ $kd = 0 ] || return 0; kd=1; [ -n "$w" ] && cr; }',
      'IFS= read -r c || c=',
      'case "$c" in /*) w=$(cd "$c" 2>/dev/null && pwd -P) || w=;; esac',
      'fw=$w',
      '[ -n "$w" ] && ab "$w" "$h" && w=',
      'i=0',
      `while read -r k p; do b=; hm=0; mx=${HOST_READ_MAX}; case "$k" in home) b=$h; hm=1;; cwd) b=$w;; checkout) cro; b=$K;; cwd-followed) b=$fw; hm=1; mx=${MAX_PROJECT_SETTINGS_BYTES};; checkout-followed) cro; b=$K; hm=1; mx=${MAX_PROJECT_SETTINGS_BYTES}; [ -n "$J" ] && sk $i owner;; esac; [ -n "$b" ] && [ -n "$p" ] && one $i "$b" "$p"; i=$((i+1)); done`,
      'r end ok',
    ]),
  },
  /** 2.1.3-beta.19 section 3: `aicc-helper field` for
   *  one string field of one file under the home folder (`Y`, the field
   *  read's file; `Z`, its dotted key), through the launcher: after the hash
   *  line the helper prints that string or nothing, and exits 0. File and
   *  key come from the tab's provider package, never from a value a host
   *  reported. `Y` goes as it is, relative to the home folder: the field
   *  mode joins it to `$HOME` (helper/src/field.rs path_under), the same
   *  `$HOME` the checks above found a real folder of the user's. Never
   *  `$h/$Y`: `$h` is the home folder's real path, which differs from
   *  `$HOME` where a folder above it is a link (/home a link to /data/home),
   *  and the field mode takes an absolute path only inside `$HOME` as
   *  written, so the read would print nothing there. Writes nothing. */
  field: {
    values: [FOLDER, HASH, { name: 'field file', re: FIELD_FILE_RE }, { name: 'field key', re: FIELD_KEY_RE }],
    text: join(['N=$1; D=$2; I=$3; F=$4; H=$5; Y=$6; Z=$7', ...CHECKS, ...LAUNCH, 'exec "$P" field --file "$Y" --key "$Z" </dev/null']),
  },
  /** 2.1.3-beta.18 section 3.2: one session's own files, from standard input,
   *  into `sessions/<X>/` (made 0700 when missing), before its launch. `L` is
   *  the layout (FILES_LAYOUT_RE): the bytes follow in its order. All of them
   *  are read into a staging file first and checked for their size; each file
   *  is then cut from it into a staging name and moved over its own name.
   *  Until 2.1.3-beta.41 a `clip` value then wrote the clipboard stand-in's
   *  two scripts into the session's `bin/` folder; from 2.1.3-beta.42 (lane
   *  MACP41, stage 6) the session helper writes them, so this script takes the
   *  session and the layout only. */
  files: {
    values: [SESSION, { name: 'file layout', re: FILES_LAYOUT_RE }],
    text: join([
      'N=$1; D=$2; I=$3; X=$4; L=$5',
      ...CHECKS,
      ...EXISTING,
      'umask 077',
      `case "$X" in *${NOT_SID}*|"") no bad-session;; esac`,
      'S=$A/sessions; Q=$S/$X',
      '[ -e "$S" ] || [ -L "$S" ] || mkdir "$S" || no cannot-make-sessions-folder',
      'pv "$S" || no sessions-folder-not-private',
      '[ -e "$Q" ] || [ -L "$Q" ] || mkdir "$Q" || no cannot-make-session-folder',
      'pv "$Q" || no session-folder-not-private',
      'o=$IFS; IFS=,; set -- $L; IFS=$o',
      'z=0; for e in "$@"; do z=$((z+${e##*:})); done',
      'T=$Q/.in-$N',
      'head -c "$z" > "$T" 2>/dev/null',
      'n=$(wc -c < "$T"); n=$((n+0))',
      '[ "$n" -eq "$z" ] || { rm -f -- "$T"; no short-upload; }',
      'p=0; for e in "$@"; do m=${e%%:*}; s=${e##*:}; F=$Q/.$m.$N; if [ -d "$Q/$m" ] && [ ! -L "$Q/$m" ]; then rm -f -- "$T"; no file-is-a-folder; fi; tail -c +$((p+1)) "$T" | head -c "$s" > "$F"; k=$(wc -c < "$F"); k=$((k+0)); if [ "$k" -ne "$s" ]; then rm -f -- "$F" "$T"; no short-file; fi; mv -f -- "$F" "$Q/$m" || { rm -f -- "$F" "$T"; no cannot-place; }; p=$((p+s)); done',
      'rm -f -- "$T"',
      'r end ok',
    ]),
  },
  /** 2.1.3-beta.42 (PARI42 PR 6, D45): the session's plugin tree, from the files the `files` script wrote flat into the session's
   *  folder: each of the names in `L` (PLUGIN_NAMES_RE: the closed four) is moved to its place under `plugin/` in that folder
   *  (`.claude-plugin/plugin.json`, `skills/<name>/SKILL.md`), the folders made 0700 and checked private one by one (`pv`), the
   *  file moved with `mv -f` over the one a Restart of the tab left (its mode stays the 0600 it was written with, the umask 077).
   *  Every name is judged by the script's own `case` before anything is made or moved (an arm for each of the four, `*)` refuses:
   *  no other name is made into a path), a name whose file is not a plain file of the folder, and a session folder that is not there
   *  or not private are each refused by name. In the tree itself: a folder, or a link to one, where a file goes is refused
   *  (`file-is-a-folder`, because `[ -d ]` follows the link); a link where a folder goes is refused (`plugin-folder-not-private`); a
   *  link where a file goes, or a dangling one, is replaced by the move, since `rename` does not follow it, and the file lands in the
   *  private 0700 tree. Nothing else is deleted: the whole folder, plugin/ with it, goes with the session (`unsession`, and `sweep`
   *  for one left behind). Writes nothing outside the session's folder. */
  plugin: {
    values: [SESSION, { name: 'plugin files', re: PLUGIN_NAMES_RE }],
    text: join([
      'N=$1; D=$2; I=$3; X=$4; L=$5',
      ...CHECKS,
      ...EXISTING,
      'umask 077',
      `case "$X" in *${NOT_SID}*|"") no bad-session;; esac`,
      'Q=$A/sessions/$X; R=$Q/plugin',
      '[ -d "$Q" ] && [ ! -L "$Q" ] || no no-session-folder',
      'pv "$Q" || no session-folder-not-private',
      `pd() { case "$1" in ${PLUGIN_TREE.map(([flat, rel]) => `${flat}) d=${rel};;`).join(' ')} *) no bad-plugin-name;; esac; }`,
      // Not `mk`: EXISTING's own function of that name checks the device folder's marker.
      'mq() { [ -e "$1" ] || [ -L "$1" ] || mkdir "$1" || no cannot-make-plugin-folder; pv "$1" || no plugin-folder-not-private; }',
      'o=$IFS; IFS=,; set -- $L; IFS=$o',
      'for m in "$@"; do pd "$m"; done',
      'mq "$R"',
      'for m in "$@"; do pd "$m"; [ -f "$Q/$m" ] && [ ! -L "$Q/$m" ] || no plugin-file-missing; y=${d%/*}; case "$y" in */*) mq "$R/${y%%/*}";; esac; mq "$R/$y"; [ -d "$R/$d" ] && no file-is-a-folder; mv -f -- "$Q/$m" "$R/$d" || no cannot-place; done',
      // LEFT44 (c): a skill an earlier start of the tab was given, and this one was not, is taken out of its tree.
      `for m in ${PLUGIN_SKILLS.map(([flat]) => flat).join(' ')}; do case ",$L," in *",$m,"*) continue;; esac; pd "$m"; [ -f "$R/$d" ] || continue; for f in "$R" "$R/skills" "$R/\${d%/*}"; do pv "$f" || no plugin-folder-not-private; done; rm -f -- "$R/$d" || no cannot-place; done`,
      'r end ok',
    ]),
  },
  /**
   * LEFT44 (c): the app's skills for a CLI that lists them only from its own folder on this machine (RemoteLaunch.homeSkills): `H`
   * that folder's name in the home, `L` the flat names, among the session's files (with their mark, `sk-mark`), to place as
   * `skills/<name>/SKILL.md` there, or `-` for none. The app's own marked folders that are not named are taken away, all of them
   * before any named one is placed. A folder of that name without the mark, a link at it, and a linked `H` or `skills` are never
   * written through; each is said by its kind (`own`, `linked`, `skills linked`, and `left` for one of the app's that could not
   * be removed). With `-` it takes away only, and asks for neither the app's folder nor a session: Remove, and a Check while the
   * CLI's assistant is off in the app.
   */
  homeskills: {
    values: [SESSION, { name: 'cli folder', re: CLI_HOME_RE }, { name: 'skill files', re: SKILL_FILES_RE }],
    text: join([
      'N=$1; D=$2; I=$3; X=$4; H=$5; L=$6',
      ...CHECKS,
      `[ "$L" = - ] || { ${EXISTING.join('; ')}; }`,
      'umask 077',
      `case "$X" in *${NOT_SID}*|"") no bad-session;; esac`,
      'Q=$A/sessions/$X; C=$HOME/$H; S=$C/skills',
      '[ "$L" = - ] || { [ -d "$Q" ] && [ ! -L "$Q" ] && pv "$Q"; } || no session-folder-not-private',
      '[ ! -L "$C" ] && [ ! -L "$S" ] || { r skills linked; r end ok; exit 0; }',
      // Two passes: every skill not named is taken away first, so one that cannot be placed (refused there) leaves none behind.
      `for p in take place; do for e in ${PLUGIN_SKILLS.map(([flat, name]) => `${flat}:${name}`).join(' ')}; do m=\${e%:*}; d=$S/\${e#*:}; k=$d/${STAGED_SKILL_MARK}; o=; [ -d "$d" ] && [ ! -L "$d" ] && [ -f "$k" ] && [ ! -L "$k" ] && o=1`,
      'case ",$L," in *",$m,"*) [ $p = place ] || continue; [ -n "$o" ] || { [ ! -L "$d" ] || { r linked skill; continue; }; [ ! -e "$d" ] || { r own skill; continue; }; }; [ ! -d "$d/SKILL.md" ] && mkdir -p -- "$d" && cp -f -- "$Q/sk-mark" "$k" && mv -f -- "$Q/$m" "$d/SKILL.md" || no cannot-place;;'
        + ' *) [ $p = take ] && [ -n "$o" ] || continue; { rm -f -- "$d/SKILL.md" && rm -f -- "$k"; } || r left skill; rmdir -- "$d" 2>/dev/null || :;; esac; done; done',
      'r end ok',
    ]),
  },
  /** 2.1.3-beta.18 section 3.2: a session's own folder goes, at its end. A
   *  session whose holder still has a record keeps it (`held`): the next
   *  Check's sweep takes it once that holder is gone. */
  unsession: {
    values: [SESSION],
    text: join([
      'N=$1; D=$2; I=$3; X=$4',
      ...CHECKS,
      ...EXISTING,
      `case "$X" in *${NOT_SID}*|"") no bad-session;; esac`,
      'Q=$A/sessions/$X',
      '[ -e "$Q" ] || [ -L "$Q" ] || { r gone yes; r end ok; exit 0; }',
      '[ -e "$A/store/$X.json" ] && no held',
      'pv "$Q" || no session-folder-not-private',
      ...DELETE_SESSION_FOLDER,
      '[ -e "$Q" ] && no still-there',
      'r end ok',
    ]),
  },
  /** 2.1.3-beta.18 section 3.2, at Check: list mode first (it removes the
   *  records of holders that are gone), then, from 2.1.3-beta.19, the earlier
   *  builds' helper folders that no kept session's files name, each named in
   *  the answer (SWEEP_EARLIER_HELPERS; per folder from 2.1.3-beta.24), then
   *  every session folder whose holder has no record goes, each named in the
   *  answer (SWEEP_GONE_FOLDERS; from 2.1.3-beta.25). Through the launcher.
   *  A Check runs it (the user's, or from 2.1.3-beta.32, lane L15, the
   *  helper update a tab's start runs), and so does the end of a session on
   *  a machine whose record says an earlier copy was kept for one
   *  (machines.ts sweepEarlier): no other script removes a helper folder, and
   *  none but a session's own end (`unsession`) and Remove removes a session
   *  folder. */
  sweep: {
    values: [FOLDER, HASH],
    text: join([
      'N=$1; D=$2; I=$3; F=$4; H=$5',
      ...CHECKS,
      ...LAUNCH,
      '"$P" list --store "$A/store" </dev/null >/dev/null 2>&1',
      ...SWEEP_EARLIER_HELPERS,
      ...SWEEP_GONE_FOLDERS,
    ]),
  },
  /** 2.1.3-beta.20 section 3.1.6: every sign-in on the machine in one exec,
   *  through the launcher: the machine's own (`Y`, its identity file, and
   *  `V`, its credentials file, both under the home folder), then each
   *  account folder in `~/.aicc/accounts/` that holds the app's marker (`J`
   *  and `C`, the file names in it). Each file is read by the helper's field
   *  mode with its keys (`Z`, the identity's; `K`, the credentials'), never
   *  by the script: after a line `AICC-FIELD <N> <own or profile id> <id or
   *  cr>`, the helper's one JSON object, or nothing when the file is not
   *  read. File names and keys are the provider package's; a profile id is
   *  a folder name of the app's shape, read from the folder. A folder whose
   *  marker names another install (the app on another computer signed in on
   *  this host login) is not read: `AICC-FIELD <N> <profile id> elsewhere`.
   *  One with the marker of the builds before the install id was in it is
   *  read, after `AICC-FIELD <N> <profile id> old` (the app takes it as this
   *  computer's when the id is one of its accounts). Writes nothing. */
  accounts: {
    values: [FOLDER, HASH, { name: 'own identity file', re: FIELD_FILE_RE }, { name: 'own credentials file', re: FIELD_FILE_RE }, { name: 'identity file name', re: PLAIN_NAME_RE }, { name: 'credentials file name', re: PLAIN_NAME_RE }, { name: 'identity keys', re: FIELD_KEYS_RE }, { name: 'credentials keys', re: FIELD_KEYS_RE }],
    text: join([
      'N=$1; D=$2; I=$3; F=$4; H=$5; Y=$6; V=$7; J=$8; C=$9; Z=${10}; K=${11}',
      ...CHECKS,
      ...LAUNCH,
      ...ACCOUNT_MARK,
      'case "$J" in */*|.|..|"") no bad-file-name;; esac',
      'case "$C" in */*|.|..|"") no bad-file-name;; esac',
      'fr() { echo "AICC-FIELD $N $1 $2"; "$P" field --file "$3" --keys "$4" </dev/null 2>/dev/null; }',
      'fr own id "$Y" "$Z"',
      'fr own cr "$V" "$K"',
      'B=$HOME/.aicc/accounts',
      'if [ -e "$B" ] || [ -L "$B" ]; then pv "$B" || no accounts-folder-not-private; for X in $(ls -A "$B"); do case "$X" in ' + NOT_LOWER_ALNUM + '*|*' + NOT_PROFILE + '*|"") continue;; esac; [ ${#X} -le 128 ] || continue; am "$B/$X" "$X" || { aw "$B/$X" "$X" && echo "AICC-FIELD $N $X old"; } || { ao "$B/$X" "$X" && echo "AICC-FIELD $N $X elsewhere"; continue; }; fr "$X" id ".aicc/accounts/$X/$J" "$Z"; fr "$X" cr ".aicc/accounts/$X/$C" "$K"; done; fi',
      'r end ok',
    ]),
  },
  /** 2.1.3-beta.20 section 3.1.3: one account's folder, `~/.aicc/accounts/<P>/`
   *  (0700, with the app's marker), made at its sign-in (`make`) or brought up
   *  to date at a launch on it (`refresh`, which makes nothing: a folder that
   *  is not there answers `gone`). Its links: each folder of `L` and each file
   *  of `E` is a link to the same name in `~/<R>` (the CLI's own folder,
   *  `~/.claude`), and only there; a missing folder of `L` is made there, as
   *  the CLI makes it. A link that points elsewhere is replaced; an empty real
   *  folder in a link's place goes, and anything else in its place is left
   *  and reported (`own <name>`). Its settings copy `T`: `keep` leaves it,
   *  `0` removes it, a size reads exactly that many bytes from standard input
   *  into a staging file moved over it. Either is done only while the file
   *  there is still the one `V` names (ACCOUNT_SETTINGS_HELD_RE), compared
   *  after the staging and right before the move or the removal: else the
   *  staged file goes, nothing else changes, and the script says `settings
   *  changed`. A link, a folder, or a file no tool here hashes is never the
   *  file read; with `any` a link there is replaced, never written through.
   *  Its sign-in files are the CLI's own, never written.
   *  Its second name `C` (`-`: none; #862, Linux): a link in the folder to
   *  itself, made where nothing stands under that name, and answered
   *  `config-link ok`, `taken` (something else is there, left as it is) or
   *  `failed` (no link could be made); neither of the last two stops the run.
   *  The app names only its own accounts' profile ids here, so a folder with
   *  the marker of the builds before the install id was in it is this
   *  computer's: its marker is rewritten (`adopted old`). One with another
   *  install's marker is refused (`account-folder-elsewhere`), but for
   *  `adopt`, the user's own choice in the account's Machines row on the Accounts
   *  page (round 2, R1: this computer's folder from an earlier install whose id
   *  was lost): then only its marker is rewritten (`adopted elsewhere`), and nothing else changes. */
  account: {
    values: [{ name: 'profile id', re: ACCOUNT_PROFILE_RE }, { name: 'mode', re: /^(make|refresh|adopt)$/ }, { name: 'home config folder', re: PLAIN_NAME_RE }, { name: 'linked folders', re: PLAIN_NAMES_RE }, { name: 'linked files', re: PLAIN_NAMES_RE }, { name: 'settings file name', re: PLAIN_NAME_RE }, { name: 'settings copy', re: ACCOUNT_SETTINGS_RE }, { name: 'settings held', re: ACCOUNT_SETTINGS_HELD_RE }, { name: 'config link name', re: ACCOUNT_CONFIG_LINK_RE }, { name: 'first run', re: ACCOUNT_FIRST_RUN_RE }],
    text: join([
      'N=$1; D=$2; I=$3; P=$4; M=$5; R=$6; L=$7; E=$8; T=$9; S=${10}; V=${11}; C=${12}; F=${13}',
      ...CHECKS,
      ...EXISTING,
      ...ACCOUNT_MARK,
      ...MARK_WRITE,
      'umask 077',
      `case "$P" in ${NOT_LOWER_ALNUM}*|*${NOT_PROFILE}*|"") no bad-profile;; esac`,
      'case "$M" in make|refresh|adopt) ;; *) no bad-mode;; esac',
      `case "$S" in keep) ;; *${NOT_DIGIT}*|"") no bad-size;; esac`,
      'case "$R" in */*|.|..|"") no bad-home-folder;; esac',
      'case "$T" in */*|.*|"") no bad-settings-name;; esac',
      'case "$C" in -|.?*) ;; *) no bad-config-link;; esac',
      'case "$C" in */*|..) no bad-config-link;; esac',
      'B=$HOME/.aicc/accounts; Q=$B/$P; G=$HOME/$R',
      'if [ ! -e "$B" ] && [ ! -L "$B" ]; then [ "$M" = make ] || { r gone yes; r end ok; exit 0; }; mkdir "$B" || no cannot-make-accounts-folder; fi',
      'pv "$B" || no accounts-folder-not-private',
      'if [ -e "$Q" ] || [ -L "$Q" ]; then if am "$Q" "$P"; then :; elif aw "$Q" "$P"; then mw "$P" "$Q" || no cannot-write-marker; r adopted old; elif ao "$Q" "$P"; then [ "$M" = adopt ] || no account-folder-elsewhere; mw "$P" "$Q" || no cannot-write-marker; r adopted elsewhere; else no account-folder-not-the-apps; fi; else [ "$M" = make ] || { r gone yes; r end ok; exit 0; }; mkdir "$Q" || no cannot-make-account-folder; mw "$P" "$Q" || no cannot-write-marker; fi',
      '[ "$M" = adopt ] && { r end ok; exit 0; }',
      'if [ ! -e "$G" ] && [ ! -L "$G" ]; then mkdir "$G" || no cannot-make-shared-folder; fi',
      '[ -d "$G" ] || no shared-folder-not-a-folder',
      'set -- $(ls -ldnL "$G" 2>/dev/null); [ "$3" = "$u" ] || no shared-folder-not-yours',
      'lk() { t=$G/$1; e=$Q/$1; if [ -L "$e" ]; then [ "$(readlink "$e")" = "$t" ] && return 0; rm -f -- "$e" || no cannot-relink; elif [ -d "$e" ]; then rmdir -- "$e" 2>/dev/null || { r own "$1"; return 0; }; elif [ -e "$e" ]; then r own "$1"; return 0; fi; ln -s "$t" "$e" || no cannot-link; }',
      'o=$IFS; IFS=,; set -- $L; IFS=$o',
      'for n in "$@"; do case "$n" in */*|.|..|"") no bad-link-name;; esac; [ -e "$G/$n" ] || [ -L "$G/$n" ] || mkdir "$G/$n" || no cannot-make-shared-folder; lk "$n"; done',
      'IFS=,; set -- $E; IFS=$o',
      'for n in "$@"; do case "$n" in */*|.|..|"") no bad-link-name;; esac; lk "$n"; done',
      // #862: the folder's second name, a link to itself. Made only where nothing stands under that name; whatever else
      // is there is left as it is, and neither that nor a link that cannot be made stops the start: the app is told
      // (`config-link`), and the CLI is then given the folder by its own name. Nothing of the account moves.
      'if [ "$C" != - ]; then K=$Q/$C; cl=taken; if [ ! -e "$K" ] && [ ! -L "$K" ]; then ln -s . "$K" 2>/dev/null; cl=failed; fi; if [ -L "$K" ] && [ "$(readlink "$K")" = . ]; then cl=ok; fi; r config-link $cl; fi',
      // `hz <file>`: its hash, in a shell of its own (HASH_OF_P sets `$P`, the account's id here, and the positionals).
      'hz() ( P=$1', ...HASH_OF_P, 'echo "$x" )',
      'was() { [ "$V" = any ] && return 0; [ -L "$1" ] && return 1; [ -e "$1" ] || { [ "$V" = - ]; return; }; [ -f "$1" ] && [ "$(hz "$1")" = "$V" ]; }',
      'Z=$Q/$T',
      'if [ -d "$Z" ] && [ ! -L "$Z" ]; then no settings-is-a-folder; fi',
      'if [ "$S" = keep ]; then :; elif [ "$S" -gt 0 ]; then W=$Q/.$T.$N; head -c "$S" > "$W" 2>/dev/null; k=$(wc -c < "$W"); k=$((k+0)); [ "$k" -eq "$S" ] || { rm -f -- "$W"; no short-upload; }; if was "$Z"; then mv -f -- "$W" "$Z" || { rm -f -- "$W"; no cannot-place; }; else rm -f -- "$W"; r settings changed; fi; elif was "$Z"; then rm -f -- "$Z"; else r settings changed; fi',
      // 2.1.3-beta.44: `<file>:<key>`, for a folder a setup token signs in: the file that says its first run is done, only where none stands.
      'if [ "$F" != - ]; then f=$Q/${F%:*}; if [ ! -e "$f" ] && [ ! -L "$f" ]; then dq=$(awk -v s=%c "BEGIN{printf(s,34)}"); echo "{$dq${F#*:}$dq:true}" > "$f" || no cannot-place; fi; fi',
      'r end ok',
    ]),
  },
  /** 2.1.3-beta.44, Switch account on a machine keeps the MCP servers: what the sign-in the tab ran on (`P`) keeps in its
   *  settings file `Z` under `mcpServers`, and under the folder the next start runs in (the first line of standard input),
   *  is added by name to the new sign-in's (`Q`) where it has none, by the awk program that follows on standard input
   *  (carried-servers-awk.ts, which holds the rule). `-` is the machine's own sign-in (`~/<Z>`), else the account folder,
   *  marked this install's. Both files stay on the machine: it prints names (hex of their JSON) and words, never an entry.
   *  The new file is staged beside the target (0600) and moved over it only while the target is as it was read
   *  (`carried changed` when it is not); a link, a folder, a file over CARRY_SERVERS_MAX_BYTES or one that is not JSON is left as it is. */
  carryservers: {
    values: [{ name: 'from sign-in', re: ACCOUNT_SOURCE_RE }, { name: 'to sign-in', re: ACCOUNT_SOURCE_RE }, { name: 'settings file name', re: PLAIN_NAME_RE }],
    text: join([
      'N=$1; D=$2; I=$3; P=$4; Q=$5; Z=$6',
      ...CHECKS,
      ...EXISTING,
      ...ACCOUNT_MARK,
      HEX,
      'umask 077',
      'case "$Z" in */*|.|..|"") no bad-settings-name;; esac',
      'vp() { case "$1" in -) return 0;; ""|-*|*[${nt}abcdefghijklmnopqrstuvwxyz0123456789-]*) return 1;; esac; [ ${#1} -le 128 ]; }; vp "$P" && vp "$Q" || no bad-account',
      'IFS= read -r W || no bad-folder',
      'case "$W" in /*) ;; *) no bad-folder;; esac',
      'fin() { r carried "$1"; [ -z "$2" ] || r why "$2"; r end ok; exit 0; }',
      'B=$HOME/.aicc/accounts',
      'if [ "$P" = - ]; then S=$HOME/$Z; else am "$B/$P" "$P" || fin nothing no-account-folder; S=$B/$P/$Z; fi',
      'if [ "$Q" = - ]; then G=$HOME/$Z; else am "$B/$Q" "$Q" || fin nothing no-account-folder; G=$B/$Q/$Z; fi',
      '[ -f "$S" ] || fin nothing no-file',
      '[ ! -L "$G" ] || fin nothing link',
      '[ ! -e "$G" ] || [ -f "$G" ] || fin nothing not-a-file',
      `for x in "$S" "$G"; do [ ! -f "$x" ] || { k=$(wc -c < "$x"); [ $((k+0)) -le ${CARRY_SERVERS_MAX_BYTES} ] || fin nothing too-large; }; done`,
      't=$(mktemp -d "${G%/*}/.aicc-carry.XXXXXXXX") || fin nothing cannot-stage',
      'cl() { rm -rf -- "$t"; }; trap cl EXIT; trap "exit 1" HUP INT TERM',
      'cat > "$t/p.awk" || fin nothing cannot-stage',
      'if [ -f "$G" ]; then had=1; cat "$G" > "$t/was" || fin nothing unreadable; else had=0; echo "{}" > "$t/was"; fi',
      // The awk program holds the files to the grammar of JSON; that their bytes are UTF-8 is asked here, where iconv is.
      'u8() { ! command -v iconv >/dev/null 2>&1 || iconv -f UTF-8 -t UTF-8 < "$1" >/dev/null 2>&1; }',
      'u8 "$S" && u8 "$t/was" || fin nothing unreadable',
      // A zero byte is no JSON, and an awk may drop one while it reads: each file is counted again without its zero bytes,
      // and one that is then shorter is unreadable. (The text holds no backslash, so awk makes the set tr is given.)
      'z=$(awk -v f=%c000 "BEGIN{printf f,92}")',
      'nz() { a=$(wc -c < "$1") && b=$(LC_ALL=C tr -d "$z" < "$1" | wc -c) && [ $((a+0)) -eq $((b+0)) ]; }',
      'nz "$S" && nz "$t/was" || fin nothing unreadable',
      // The folders the session's entry may be filed under: as given, by its real path, and the checkout's canonical root.
      'rp=$(cd -P -- "$W" 2>/dev/null && pwd -P) || rp=$W',
      'R=; d=$rp; while :; do if [ -e "$d/.git" ]; then R=$d; if [ -f "$d/.git" ]; then l=; IFS= read -r l < "$d/.git"; case "$l" in "gitdir: "*) g=${l#gitdir: }; case "$g" in /*) ;; *) g=$d/$g;; esac; case "$g" in */.git/worktrees/*) R=$(cd -P -- "${g%/.git/worktrees/*}" 2>/dev/null && pwd -P) || R=$d;; esac;; esac; fi; break; fi; [ "$d" = / ] && break; d=${d%/*}; [ -n "$d" ] || d=/; done',
      'c=0; [ "$(uname -s)" != Darwin ] || c=1',
      'LC_ALL=C AICC_OUT=$t/out AICC_REPORT=$t/report AICC_F1=$W AICC_F2=$rp AICC_F3=$R AICC_CASE=$c awk -f "$t/p.awk" "$S" "$t/was" 2>/dev/null || fin nothing cannot-merge',
      'st=; while IFS= read -r l; do case "$l" in "state "*) st=${l#state };; esac; done < "$t/report"',
      '[ "$st" != unreadable ] || fin nothing unreadable',
      'rn() { while IFS= read -r l; do case "$l" in "$1 "*) r "$1" "$(printf %s "${l#"$1 "}" | hx)";; esac; done < "$t/report"; }',
      '[ "$st" = ok ] || { rn kept; fin nothing; }',
      // Only over the file as it was read: there or not as then, and the same bytes.
      'now=0; [ ! -e "$G" ] || now=1; [ "$now" = "$had" ] || fin changed',
      'if [ "$had" = 1 ]; then cmp -s "$t/was" "$G" || fin changed; fi',
      'mv -f -- "$t/out" "$G" || fin nothing cannot-place',
      'rn added; rn kept; fin yes',
    ]),
  },
  /** 2.1.3-beta.20 section 3.1.8: Sign out. `folder`: the CLI's own sign-out
   *  (`X` with the words `W`) runs with its config-folder variable (`E`) set
   *  to the account's folder `~/.aicc/accounts/<P>/`, then that folder goes,
   *  and only it (DELETE_ACCOUNT_FOLDER), once it is found a real folder of
   *  the user's, 0700, holding the app's marker for `P`; it goes whatever the
   *  sign-out answered, so the sign-in is not left on the machine (`out <P>
   *  <exit status>` says whether the service was told; `removed <P>` that the
   *  folder went). A folder that is not there answers `gone`; one made by
   *  the app on another computer (its marker names another install) is
   *  refused, `account-folder-elsewhere`. `list` (Remove): the same for each
   *  profile id `P` names (commas between), each only when its folder holds
   *  this install's marker (or the marker of the builds before the install id
   *  was in it: the app names only its own accounts' ids), needing no read
   *  first; the first that cannot be removed stops it; then each folder left
   *  there is named: this install's that the list did not name (`left <id>`),
   *  one with the old marker it did not name (`old <id>`), and another
   *  computer's (`elsewhere <id>`), all left as they are. With the device folder already
   *  gone, `list` signs nothing out and answers `device gone`, and Remove goes
   *  on as before (2.1.3-beta.20 fix round, MAJOR-2). `own` (Q5, after the
   *  app asked): the CLI's own sign-out of the machine's own sign-in, the
   *  variable unset, and nothing removed (`logout <exit status>`). The CLI
   *  runs through the user's login shell when that is of the sh family (its
   *  PATH, as a session's launch has it), within 60 s where `timeout` is
   *  there; its output is not read. */
  signout: {
    values: [{ name: 'kind', re: /^(folder|own|list)$/ }, { name: 'profile ids', re: ACCOUNT_IDS_RE }, { name: 'config variable', re: CONFIG_VAR_RE }, { name: 'program', re: CLI_WORD_RE }, { name: 'words', re: CLI_WORDS_RE }],
    text: join([
      'N=$1; D=$2; I=$3; O=$4; P=$5; E=$6; X=$7; W=$8',
      ...CHECKS,
      'if [ "$O" = list ] && [ ! -e "$A" ] && [ ! -L "$A" ]; then r device gone; r end ok; exit 0; fi',
      ...EXISTING,
      ...ACCOUNT_MARK,
      'case "$O" in folder|own|list) ;; *) no bad-kind;; esac',
      `case "$P" in *${NOT_PROFILES}*|"") no bad-profile;; esac`,
      `case "$E" in ${NOT_UPPER}*|*${NOT_VARIABLE}*|"") no bad-variable;; esac`,
      `case "$X" in ${NOT_LOWER}*|*${NOT_PROFILE}*|"") no bad-program;; esac`,
      `case "$W" in *${NOT_PROFILES}*|"") no bad-words;; esac`,
      'S=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7); [ -n "$S" ] || S=${SHELL:-/bin/sh}',
      'T=; command -v timeout >/dev/null 2>&1 && T="timeout 60"',
      // `$` alone, so `$0` and `$@` expand in the login shell: the program and its words, plain words all.
      'v="$"',
      'lo() { case "${S##*/}" in bash|zsh|sh|dash|ksh|mksh|ash|yash) $T "$S" -ilc "exec ${v}0 ${v}@" "$X" "$@" </dev/null >/dev/null 2>&1;; *) if command -v "$X" >/dev/null 2>&1; then $T "$X" "$@" </dev/null >/dev/null 2>&1; else return 127; fi;; esac; }',
      'o=$IFS; IFS=,; set -- $W; IFS=$o',
      'B=$HOME/.aicc/accounts',
      'if [ "$O" = own ]; then unset "$E"; lo "$@"; r logout $?; r end ok; exit 0; fi',
      'if [ ! -e "$B" ] && [ ! -L "$B" ]; then [ "$O" = folder ] && r gone yes; r end ok; exit 0; fi',
      'pv "$B" || no accounts-folder-not-private',
      `if [ "$O" = folder ]; then case "$P" in ${NOT_LOWER_ALNUM}*|*${NOT_PROFILE}*) no bad-profile;; esac; [ -e "$B/$P" ] || [ -L "$B/$P" ] || { r gone yes; r end ok; exit 0; }; am "$B/$P" "$P" || aw "$B/$P" "$P" || { ao "$B/$P" "$P" && no account-folder-elsewhere; no account-folder-not-the-apps; }; fi`,
      'L=$(printf "%s" "$P" | tr "," " ")',
      `for P in $L; do case "$P" in ${NOT_LOWER_ALNUM}*|*${NOT_PROFILE}*|"") continue;; esac; Q=$B/$P; am "$Q" "$P" || aw "$Q" "$P" || continue; export "$E=$Q"; lo "$@"; r out "$P" $?`,
      ...DELETE_ACCOUNT_FOLDER,
      '[ -e "$Q" ] && no still-there',
      'r removed "$P"; done',
      `if [ "$O" = list ]; then for P in $(ls -A "$B"); do case "$P" in ${NOT_LOWER_ALNUM}*|*${NOT_PROFILE}*|"") continue;; esac; if am "$B/$P" "$P"; then r left "$P"; elif aw "$B/$P" "$P"; then r old "$P"; elif ao "$B/$P" "$P"; then r elsewhere "$P"; fi; done; fi`,
      'r end ok',
    ]),
  },
  /** 2.1.3-beta.21 (ADR-030 protocol change 6,
   *  docs/remote/helper-protocol.md section 4): the helper's one-shot run
   *  mode, through the launcher. After the hash line, `aicc-helper run
   *  --nonce <N> --timeout <T>` reads its request line and the program's
   *  input from standard input, as the app sent them; its standard output is
   *  the program's, then its result line, last (helper/src/run.rs). The
   *  program's path and folder are in the request, never on this command
   *  line: they are values the machine reported. */
  run: {
    values: [FOLDER, HASH, { name: 'run timeout', re: RUN_TIMEOUT_RE }],
    text: join([
      'N=$1; D=$2; I=$3; F=$4; H=$5; T=$6',
      ...CHECKS,
      `case "$T" in *${NOT_DIGIT}*|"") no bad-timeout;; esac`,
      ...LAUNCH,
      'exec "$P" run --nonce "$N" --timeout "$T"',
    ]),
  },
  /** 2.1.3-beta.21: the material of a review on the
   *  machine, read there by review-diff.ts's rules and printed as data
   *  (hex), written nowhere but the run's own folder in the device folder,
   *  `rv-<N>`, which goes when the script ends. Standard input: the project
   *  folder's absolute path on one line, then the mode (`working`, `range`
   *  or `paths`), then the range, or the named files one a line. The folder
   *  counts only when it is a real folder that is not the home folder or a
   *  folder above it (project-is-home). Writes nothing else. */
  reviewread: {
    values: [],
    text: join([
      'N=$1; D=$2; I=$3',
      ...CHECKS,
      ...EXISTING,
      ...OWN,
      HEX,
      'umask 077',
      `M=${REVIEW_READ_MAX}`,
      'o=$IFS',
      'IFS= read -r c || c=',
      'IFS= read -r k || k=',
      'w=; case "$c" in /*) w=$(cd "$c" 2>/dev/null && pwd -P) || w=;; esac',
      '[ -n "$w" ] || no no-project-folder',
      'ab "$w" "$h" && no project-is-home',
      'case "$k" in working|range|paths) ;; *) no bad-mode;; esac',
      'T=$A/rv-$N',
      'cl() { [ -d "$T" ] && rm -rf -- "${A:?}/rv-${N:?}"; }',
      'trap cl EXIT',
      'mkdir "$T" || no busy',
      // Each mode is a function of its own: the parts join with "; ", which
      // cannot follow a `then` or an `else`.
      `mp() { ${join(REVIEW_PATHS)}; }`,
      `mg() { ${join(REVIEW_GIT)}; }`,
      `mr() { ${join(REVIEW_RANGE)}; }`,
      `mw() { ${join(REVIEW_WORKING)}; }`,
      'case "$k" in paths) mp;; range) mg; mr;; *) mg; mw;; esac',
      'r end ok',
    ]),
  },
  /** 2.1.3-beta.21: one read a provider's CLI makes on
   *  the machine, in a FRESH, EMPTY config folder made for it in the device
   *  folder (`cli-<N>/home`, named to the CLI by its config variable `E`)
   *  and removed after it: the Codex package's model list read (`codex debug
   *  models --bundled`, as installed-codex-models.ts reads it here). The
   *  program `X` and its words `W` are the provider package's, plain words
   *  joined by commas. Through the user's login shell when that is of the sh
   *  family (its PATH, as a session's launch has it), within 15 s where
   *  `timeout` is there. What it prints after its marker line (`AICC-CLI
   *  <N>`, so what rc files print before it is told apart) goes back as hex,
   *  at most CLI_READ_MAX bytes. */
  cliread: {
    values: [{ name: 'program', re: CLI_WORD_RE }, { name: 'words', re: CLI_ARGS_RE }, { name: 'config variable', re: CONFIG_VAR_RE }],
    text: join([
      'N=$1; D=$2; I=$3; X=$4; W=$5; E=$6',
      ...CHECKS,
      ...EXISTING,
      HEX,
      'umask 077',
      `case "$X" in ${NOT_LOWER}*|*${NOT_PROFILE}*|"") no bad-program;; esac`,
      `case "$W" in *${NOT_PROFILES}*|"") no bad-words;; esac`,
      `case "$E" in ${NOT_UPPER}*|*${NOT_VARIABLE}*|"") no bad-variable;; esac`,
      'S=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7); [ -n "$S" ] || S=${SHELL:-/bin/sh}',
      'T=$A/cli-$N',
      'cl() { [ -d "$T" ] && rm -rf -- "${A:?}/cli-${N:?}"; }',
      'trap cl EXIT',
      'mkdir "$T" "$T/home" || no busy',
      'L=; command -v timeout >/dev/null 2>&1 && L="timeout 15"',
      'export "$E=$T/home"',
      'o=$IFS; IFS=,; set -- $W; IFS=$o',
      // `$` alone, so `$0` and `$@` expand in the login shell: the program and its words, plain words all.
      'v="$"',
      `{ case "\${S##*/}" in bash|zsh|sh|dash|ksh|mksh|ash|yash) $L "$S" -ilc "echo AICC-CLI $N; exec \${v}0 \${v}@" "$X" "$@" </dev/null 2>/dev/null;; *) echo "AICC-CLI $N"; command -v "$X" >/dev/null 2>&1 && $L "$X" "$@" </dev/null 2>/dev/null;; esac; } | head -c ${CLI_READ_MAX + 1} > "$T/out"`,
      'n=$(wc -c < "$T/out"); n=$((n+0))',
      `[ "$n" -le ${CLI_READ_MAX} ] || no too-large`,
      'r out "$(hx < "$T/out")"',
      'r end ok',
    ]),
  },
  /**
   * 2.1.3-beta.33: a Switch Account that carried a
   * conversation (sessions/carried-journals.ts), on a machine. Claude Code
   * goes on under a new id there, and a workflow resume looks only under
   * it: this copies `<F>/<O>/subagents/` under `<F>/<T>/subagents/` in the
   * projects folder of the CLI's own folder `R` in the home folder
   * (`~/.claude/projects`, which every account folder there links to), by
   * carried-journals.ts's rules:
   *  - `O` and `T` are conversation ids, and not the same one; `F` a plain
   *    project folder name that does not start with a dot; `R` a plain name;
   *  - nothing until `<F>/<T>.jsonl` is a file there (`carried waiting`);
   *  - a missing project, companion or `subagents/` folder copies nothing
   *    (`carried nothing`, with `why`);
   *  - each folder on the way, the project's included, is a real folder (no
   *    link); the destination's two are made when they are not there, and a
   *    link or a file holding either name is refused (`target-not-a-folder`),
   *    as is a folder that could not be made (`target-unwritable`);
   *  - `find`, which follows no link, names what is under `subagents/`; an
   *    entry is copied only when its path is plain names (no `.` or `..`,
   *    nothing a shell acts on), its source is a real folder or file (a link
   *    is skipped), and its destination's folder is reached through no link
   *    (`pwd -P` there is the path itself);
   *  - a file is written only when nothing holds its name there, a link
   *    included: its bytes go to a temporary name beside it (`<name>.aicc-<N>`,
   *    opened new under the shell's noclobber, `set -C`), which then gets the
   *    name by a hard link (`ln`, which never replaces one) and is removed. A
   *    file the new session wrote is kept, never replaced; an exec cut off
   *    mid-copy (its time, a dropped connection) leaves at most a temporary
   *    file, never a short one under the name, which a later exec would keep;
   *  - at most CARRY_MAX_ENTRIES entries and CARRY_MAX_BYTES bytes; past
   *    either it stops (`stopped`), keeping what it copied. The walk does not
   *    recurse (find lists it), so it has no depth bound of its own.
   * New folders and files are the user's own (umask 077). It answers what it
   * did: `carried copied`, with `files`, `kept`, `skipped` and `failed`.
   */
  journals: {
    values: [{ name: 'home config folder', re: PLAIN_NAME_RE }, { name: 'project folder', re: PROJECT_FOLDER_RE }, { name: 'carried conversation', re: CONVERSATION_ID_RE }, { name: 'new conversation', re: CONVERSATION_ID_RE }],
    text: join([
      'N=$1; D=$2; I=$3; R=$4; F=$5; O=$6; T=$7',
      ...CHECKS,
      ...EXISTING,
      'umask 077',
      'case "$R" in */*|.|..|"") no bad-home-folder;; esac',
      `case "$F" in .*|*${NOT_NAME}*|"") no bad-folder;; esac`,
      'for x in "$O" "$T"; do case "$x" in *' + NOT_CONVERSATION + '*|"") no bad-id;; esac; [ ${#x} -eq 36 ] || no bad-id; done',
      '[ "$(printf %s "$O" | tr ABCDEF abcdef)" != "$(printf %s "$T" | tr ABCDEF abcdef)" ] || no same-id',
      'k() { r carried nothing; r why "$1"; r end ok; exit 0; }',
      'J=$h/$R/projects',
      '[ -d "$J" ] || k no-projects-folder',
      'P=$(cd -- "$J" 2>/dev/null && pwd -P) || k no-projects-folder',
      'W=$P/$F',
      '[ -d "$W" ] && [ ! -L "$W" ] || k no-project-folder',
      '[ -f "$W/$T.jsonl" ] && [ ! -L "$W/$T.jsonl" ] || { r carried waiting; r end ok; exit 0; }',
      '[ -d "$W/$O" ] && [ ! -L "$W/$O" ] || k no-companion-folder',
      'S=$W/$O/subagents',
      '[ -d "$S" ] && [ ! -L "$S" ] || k no-subagents',
      'Z=$W/$T/subagents',
      'for x in "$W/$T" "$Z"; do if [ -e "$x" ] || [ -L "$x" ]; then [ -d "$x" ] && [ ! -L "$x" ] || no target-not-a-folder; else mkdir -- "$x" || no target-unwritable; fi; done',
      '[ "$(cd -- "$S" && pwd -P)" = "$S" ] && [ "$(cd -- "$Z" && pwd -P)" = "$Z" ] || no outside-projects',
      'cd -- "$S" || k unreadable',
      // No pattern in a listed name is expanded by the loop below.
      'set -f',
      'L=$(find . ! -name . 2>/dev/null | head -n ' + (CARRY_MAX_ENTRIES + 1) + ')',
      'cf=0; ck=0; cs=0; cx=0; ce=0; cb=0; st=',
      'for x in $L; do ce=$((ce+1)); [ $ce -le ' + CARRY_MAX_ENTRIES + ' ] || { st=entries; break; }; case "$x" in ./*) ;; *) cs=$((cs+1)); continue;; esac; y=${x#./}; case "/$y/" in */./*|*/../*|*//*) cs=$((cs+1)); continue;; esac; case "$y" in *' + NOT_PLAIN_PATH + '*|"") cs=$((cs+1)); continue;; esac; q=$Z/$y; e=${q%/*}; [ "$(cd -- "$e" 2>/dev/null && pwd -P)" = "$e" ] || { cs=$((cs+1)); continue; }; if [ -L "$x" ]; then cs=$((cs+1)); elif [ -d "$x" ]; then if [ -e "$q" ] || [ -L "$q" ]; then [ -d "$q" ] && [ ! -L "$q" ] || cs=$((cs+1)); else mkdir -- "$q" 2>/dev/null || cx=$((cx+1)); fi; elif [ -f "$x" ]; then if [ -e "$q" ] || [ -L "$q" ]; then ck=$((ck+1)); else z=$(wc -c < "$x" 2>/dev/null); z=$((z+0)); [ $((cb+z)) -le ' + CARRY_MAX_BYTES + ' ] || { st=bytes; break; }; u=$q.aicc-$N; if [ -e "$u" ] || [ -L "$u" ]; then cx=$((cx+1)); elif ( set -C; cat -- "$x" > "$u" ) 2>/dev/null && ln -- "$u" "$q" 2>/dev/null; then cf=$((cf+1)); cb=$((cb+z)); rm -f -- "$u"; else if [ -e "$q" ] || [ -L "$q" ]; then ck=$((ck+1)); else cx=$((cx+1)); fi; rm -f -- "$u"; fi; fi; else cs=$((cs+1)); fi; done',
      'r carried copied',
      'r files $cf',
      'r kept $ck',
      'r skipped $cs',
      'r failed $cx',
      'r stopped $st',
      'r end ok',
    ]),
  },
} satisfies Record<string, ScriptSpec>

export type ScriptName = keyof typeof SPECS

/** Every fixed script's name, from the one table (the tests' lists read it,
 *  so a script added there cannot be left out of them). */
export const SCRIPT_NAMES = Object.keys(SPECS) as ScriptName[]

/** A script's text holds no single quote, backslash or line end, and no `!` that csh and tcsh read as history (section 4, NEGATE). */
export function scriptTextProblem(text: string): string | null {
  if (/['\\\r\n]/.test(text)) return 'it holds a single quote, a backslash or a line end'
  if (/!(?![ =(])/.test(text)) return 'it holds a ! that csh and tcsh read as history'
  return null
}

for (const [name, spec] of Object.entries(SPECS)) {
  const why = scriptTextProblem(spec.text)
  if (why) throw new Error(`remote-helper script ${name}: ${why}`)
}

/** The script's text (for tests). */
export function scriptText(name: ScriptName): string {
  return SPECS[name].text
}

/** Whether `name`'s text goes on the exec's input, and not in its command (ScriptSpec.onInput). */
export function scriptOnInput(name: ScriptName): boolean {
  const spec: ScriptSpec = SPECS[name]
  return spec.onInput === true
}

/**
 * The command ssh runs for `name`: `/bin/sh -c '<script>' aicc <values>`, or,
 * for a script whose text goes on the input (scriptOnInput), `/bin/sh -s
 * <values>`. `values` are the nonce, the device id and the install id, then
 * the script's own. Throws, naming the value, when one breaks its pattern.
 */
export function scriptCommand(name: ScriptName, values: readonly string[]): string {
  const spec: ScriptSpec = SPECS[name]
  const all = [{ name: 'nonce', re: NONCE_RE }, { name: 'device id', re: DID_RE }, { name: 'install id', re: INSTALL_ID_RE }, ...spec.values]
  if (values.length !== all.length) throw new Error(`remote-helper script ${name} takes ${all.length} values, not ${values.length}`)
  values.forEach((v, i) => {
    if (typeof v !== 'string' || !all[i].re.test(v)) throw new Error(`remote-helper script ${name}: the ${all[i].name} is not one the session helper takes`)
  })
  return scriptOnInput(name) ? `/bin/sh -s ${values.join(' ')}` : `/bin/sh -c '${spec.text}' aicc ${values.join(' ')}`
}

/** A holder's label from an app session id: the id itself when it can be one,
 *  else a fixed word. */
export function holderLabel(appPtyId: string): string {
  return LABEL_RE.test(appPtyId) && APP_PTY_ID_RE.test(appPtyId) ? appPtyId : 'tab'
}
