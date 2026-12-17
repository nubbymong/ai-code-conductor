/**
 * 2.1.3-beta.26 (ADR-030 D8 and D14): whether a CLI tab's
 * saved post-connect command opens a shell or a session of its own: su,
 * sudo -i, ssh to another machine, a tmux or screen attach, a container's,
 * a pod's or a development environment's shell, or `exec` of any program.
 *
 * Through the session helper the command is a step before the CLI
 * (POST_CONNECT_CLI_WRAPPER): the CLI starts once the command ends, so after
 * such a command it would start only when the user leaves that shell, on
 * this machine, as this user. The old SSH path typed the CLI into the shell
 * the command opened instead. From 2.1.3-beta.39 (lane LEG39, PR 4) a shell
 * of a closed table is given the CLI as its own command
 * (postCommandOpensRewrite below), and a command that opens any other starts
 * nothing: the tab says Opens a shell (remote-helper/route.ts,
 * ROUTE_WHY.postCommandOpens). A Terminal only tab's command is not read: its
 * shell comes after the command either way (D20).
 *
 * A reading of the text, not a shell: it splits the command into simple
 * commands at unquoted `;`, `&`, `|`, newlines, brackets and backquotes,
 * takes each one's words (quotes and backslashes honoured, nothing
 * expanded), looks past assignments, reserved words and the programs that
 * run another (`command`, `env`, `nice`, `nohup`, `time`, sudo, doas,
 * ssh-agent), and knows the usual ways in by their program and words, their
 * options read as getopt reads them. A program it does not know is a step;
 * a way in it does not know keeps the known issue (app-knowledge.ts) and its
 * workaround.
 */

const RESERVED = new Set(['if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', '!', '{', '}'])
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'yash', 'fish', 'tcsh', 'csh', 'nu', 'xonsh', 'elvish', '$SHELL', '${SHELL}'])
/** A redirection word: `>`, `2>>`, `<`, `<<<`, `&>`, `>&2`, `2>&1`, `>|`, `<>`, and with a named descriptor in front (`{fd}>`); with `$`, the
 *  operator alone (its target is the next word). 2.1.3-beta.39, lane LEG39, PR 5: `<<<` and `{name}` are read too, so `<<< a grep -q a && bash`
 *  and `{fd}>/dev/null [ -f x ] && bash` are a test behind a redirection (refused). */
const REDIRECTION = /^(\d+|&|\{[A-Za-z_]\w*\})?(>>?|<{1,3}|<>|>&|<&|>\|)/
const REDIRECTION_ALONE = /^(\d+|&|\{[A-Za-z_]\w*\})?(>>?|<{1,3}|<>|>&|<&|>\|)$/
/** What the `exec` case skips: only a redirection with a digit or `&` in front, as before `{name}` and `<<<` were read. `exec {fd}>log`
 *  and `exec <<< a` run no program in bash, zsh and ksh93, but dash looks for a program named `{fd}` or stops on the here-string, and
 *  the shell ends with no state from the app, so they stay refused, the here-string joined to its word (`exec <<<a`, `exec 3<<<a`)
 *  as well: `<<` with a third `<` after it is no `<<` (2.1.3-beta.39, lane LEG39, PR 5 merge recheck). */
const EXEC_REDIRECTION = /^(\d+|&)?(>>?|<<?(?!<)|<>|>&|<&|>\|)/
const EXEC_REDIRECTION_ALONE = /^(\d+|&)?(>>?|<<?|<>|>&|<&|>\|)$/

/** A word of a simple command, with where it stands in the text (2.1.3-beta.39, lane LEG39, PR 4): `start` is the index of its
 *  first character (a quote or backslash that opens it too), `end` the index after its last. */
export interface ScannedWord {
  readonly text: string
  readonly start: number
  readonly end: number
}

/** The command's simple commands, each as its words with their places in the text. */
function scanCommands(text: string): ScannedWord[][] {
  const out: ScannedWord[][] = []
  let words: ScannedWord[] = []
  let word = ''
  let inWord = false
  let from = 0
  const begin = (at: number): void => {
    if (!inWord) from = at
    inWord = true
  }
  const endWord = (at: number): void => {
    if (inWord) words.push({ text: word, start: from, end: at })
    word = ''
    inWord = false
  }
  const endCommand = (at: number): void => {
    endWord(at)
    if (words.length > 0) out.push(words)
    words = []
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') {
      if (i + 1 < text.length && text[i + 1] !== '\n') {
        begin(i)
        word += text[i + 1]
      }
      i++
    } else if (c === '\'') {
      begin(i)
      const end = text.indexOf('\'', i + 1)
      const stop = end < 0 ? text.length : end
      word += text.slice(i + 1, stop)
      i = stop
    } else if (c === '"') {
      begin(i)
      let j = i + 1
      while (j < text.length && text[j] !== '"') {
        if (text[j] === '\\' && j + 1 < text.length) {
          word += text[j + 1]
          j += 2
        } else {
          word += text[j]
          j++
        }
      }
      i = j
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endWord(i)
    } else if (c === '#' && !inWord) {
      const nl = text.indexOf('\n', i)
      if (nl < 0) break
      i = nl - 1
    } else if ((c === '&' || c === '|') && inWord && (word.endsWith('>') || word.endsWith('<'))) {
      // `2>&1`, `>&2`, `>|`: a redirection, not a list.
      word += c
    } else if (c === ';' || c === '&' || c === '|' || c === '\n' || c === '(' || c === ')' || c === '`') {
      endCommand(i)
    } else {
      begin(i)
      word += c
    }
  }
  endCommand(text.length)
  return out
}

/** The command's simple commands, each as its words. */
export function simpleCommands(text: string): string[][] {
  return scanCommands(text).map((words) => words.map((w) => w.text))
}

/** A program's name, without its folder. */
const nameOf = (word: string): string => word.slice(word.lastIndexOf('/') + 1)

/** How a program's options read (getopt): the short options that take a
 *  value (the rest of their word, or the next word) and the long ones that
 *  take the next word (unless written `--name=value`). */
interface Options {
  readonly short?: string
  readonly long?: readonly string[]
}

