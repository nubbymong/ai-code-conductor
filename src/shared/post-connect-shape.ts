/**
 * 2.1.3-beta.26 (planning #486; ADR-030 D8 and D14): whether a CLI tab's
 * saved post-connect command opens a shell or a session of its own: su,
 * sudo -i, ssh to another machine, a tmux or screen attach, a container's,
 * a pod's or a development environment's shell, or `exec` of any program.
 *
 * Through the session helper the command is a step before the CLI
 * (POST_CONNECT_CLI_WRAPPER): the CLI starts once the command ends, so after
 * such a command it would start only when the user leaves that shell, on
 * this machine, as this user. The usual SSH path types the CLI into the
 * shell the command opened instead. A tab whose command is read as opening
 * one keeps the usual path (remote-helper/route.ts, ROUTE_WHY.postCommandOpens), so such a
 * saved shape is not worse off with the switch on (D14). A Terminal only
 * tab's command is not read: its shell comes after the command either way
 * (D20).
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
/** A redirection word: `>`, `2>>`, `<`, `&>`, `>&2`, `2>&1`, `>|`, `<>`; with `$`, the operator alone (its target is the next word). */
const REDIRECTION = /^(\d+|&)?(>>?|<<?|<>|>&|<&|>\|)/
const REDIRECTION_ALONE = /^(\d+|&)?(>>?|<<?|<>|>&|<&|>\|)$/

/** The command's simple commands, each as its words. */
export function simpleCommands(text: string): string[][] {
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
    if (c === '\\') {
      if (i + 1 < text.length && text[i + 1] !== '\n') {
        word += text[i + 1]
        inWord = true
      }
      i++
    } else if (c === '\'') {
      const end = text.indexOf('\'', i + 1)
      const stop = end < 0 ? text.length : end
      word += text.slice(i + 1, stop)
      inWord = true
      i = stop
    } else if (c === '"') {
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
      inWord = true
      i = j
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endWord()
    } else if (c === '#' && !inWord) {
      const nl = text.indexOf('\n', i)
      if (nl < 0) break
      i = nl - 1
    } else if ((c === '&' || c === '|') && inWord && (word.endsWith('>') || word.endsWith('<'))) {
      // `2>&1`, `>&2`, `>|`: a redirection, not a list.
      word += c
    } else if (c === ';' || c === '&' || c === '|' || c === '\n' || c === '(' || c === ')' || c === '`') {
      endCommand()
    } else {
      word += c
      inWord = true
    }
  }
  endCommand()
  return out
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
export function opensShell(input: readonly string[]): boolean {
  const words = [...input]
  while (words.length > 0 && (RESERVED.has(words[0]) || ASSIGNMENT.test(words[0]))) words.shift()
  if (words.length === 0) return false
  const program = nameOf(words[0])
  const args = words.slice(1)
  const read = (o?: Options) => readOptions(args, o)
  switch (program) {
    case 'exec': {
      // `exec` of a program puts it in the wrapper's place: no CLI after it.
      // `exec` with redirections only (`exec 2>&1`) does not.
      for (let i = 0; i < args.length; i++) {
        const a = args[i]
        if (REDIRECTION.test(a)) {
          if (REDIRECTION_ALONE.test(a)) i++
        } else if (a === '-a') {
          i++
        } else if (!/^-[cl]+$/.test(a)) {
          return true
        }
      }
      return false
    }
    case 'command':
      return args[0] === '-v' || args[0] === '-V' ? false : opensShell(args[0] === '-p' ? args.slice(1) : args)
    case 'builtin':
    case 'nohup':
      return opensShell(args)
    case 'time':
      return opensShell(args[0] === '-p' ? args.slice(1) : args)
    case 'nice':
      return opensShell(runsNext(args, NICE))
    case 'env':
      return opensShell(runsNext(args.filter((a) => a !== '-'), ENV))
    case 'ssh-agent':
      return opensShell(runsNext(args, SSH_AGENT))
    case 'sudo':
    case 'doas': {
      const o = program === 'sudo' ? SUDO : DOAS
      const next = runsNext(args, o)
      if (next.length > 0) return opensShell(next)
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
  return simpleCommands(command).some(opensShell)
}

/**
 * 2.1.3-beta.26 (planning #488 review): whether a post-connect command calls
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