/** The words that are not options, and the short option letters set, read
 *  as getopt reads them (an option after the first word that is not one too,
 *  as GNU getopt does, unless `stopAtFirst`). */
function readOptions(args: readonly string[], o: Options = {}, stopAtFirst = false): { positional: string[]; letters: Set<string>; long: Set<string> } {
  const positional: string[] = []
  const letters = new Set<string>()
  const long = new Set<string>()
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') {
      positional.push(...args.slice(i + 1))
      break
    }
    if (a.startsWith('--')) {
      const name = a.includes('=') ? a.slice(0, a.indexOf('=')) : a
      long.add(name)
      if (!a.includes('=') && o.long?.includes(a)) i++
      continue
    }
    if (a.startsWith('-') && a.length > 1) {
      for (let k = 1; k < a.length; k++) {
        letters.add(a[k])
        if (o.short?.includes(a[k])) {
          if (k === a.length - 1) i++
          break
        }
      }
      continue
    }
    if (stopAtFirst) {
      positional.push(...args.slice(i))
      break
    }
    positional.push(a)
  }
  return { positional, letters, long }
}

/** The program a program that runs another runs (sudo, doas, env, nice,
 *  time, ssh-agent): the words after its options and assignments. */
function runsNext(args: readonly string[], o: Options): string[] {
  const rest = readOptions(args, o, true).positional
  let i = 0
  while (i < rest.length && ASSIGNMENT.test(rest[i])) i++
  return rest.slice(i)
}

/** Whether a remote or inner command, given as words that may each hold a
 *  whole command line (`ssh host 'cd x && bash'`), opens a shell. */
const innerOpens = (words: readonly string[]): boolean => words.length > 0 && postCommandOpensShell(words.join(' '))

const SUDO: Options = { short: 'ughpCDrtTUR', long: ['--user', '--group', '--host', '--prompt', '--close-from', '--chdir', '--role', '--type', '--command-timeout', '--other-user', '--chroot'] }
const DOAS: Options = { short: 'uC' }
const ENV: Options = { short: 'uCS', long: ['--unset', '--chdir', '--split-string'] }
const NICE: Options = { short: 'n', long: ['--adjustment'] }
const SSH_AGENT: Options = { short: 'aEPtO' }
const SSH: Options = { short: 'BbcDEeFIiJLlmOoPpQRSWw' }
const SHELL: Options = { short: 'oO', long: ['--rcfile', '--init-file'] }
const TMUX: Options = { short: 'LSfTc' }
const TMUX_NEW: Options = { short: 'cFfnstxyeE' }
const DOCKER: Options = { short: 'Hcl', long: ['--host', '--context', '--config', '--log-level', '--tlscacert', '--tlscert', '--tlskey', '--url', '--connection', '--remote'] }
const COMPOSE: Options = { short: 'fp', long: ['--file', '--project-name', '--project-directory', '--env-file', '--profile', '--ansi', '--progress', '--parallel'] }
const DOCKER_RUN: Options ={ short: 'eupvwlhmcaw', long: ['--name', '--user', '--env', '--publish', '--volume', '--workdir', '--network', '--entrypoint', '--label', '--hostname', '--memory', '--env-file', '--mount', '--platform', '--cpus', '--add-host', '--device'] }
const KUBECTL: Options = { short: 'nsc', long: ['--namespace', '--context', '--kubeconfig', '--server', '--cluster', '--user', '--container'] }

/** Whether one simple command (its words) opens a shell or a session of its own. */
export function opensShell(input: readonly string[], windows = false): boolean {
  const words = [...input]
  while (words.length > 0 && (RESERVED.has(words[0]) || ASSIGNMENT.test(words[0]))) words.shift()
  if (words.length === 0) return false
  // 2.1.3-beta.30 (lane L6's second fix round, review MAJOR F5(b)): on a
  // Windows machine whose ssh shell is Git Bash (`windows`), a program by
  // its Windows name (`bash.exe` is bash, `SUDO` is sudo), and cmd.exe,
  // PowerShell and WSL as windowsOpensShell reads them, with their words as
  // Git Bash passes them on (gitBashWord). Every program this reads past
  // (`command`, `env`, sudo and the rest) is read the same way.
  const program = windows ? windowsNameOf(words[0]) : nameOf(words[0])
  const args = words.slice(1)
  if (windows && GIT_BASH_WINDOWS_WAYS_IN.has(program)) return windowsOpensShell([program, ...args.map(gitBashWord)])
  const read = (o?: Options) => readOptions(args, o)
  switch (program) {
    case 'exec': {
      // `exec` of a program puts it in the wrapper's place: no CLI after it.
      // `exec` with redirections only (`exec 2>&1`) does not. A named descriptor or a here-string
      // after it (`exec {fd}>log`, `exec <<< a`) is not skipped: dash runs neither (EXEC_REDIRECTION).
      for (let i = 0; i < args.length; i++) {
        const a = args[i]
        if (EXEC_REDIRECTION.test(a)) {
          if (EXEC_REDIRECTION_ALONE.test(a)) i++
        } else if (a === '-a') {
          i++
        } else if (!/^-[cl]+$/.test(a)) {
          return true
        }
      }
      return false
    }
    case 'command':
      return args[0] === '-v' || args[0] === '-V' ? false : opensShell(args[0] === '-p' ? args.slice(1) : args, windows)
    case 'builtin':
    case 'nohup':
      return opensShell(args, windows)
    case 'time':
      return opensShell(args[0] === '-p' ? args.slice(1) : args, windows)
    case 'nice':
      return opensShell(runsNext(args, NICE), windows)
    case 'env':
      return opensShell(runsNext(args.filter((a) => a !== '-'), ENV), windows)
    case 'ssh-agent':
      return opensShell(runsNext(args, SSH_AGENT), windows)
    case 'sudo':
    case 'doas': {
      const o = program === 'sudo' ? SUDO : DOAS
      const next = runsNext(args, o)
      if (next.length > 0) return opensShell(next, windows)
      // No program: a login or plain shell with -i or -s (sudo -v, sudo -k: none).
      const { letters, long } = readOptions(args, o)
      return letters.has('i') || letters.has('s') || long.has('--login') || long.has('--shell')
    }
    case 'su': {
      const { letters, long } = read({ short: 'cgGsw', long: ['--command', '--session-command', '--group', '--supp-group', '--shell', '--whitelist-environment'] })
      return !letters.has('c') && !long.has('--command') && !long.has('--session-command')
    }
    case 'sg':
      return read().positional.length === 1 && !args.includes('-c')
    case 'newgrp':
    case 'login':
      return true
    case 'ssh':
    case 'autossh':
    case 'mosh': {
      const { positional: rest, letters } = readOptions(args, SSH, true)
      // -f: it goes to the background once signed in (a tunnel): a step.
      if (letters.has('f')) return false
      // A host alone is a session there; a host and a program is that
      // program there, a session when it is one (`ssh -t jump ssh inner`).
      const remote = rest[1] === '--' ? rest.slice(2) : rest.slice(1)
      return rest.length > 0 && (remote.length === 0 || innerOpens(remote))
    }
    case 'telnet':
      return read().positional.length > 0
    case 'tmux':
    case 'byobu': {
      const rest = readOptions(args, TMUX, true).positional
      const command = rest[0]
      if (command === undefined) return true
      if (['a', 'at', 'att', 'atta', 'attac', 'attach', 'attach-session'].includes(command)) return true
      if (command.length >= 3 && 'new-session'.startsWith(command)) return !readOptions(rest.slice(1), TMUX_NEW).letters.has('d')
      return false
    }
    case 'screen': {
      const { letters, long } = read({ short: 'acefhlpsSTX' })
      if (letters.has('X') || letters.has('Q') || letters.has('v') || long.has('--version') || args.some((a) => a === '-ls' || a === '-list' || a === '-wipe')) return false
      return !((letters.has('d') || letters.has('D')) && letters.has('m'))
    }
    case 'docker':
    case 'podman':
    case 'nerdctl':
    case 'docker-compose': {
      const head = program === 'docker-compose' ? ['compose', ...args] : readOptions(args, DOCKER, true).positional
      const compose = head[0] === 'compose'
      const rest = compose ? readOptions(head.slice(1), COMPOSE, true).positional : head
      const command = rest[0]
      const after = rest.slice(1)
      if (command === 'attach') return true
      if (command === 'exec' || command === 'run') {
        const { letters, long } = readOptions(after, DOCKER_RUN, true)
        if (letters.has('d') || long.has('--detach')) return false
        // compose gives exec and run a terminal unless told not to; docker, with -i and -t.
        if (compose) return !letters.has('T') && !long.has('--no-TTY') && !long.has('--no-tty')
        return (letters.has('i') || long.has('--interactive')) && (letters.has('t') || long.has('--tty'))
      }
      if (command === 'start') {
        const { letters, long } = readOptions(after, {}, true)
        return (letters.has('a') || long.has('--attach')) && (letters.has('i') || long.has('--interactive'))
      }
      return false
    }
    case 'kubectl':
    case 'oc': {
      const rest = read(KUBECTL).positional
      if (!['exec', 'run', 'attach', 'debug'].includes(rest[0] ?? '')) return false
      const { letters, long } = read(KUBECTL)
      return (letters.has('i') || long.has('--stdin')) && (letters.has('t') || long.has('--tty'))
    }
    case 'lxc':
    case 'incus': {
      const rest = read().positional
      if (rest[0] === 'shell' || rest[0] === 'console') return true
      // exec <instance> [--] <command>
      return rest[0] === 'exec' && (rest.length <= 2 || innerOpens(rest.slice(2)))
    }
    case 'nix': {
      const { positional, letters, long } = read()
      return (positional[0] === 'develop' || positional[0] === 'shell') && !letters.has('c') && !long.has('--command')
    }
    case 'nix-shell': {
      const { long } = read()
      return !long.has('--run') && !long.has('--command')
    }
    case 'poetry':
    case 'pipenv':
    case 'hatch':
      return read().positional[0] === 'shell'
    case 'toolbox': {
      const rest = readOptions(args, { short: 'cdr', long: ['--container', '--distro', '--release'] }).positional
      return rest[0] === 'enter' || (rest[0] === 'run' && innerOpens(rest.slice(1)))
    }
    case 'distrobox':
    case 'distrobox-enter': {
      if (program === 'distrobox' && readOptions(args, { short: 'n', long: ['--name'] }).positional[0] !== 'enter') return false
      // enter [name] [-- command]: its shell unless a command is given.
      const tail = args.includes('--') ? args.slice(args.indexOf('--') + 1) : []
      return tail.length === 0 || innerOpens(tail)
    }
    case 'machinectl': {
      const rest = read().positional
      return (rest[0] === 'shell' || rest[0] === 'login') && (rest.length <= 2 || innerOpens(rest.slice(2)))
    }
    case 'chroot': {
      const rest = readOptions(args, { long: ['--userspec', '--groups'] }, true).positional
      return rest.length <= 1 || innerOpens(rest.slice(1))
    }
    case 'scl': {
      const rest = read().positional
      return rest[0] === 'enable' && rest.length >= 3 && innerOpens(rest.slice(rest.length - 1))
    }
    case 'script': {
      const { letters, long } = read({ short: 'cEIOBTm', long: ['--command', '--echo', '--log-in', '--log-out', '--log-io', '--log-timing', '--logging-format'] })
      return !letters.has('c') && !long.has('--command')
    }
    case 'vagrant': {
      const { positional, letters, long } = read()
      return positional[0] === 'ssh' && !letters.has('c') && !long.has('--command')
    }
    case 'systemd-run': {
      const { letters, long } = read()
      return letters.has('S') || long.has('--shell')
    }
    default: {
      if (!SHELLS.has(program) && !SHELLS.has(words[0])) return false
      // A shell with no script and no -c reads the terminal: a shell opened.
      const { positional, letters, long } = readOptions(args, SHELL)
      return positional.length === 0 && !letters.has('c') && !long.has('--command')
    }
  }
}

/** Whether the post-connect command, any of its simple commands, opens a shell or a session of its own. */
export function postCommandOpensShell(command: string): boolean {
  // Never `.some(opensShell)`: its index would be read as `windows`.
  return simpleCommands(command).some((c) => opensShell(c))
}

/**
 * 2.1.3-beta.39 (lane LEG39, PR 4): what the session helper does with a CLI
 * tab's post-connect command that may open a shell of its own. Through the
 * helper the CLI starts after the command ends, so a shell the command opens
 * would hold it back until the user leaves that shell; the usual SSH path
 * typed the CLI into the shell instead. Now the CLI is made that shell's own
 * command, for a closed table of environment shells that run as the same
 * user on the same machine (nix develop, nix-shell, poetry shell, pipenv
 * shell, scl enable <collections> bash, and a plain bash, zsh or sh, alone or
 * with -l or --login), and a command that opens any other shell is refused:
 *
 * - `step`: no simple command of it opens a shell (what runs before the CLI).
 * - `table`: its last simple command is one of the table's, called by that
 *   name with the words the table knows, and nothing but blanks, a `;` or a
 *   comment follows it, and it is not one the command may skip (after a `||`,
 *   or after a test with `&&`). `rewrite(start)` is the command with `start`
 *   (the text that changes folder, sets the launch's variables and starts the
 *   CLI, a shell text) made the opened shell's own command: appended to the
 *   command (`-c sh -c`, `--run`, `-lc`) or in place of a word of it (`shell`
 *   becomes `run sh -c`, a `-l` becomes `-lc`, the last word of scl's becomes
 *   `start` alone), with `start` in single quotes. The user's other words stay
 *   as typed.
 * - `refused`: it opens a shell the table does not know (another user,
 *   another machine, a session of its own such as a tmux attach, a shell it
 *   has no way to give a command to), reaches a table shell by other words
 *   (`env`, `exec`, `sudo`, a path), opens it other than as its last
 *   command, may be skipped, or puts a redirection, a pipe or a background
 *   mark on it, where the CLI would take them over.
 *
 * A reading of the text, as the readers above are. A Windows machine's
 * commands are never read by it: every one that opens a shell there is refused.
 */
export type PostCommandOpens =
  | { readonly kind: 'step' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'table'; readonly tool: OpensTool; readonly rewrite: (start: string) => string }

/** The table's shells, as the tool the user's command calls. */
export type OpensTool = 'nix develop' | 'nix-shell' | 'poetry shell' | 'pipenv shell' | 'scl enable' | 'bash' | 'zsh' | 'sh'

const OPENS_STEP: PostCommandOpens = { kind: 'step' }
const OPENS_REFUSED: PostCommandOpens = { kind: 'refused' }
/**
 * Whether only blanks, `;` and comments (a `#` to the end of its line) follow: what may come after the last word of a command that is
 * rewritten. One pass: the first pattern for this, `(?:[\s;]|#[^\n]*)*`, split a run of `#` in 2^n ways when something else came after it,
 * so a divider of 40 marks held the main process for an hour.
 */
function nothingAfter(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '#') {
      const nl = text.indexOf('\n', i)
      if (nl < 0) return true
      i = nl
    } else if (c !== ';' && !/\s/.test(c)) {
      return false
    }
  }
  return true
}

/**
 * The programs whose failure is a test: a list `<test> && <shell>` that ends before the shell with no output and no error. The shell
 * builtins and `test`, and the few programs whose status says "not found" and nothing else (`grep -q`, `pgrep`, `getent`, `cmp -s`).
 * A program that says why it failed (`cd`, `source`, `git`, `make`) is not one.
 */
const TEST_PROGRAMS = new Set(['[', '[[', 'test', 'command', 'type', 'which', 'hash', 'false', 'grep', 'egrep', 'fgrep', 'pgrep', 'pidof', 'getent', 'cmp'])

/**
 * The program a simple command runs, for the test check: past the reserved words and assignments, and past a redirection written before
 * it (`>/dev/null 2>&1 command -v nix`, `2> /dev/null grep -q a b`: the redirection word, and its target when it stands apart), and past
 * the programs that run another (`time`, `builtin`, `nohup`, `nice`, `env`, `ssh-agent`, `sudo`, `doas`), their options read as opensShell
 * reads them, so `time [ -f x ]`, `env test -f x`, `builtin test -f x` and `sudo test -f /x` are the tests they run. A wrapper with nothing
 * after it is the program.
 */
function programRun(words: readonly string[]): string {
  let rest = [...words]
  for (;;) {
    let p = 0
    while (p < rest.length - 1) {
      if (RESERVED.has(rest[p]) || ASSIGNMENT.test(rest[p])) p++
      else if (REDIRECTION.test(rest[p])) p += REDIRECTION_ALONE.test(rest[p]) ? 2 : 1
      else break
    }
    rest = rest.slice(Math.min(p, rest.length - 1))
    const name = nameOf(rest[0])
    const args = rest.slice(1)
    let next: string[]
    switch (name) {
      case 'builtin':
      case 'nohup':
        next = args
        break
      case 'time':
        next = args[0] === '-p' ? args.slice(1) : args
        break
      case 'nice':
        next = runsNext(args, NICE)
        break
      case 'env':
        next = runsNext(args.filter((a) => a !== '-'), ENV)
        break
      case 'ssh-agent':
        next = runsNext(args, SSH_AGENT)
        break
      case 'sudo':
        next = runsNext(args, SUDO)
        break
      case 'doas':
        next = runsNext(args, DOAS)
        break
      default:
        return name
    }
    if (next.length === 0) return name
    rest = next
  }
}

/**
 * Whether the command's last simple command (the shell) may be skipped: it follows a `||`, or a `&&` after a test (`[ -f flake.nix ]`,
 * `command -v nix`, `[[ -f x ]]`, `(( n > 1 ))`), anywhere back along its list (up to a `;`, a newline that ends a line or a lone `&`). Skipped, the shell never
 * opens, the CLI never starts, and the tab ends with the test's status and nothing on screen. A `&&` after a step that says why it failed
 * (`cd`, `source`) is not one.
 *
 * The walk is over the pieces scanCommands made, which also splits at `(`, `)`, backquotes and `|`, so a test that holds a substitution
 * (`[ $(uname) = Linux ]`, `test \`hostname\` = a`) or a redirection (`command -v nix &>/dev/null`) is several pieces. It fails closed:
 * - the gaps between pieces are read right to left with their brackets counted (`( )` and `{ }`), so a `;` or a newline INSIDE a
 *   substitution or a group that was walked past does not end the list, and only one at the list's own level does; a group's closing brace
 *   counts whenever it starts its piece, whether or not a redirection follows it (`}` alone, or `}` and then `<` or `>`: `{ ...; } >/dev/null 2>&1`,
 *   `{ ...; }>/dev/null 2>&1`), so each is read as the group it is;
 * - `&>` and `&>>` (the next piece starts with the `>` right after the `&`) and `|&` are redirections and pipes, not the end of a list;
 * - a newline that goes on is not the end of a list: one right after `&&` or `||` (blanks and comments between), or after a backslash;
 * - every piece back along the list, whatever it is split from, is looked at for a test program (`[`, `test`, `command`...), past the programs
 *   that run another (`time [ -f x ]`, `env test -f x`, `builtin test -f x`, `sudo test -f /x`: programRun) and past a redirection written before
 *   the program (`2>/dev/null [ -f x ]`), or for `((` and any opening brackets that follow it, which opens an arithmetic test (not `$((`, an
 *   expansion, whatever bracket follows its two: `$(((1+2)*3))`), once a `&&` lies between it and the shell.
 */
function mayBeSkipped(command: string, commands: readonly ScannedWord[][], at: number): boolean {
  /** Whether the newline at `k` of the gap goes on with the same list: a backslash before it, or an `&&` or `||` (or a pipe) before it past blanks. */
  const continues = (gap: string, k: number): boolean => {
    let j = k - 1
    if (gap[j] === '\r') j--
    if (gap[j] === '\\') return true
    while (j >= 0 && /\s/.test(gap[j])) j--
    return j >= 0 && (gap[j] === '&' || gap[j] === '|')
  }
  const gapBefore = (i: number): string => command.slice(i === 0 ? 0 : commands[i - 1][commands[i - 1].length - 1].end, commands[i][0].start).replace(/#[^\n]*/g, '')
  let chain = false
  let depth = 0
  for (let i = at; i > 0; i--) {
    const gap = gapBefore(i)
    // What stands right after the gap, for `&>`: the next piece's own first character when the gap ends the text before it.
    const after = (k: number): string | undefined => (k === gap.length - 1 ? command[commands[i][0].start] : gap[k + 1])
    for (let k = gap.length - 1; k >= 0; k--) {
      const c = gap[k]
      if (c === ')') depth++
      else if (c === '(') depth--
      else if (c === '|' && gap[k - 1] === '|') return true
      else if (c === '&' && gap[k - 1] === '&') {
        chain = true
        k--
      } else if (c === '&') {
        // `&>` and `&>>` are a redirection, `|&` a pipe: neither ends the list.
        if (after(k) !== '>' && gap[k - 1] !== '|' && depth <= 0) return false
      } else if (c === ';' && depth <= 0) return false
      else if (c === '\n' && depth <= 0 && !continues(gap, k)) return false
    }
    const before = commands[i - 1]
    // A `{ ...; }` group is the status of its last command, as a `( ... )` one is: the `;` inside it is not the end of the list either. The
    // closing brace starts its piece, with or without a redirection after it (`{ ...; } >/dev/null 2>&1`, and `{ ...; }>/dev/null` with the
    // redirection against the brace: its first word is `}` and then `<` or `>`; `}2>x` is no brace, a word of its own).
    if (/^\}(?:[<>]|$)/.test(before[0].text)) depth++
    else if (before[0].text === '{') depth--
    if (!chain) continue
    // `((` opens an arithmetic test, whatever opening brackets follow it (`(( (x) > 1 ))`: the piece after them starts past them). Not when a `$` or
    // another `(` stands right before it: `$((` and the brackets after it are an expansion (`$(((1+2)*3))`), and a run of brackets is tried from its
    // first only, so a long one is read once, not from each of its brackets.
    if (TEST_PROGRAMS.has(programRun(before.map((w) => w.text))) || /(?<![$(])\(\([\s(]*$/.test(command.slice(0, before[0].start))) return true
  }
  return false
}
/** The shells scl enable takes as its last word. */
const SCL_SHELLS = new Set(['bash', 'sh', 'zsh'])
/** A text as one word in single quotes (a quote in it written `'\''`). */
const singleQuoted = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`

export function postCommandOpensRewrite(command: string): PostCommandOpens {
  const commands = scanCommands(command)
  const opening = commands.flatMap((words, i) => (opensShell(words.map((w) => w.text)) ? [i] : []))
  if (opening.length === 0) return OPENS_STEP
  // One shell, the last command's: what follows it is the CLI's now.
  if (opening.length !== 1 || opening[0] !== commands.length - 1) return OPENS_REFUSED
  const words = commands[commands.length - 1]
  const last = words[words.length - 1]
  if (!nothingAfter(command.slice(last.end))) return OPENS_REFUSED
  const before = command.slice(0, words[0].start).trimEnd()
  // Fed by a pipe (`a | bash`), or skipped by a `||` or a test before it: the CLI would start with the shell's input taken, or not at all.
  if (before.endsWith('|') || mayBeSkipped(command, commands, commands.length - 1)) return OPENS_REFUSED
  // The program: past the reserved words and assignments the reader looks past.
  let p = 0
  while (p < words.length && (RESERVED.has(words[p].text) || ASSIGNMENT.test(words[p].text))) p++
  if (words.slice(p).some((w) => REDIRECTION.test(w.text))) return OPENS_REFUSED
  const program = words[p].text
  const args = words.slice(p + 1).map((w) => w.text)
  /** The command with `added` after its last word. */
  const append = (tool: OpensTool, added: string): PostCommandOpens => ({ kind: 'table', tool, rewrite: (start) => `${command.slice(0, last.end)} ${added} ${singleQuoted(start)}${command.slice(last.end)}` })
  /** The command with `added` and the start in place of the word `at` (the start alone where `added` is empty). */
  const replace = (tool: OpensTool, at: ScannedWord, added: string): PostCommandOpens => ({ kind: 'table', tool, rewrite: (start) => `${command.slice(0, at.start)}${added === '' ? '' : added + ' '}${singleQuoted(start)}${command.slice(at.end)}` })
  switch (program) {
    case 'nix':
      return args[0] === 'develop' ? append('nix develop', '-c sh -c') : OPENS_REFUSED
    case 'nix-shell':
      return append('nix-shell', '--run')
    case 'poetry':
    case 'pipenv':
      return args.length === 1 && args[0] === 'shell' ? replace(program === 'poetry' ? 'poetry shell' : 'pipenv shell', words[p + 1], 'run sh -c') : OPENS_REFUSED
    case 'scl': {
      // enable <collections> [--] <shell>: the collections are plain names, the shell its last word.
      const shell = args[args.length - 1]
      const dashed = args[args.length - 2] === '--'
      const collections = args.slice(1, dashed ? -2 : -1)
      if (args[0] !== 'enable' || !SCL_SHELLS.has(shell) || collections.length === 0 || collections.some((c) => c.startsWith('-'))) return OPENS_REFUSED
      // The start is ONE word, in the shell's place, and the user's `--` goes: scl runs a lone word as the command text, as written, with no
      // `--` (the last argument is the command: scl-utils args.c extract_command, every version read), and joins the words after a `--` by rules
      // that quote nothing or quote every word, the first as well (the 1.x line: bare spaces; 20130529 to 20140815, RHEL 7's package: each word in
      // double quotes, the first too, so the whole start became one command name; 2.0.x: the first bare, each later one in double quotes), which
      // would split the start, change its dollar signs and quotes, or never run it. Both spellings become `scl enable <collections> '<start>'`.
      const dash = dashed ? words[words.length - 2] : undefined
      return replace('scl enable', dash ? { text: last.text, start: dash.start, end: last.end } : last, '')
    }
    case 'bash':
    case 'zsh':
    case 'sh':
      if (args.length === 0) return append(program, '-lc')
      // -l or --login alone: the rewrite is a login shell already (-lc), so the option is that.
      return args.length === 1 && (args[0] === '-l' || args[0] === '--login') ? replace(program, words[p + 1], '-lc') : OPENS_REFUSED
    default:
      return OPENS_REFUSED
  }
}

/**
 * 2.1.3-beta.39 (lane LEG39, PR 4, with PR 2): postCommandOpensRewrite for the kind of login shell the command runs in
 * (remote-helper/route.ts postConnectShell). The rewrite is sh text (the command is read as sh reads it, the start is sh text in single
 * quotes), so it is carried only where an sh runs the command: a login shell of the sh family, and any other login shell outside it that is
 * not fish or csh, whose command the machine's own sh runs (PR 2). Fish and the csh family (csh, tcsh) read the command as their own text, with
 * quoting of their own (fish reads a backslash inside single quotes, csh a `!` and a newline), and have no wrapper that hands the CLI to a
 * shell the command opens: a shell of the table is `refused` there, as any other the table does not take is, never started wrongly. A
 * command that opens no shell is `step` for every kind, and `refused` stays `refused`.
 */
export type OpensLogin = 'sh' | 'fish' | 'csh' | 'other'

export function postCommandOpensOn(command: string, login: OpensLogin): PostCommandOpens {
  const read = postCommandOpensRewrite(command)
  return read.kind === 'table' && (login === 'fish' || login === 'csh') ? OPENS_REFUSED : read
}

/**
 * 2.1.3-beta.26: whether a post-connect command calls
 * `sudo` by that name, as one of its own simple commands: one whose first
 * word, past assignments and reserved words (`if`, `then`, `do`, `!`, `{`
 * and the like), is `sudo`, quotes and backslashes removed. That is the only
 * sudo the post-connect wrappers' `sudo` function answers through the
 * session helper with a config's saved sudo password
 * (remote-helper/session.ts SUDO_STEP): a sudo inside a script the command
 * runs, one called by its folder (`/usr/bin/sudo`), and one another program
 * runs (`env`, `exec`, `command`, `xargs`, `nohup`, `time`, a `sh -c` text)
 * are not it. A reading of the text, not a shell, as postCommandOpensShell's.
 */
export function callsSudoByName(command: string): boolean {
  return simpleCommands(command).some((input) => {
    let i = 0
    while (i < input.length && (RESERVED.has(input[i]) || ASSIGNMENT.test(input[i]))) i++
    return input[i] === 'sudo'
  })
}

/**
 * 2.1.3-beta.30 (plan C7, step L6.5): the shells of a Windows
 * machine that run a post-connect command through the session helper, its
 * ssh shell (remote-helper/route.ts postConnectShell). Lane L6's second fix
 * round (review MAJOR F5(b)): PowerShell 7 and Git Bash too, on a machine
 * whose record keeps that shell's program.
 */
export type WindowsPostConnectShell = 'cmd' | 'powershell' | 'pwsh' | 'git-bash'

/** Lane L6's second fix round (review MAJOR F5(b)): the Windows programs Git
 *  Bash runs that the sh reader does not know and windowsOpensShell does. */
const GIT_BASH_WINDOWS_WAYS_IN = new Set(['cmd', 'powershell', 'pwsh', 'wsl'])

/** Lane L6's second fix round (review MAJOR F5(b)): a word as Git Bash
 *  passes it to a Windows program (MSYS's conversion of a word that looks
 *  like a folder; Git for Windows' own `cmd //c`): `//x` reaches it as `/x`,
 *  and any other word that starts with one `/` as a folder (`C:/...`), never
 *  as an option, so `cmd /c dir` there opens cmd.exe. */
const gitBashWord = (word: string): string => (word.startsWith('//') ? word.slice(1) : word.startsWith('/') ? `C:${word}` : word)

/**
 * 2.1.3-beta.30 (plan C7, step L6.5): a post-connect command's simple
 * commands as cmd.exe or Windows PowerShell reads its text, each as its
 * words. It splits at unquoted `&`, `|`, `;`, line ends and brackets (and
 * braces, for PowerShell); groups words by double quotes, and by single
 * quotes for PowerShell; takes `^` (cmd.exe, outside quotes) or a backtick
 * (PowerShell, outside single quotes) as the escape, and never a backslash,
 * so a path such as `C:\tools\x.exe` stays whole. A word cmd.exe starts with
 * `@` (an echo-off mark) is read without it. A reading of the text, not a
 * shell, as simpleCommands is.
 */
export function windowsSimpleCommands(text: string, shell: Exclude<WindowsPostConnectShell, 'git-bash'>): string[][] {
  // Lane L6's second fix round (review MAJOR F5(b)): PowerShell 7 reads it as Windows PowerShell does.
  const ps = shell !== 'cmd'
  const out: string[][] = []
  let words: string[] = []
  let word = ''
  let inWord = false
  const endWord = (): void => {
    if (inWord) words.push(word)
    word = ''
    inWord = false
  }
  const endCommand = (): void => {
    endWord()
    if (words.length > 0) out.push(words)
    words = []
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if ((c === '^' && !ps) || (c === '`' && ps)) {
      if (i + 1 < text.length && text[i + 1] !== '\n' && text[i + 1] !== '\r') {
        word += text[i + 1]
        inWord = true
      }
      i++
    } else if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') {
        if (ps && text[j] === '`' && j + 1 < text.length) {
          word += text[j + 1]
          j += 2
        } else {
          word += text[j]
          j++
        }
      }
      inWord = true
      i = j
    } else if (c === '\'' && ps) {
      const end = text.indexOf('\'', i + 1)
      const stop = end < 0 ? text.length : end
      word += text.slice(i + 1, stop)
      inWord = true
      i = stop
    } else if (c === ' ' || c === '\t' || (c === ',' && !ps)) {
      endWord()
    } else if (c === '&' || c === '|' || c === ';' || c === '\n' || c === '\r' || c === '(' || c === ')' || (ps && (c === '{' || c === '}'))) {
      endCommand()
    } else if (c === '@' && !ps && !inWord && words.length === 0) {
      // cmd.exe's echo-off mark before a command.
    } else {
      word += c
      inWord = true
    }
  }
  endCommand()
  return out
}

/** A Windows program's name as cmd.exe and PowerShell find it: its base
 *  name (after the last `\` or `/`), lower case, `.exe` dropped. */
const windowsNameOf = (word: string): string => word.slice(Math.max(word.lastIndexOf('\\'), word.lastIndexOf('/')) + 1).toLowerCase().replace(/\.exe$/, '')

/** PowerShell's parameters (Windows PowerShell 5.1 and PowerShell 7) that
 *  take the next word, each with the fewest letters either accepts for it
 *  (the fewer where the two differ: `-in` is 5.1's -InputFormat), and their
 *  short names. Lane L6's fix round (review MINOR): every shortened form, not
 *  only the ones listed before (`-inp` was read as a script). */
const POWERSHELL_VALUED: ReadonlyArray<readonly [string, number]> = [
  ['executionpolicy', 2], ['ep', 2], ['windowstyle', 1], ['inputformat', 2], ['if', 2], ['outputformat', 1], ['of', 2],
  ['psconsolefile', 3], ['version', 1], ['configurationname', 6], ['configurationfile', 17], ['workingdirectory', 2], ['wd', 2],
  ['settingsfile', 8], ['custompipename', 3], ['encodedarguments', 8], ['ea', 2],
]
/** Whether `name` (a parameter without its `-`, `--` or `/`) is `full` or a
 *  prefix of it at least `min` letters long, as PowerShell accepts one. */
const powershellParam = (name: string, full: string, min: number): boolean => name.length >= min && full.startsWith(name)
/** `-NoExit` in any form PowerShell takes. */
const powershellNoExit = (word: string): boolean => {
  const m = /^(?:--?|\/)([A-Za-z]+)(?::.*)?$/.exec(word)
  return !!m && powershellParam(m[1].toLowerCase(), 'noexit', 3)
}

/** Whether a `powershell` or `pwsh` command opens a shell: one with
 *  `-NoExit` before what it runs, or with no `-Command`, `-File` or
 *  `-EncodedCommand` and no script or command as a word of its own. A word
 *  read as a parameter's value that is itself `-NoExit` (5.1 and 7 read some
 *  short forms apart) reads as `-NoExit`. */
function powershellOpens(args: readonly string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    const m = /^(?:--?|\/)([A-Za-z]+)(?::.*)?$/.exec(a)
    // Its first word that is not a parameter: a script or a command it runs
    // and ends with (what follows is that script's or command's own).
    if (!m) return false
    const name = m[1].toLowerCase()
    if (powershellParam(name, 'noexit', 3)) return true
    if (powershellParam(name, 'command', 1) || powershellParam(name, 'file', 1) || name === 'ec' || powershellParam(name, 'encodedcommand', 1)) return false
    if (POWERSHELL_VALUED.some(([full, min]) => powershellParam(name, full, min)) && !a.includes(':')) {
      if (i + 1 < args.length && powershellNoExit(args[i + 1])) return true
      i++
    }
  }
  return true
}

/** wsl's options that run nothing in a distribution (a list, an install,
 *  a shutdown and the like): a step. */
const WSL_STEPS = /^(?:-l|-s|-t|-v|--list|--install|--shutdown|--status|--update|--version|--help|--set-default|--set-default-version|--set-version|--terminate|--export|--import|--import-in-place|--unregister|--mount|--unmount|--manage|--debug-shell|--uninstall)$/i
/** wsl's options that take the next word. */
const WSL_VALUED = /^(?:-d|-u|--distribution|--distribution-id|--user|--cd|--shell-type)$/i

/** Whether a `wsl` command opens a shell: its distribution's shell, unless
 *  it runs a command there (`-e`, `--exec`, `--`, or words after its
 *  options), read as the sh reader reads one, or does no more than manage
 *  WSL (WSL_STEPS). */
function wslOpens(args: readonly string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (WSL_STEPS.test(a)) return false
    if (a === '-e' || a.toLowerCase() === '--exec') return args.length > i + 1 && opensShell(args.slice(i + 1))
    if (a === '--') return args.length === i + 1 || postCommandOpensShell(args.slice(i + 1).join(' '))
    if (WSL_VALUED.test(a)) {
      i++
      continue
    }
    // `~`: its shell in the home folder there.
    if (a.startsWith('-') || (a === '~' && i === 0)) continue
    return postCommandOpensShell(args.slice(i).join(' '))
  }
  return true
}

/**
 * 2.1.3-beta.30 (plan C7, step L6.5): whether one simple command, as cmd.exe
 * or PowerShell reads it (windowsSimpleCommands), opens a shell or a session
 * of its own: `cmd` without `/c` (so `cmd /k` too; with `/c`, what it runs),
 * `powershell` or `pwsh` without `-Command`, `-File` or `-EncodedCommand`
 * (or with `-NoExit`), `wsl` with no command, and, by its name, every way in
 * the sh reader knows (opensShell): `bash` or `sh` with no command, `ssh`
 * with no command, the container and tmux ways in. A program is known by
 * its base name, case ignored, `.exe` dropped, so a full path with
 * backslashes, quoted or not, is read as its program. Lane L6's fix round
 * (review MINOR): cmd.exe's `/c` glued to its command (`cmd /cpwsh`), and a
 * command after it in double quotes (`cmd /c "pwsh -NoExit"`, one word
 * here), which cmd.exe reads again as a line; and PowerShell's interactive
 * remote session (`Enter-PSSession`, `etsn`).
 */
export function windowsOpensShell(input: readonly string[]): boolean {
  if (input.length === 0) return false
  const program = windowsNameOf(input[0])
  const args = input.slice(1)
  switch (program) {
    case 'cmd': {
      const run = args.findIndex((a) => /^\/[cCkKrR]/.test(a))
      if (run < 0) return true
      if (/^\/[kK]/.test(args[run])) return true
      const glued = args[run].slice(2)
      const rest = [...(glued !== '' ? [glued] : []), ...args.slice(run + 1)]
      if (rest.length === 0) return false
      return windowsOpensShell(rest) || (/\s/.test(rest[0]) && windowsCommandOpensShell(rest[0], 'cmd'))
    }
    case 'enter-pssession':
    case 'etsn':
      return true
    case 'powershell':
    case 'pwsh':
      return powershellOpens(args)
    case 'wsl':
      return wslOpens(args)
    default:
      // A Windows name in the sh reader's terms: `bash.exe` is bash.
      return opensShell([program, ...args])
  }
}

/** 2.1.3-beta.30 (plan C7, step L6.5): whether a post-connect command that
 *  `shell` runs on a Windows machine, any of its simple commands, opens a
 *  shell or a session of its own (windowsOpensShell). Lane L6's second fix
 *  round (review MAJOR F5(b)): PowerShell 7's read as Windows PowerShell's;
 *  Git Bash's by the sh reader (simpleCommands, opensShell) with the Windows
 *  programs' names. */
export function windowsCommandOpensShell(command: string, shell: WindowsPostConnectShell): boolean {
  if (shell === 'git-bash') return simpleCommands(command).some((c) => opensShell(c, true))
  return windowsSimpleCommands(command, shell).some(windowsOpensShell)
}

/**
 * 2.1.3-beta.30 (plan C7, step L6.5): whether a post-connect command, as
 * cmd.exe reads its line, would take with it what the session helper puts
 * after it on that line (remote-helper/session.ts windowsCmdCliLine): the
 * CLI's start. cmd.exe reads `rem` and a `:` label to the line's end, `if`
 * and `for` take what follows into their own command, a double quote left
 * open quotes the rest, an unclosed bracket groups it, a `)` closing nothing
 * ends the line, a line end ends it, and a line ending in `&`, `|` or `^`
 * joins the next part to it. Lane L6's fix round (review MINOR): so does a
 * line cmd.exe refuses whole ("& was unexpected at this time.", run on a
 * Windows PC's cmd.exe), which starts nothing after it: an empty command
 * before an `&` or `|` (`cd x & & y`, a leading `&`), and a `<` or `>` with
 * no file after it (`echo hi >`); `>&1` names a stream, not a file. A
 * reading of the text, as the readers above are.
 */
export function cmdCommandTakesTheLine(command: string): boolean {
  let depth = 0
  let quoted = false
  let start = true
  let word = ''
  // Whether the command since the last `&` or `|` holds anything, and
  // whether an `&` or `|` waits for a command after it.
  let content = false
  let pending = false
  const first = (w: string): boolean => /^(?:rem|if|for)$/i.test(w) || w.startsWith(':')
  const hold = (): void => {
    content = true
    pending = false
  }
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (quoted) {
      if (c === '"') quoted = false
      continue
    }
    if (c === '^') {
      if (i + 1 >= command.length) return true
      i++
      if (start) word += command[i]
      hold()
      continue
    }
    if (c === '"') {
      quoted = true
      if (start && first(word)) return true
      start = false
      hold()
      continue
    }
    if (c === '\n' || c === '\r') return true
    if (c === '<' || c === '>') {
      if (start && word !== '') {
        if (first(word)) return true
        start = false
      }
      let j = i + 1
      if (c === '>' && command[j] === '>') j++
      // `>&1`, `<&0`: a stream by its number.
      if (command[j] === '&' && /[0-9]/.test(command[j + 1] ?? '')) {
        i = j + 1
        hold()
        continue
      }
      while (command[j] === ' ' || command[j] === '\t') j++
      if (j >= command.length || '&|<>)'.includes(command[j])) return true
      i = j - 1
      hold()
      continue
    }
    if (c === '&' || c === '|') {
      if (start && first(word)) return true
      if (!content) return true
      if (command[i + 1] === c) i++
      start = true
      word = ''
      content = false
      pending = true
      continue
    }
    if (c === '(' || c === ')') {
      if (start && first(word)) return true
      if (c === '(') depth++
      if (c === ')' && --depth < 0) return true
      start = true
      word = ''
      continue
    }
    if (c === ' ' || c === '\t' || c === ',' || c === ';' || c === '=' || (c === '@' && start && word === '')) {
      if (start && word !== '') {
        if (first(word)) return true
        start = false
      }
      continue
    }
    if (start) word += c
    hold()
  }
  if (quoted || depth !== 0) return true
  if (start && first(word)) return true
  return pending
}
