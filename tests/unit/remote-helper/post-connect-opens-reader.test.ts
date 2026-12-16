/**
 * 2.1.3-beta.39 (lane LEG39, PR 4): a post-connect command that opens a shell
 * of its own, as the one reader says it (src/shared/post-connect-shape.ts
 * postCommandOpensRewrite). Through the session helper the CLI would start only
 * after that shell ends, so the CLI is made the shell's own command instead:
 * a CLOSED table of same-user environment shells is rewritten to take it, and
 * any other command that opens a shell (another user, another machine, a
 * session of its own, a shell this table does not know) is refused.
 *
 * The rewrite is of the TEXT: the user's own words stay as they typed them
 * (quotes, `$HOME`, comments), the CLI's start is appended to the opening
 * command or takes the place of one word of it. The reading is of the last
 * simple command only: a shell opened earlier in the command, or anything
 * after it that is not blank, a `;` or a comment, is refused.
 *
 * Mutants this must catch: `su - app` or `ssh inner` read into the table; a
 * shell that is not the last command rewritten (the rest of the command would
 * run after the CLI's shell, or never); a command with a redirection or a
 * pipe rewritten (the CLI's output would go to it); a program by another name
 * (`env nix develop`, `/usr/bin/bash`, `exec nix develop`) rewritten; the
 * CLI's start put into the text unquoted.
 */
import { describe, it, expect } from 'vitest'
import { postCommandOpensRewrite } from '../../../src/shared/post-connect-shape'

const START = 'exec claude'

/** The command as rewritten for the start `START`, or the kind it read as. */
function read(command: string): string {
  const r = postCommandOpensRewrite(command)
  return r.kind === 'table' ? r.rewrite(START) : r.kind
}

describe('a command that opens no shell is a step, as before', () => {
  it.each([
    'cd /srv/app && export APP_ENV=dev',
    'source .venv/bin/activate',
    'bash setup.sh',
    'bash -c "echo hi"',
    'nix develop -c true',
    'nix-shell --run true',
    'poetry run pytest',
    'tmux new-session -d -s build',
    'ssh -f -N -L 8080:localhost:80 host',
    '',
    '   ',
  ])('%s', (command) => {
    expect(read(command)).toBe('step')
  })
})

describe('the closed table: the CLI becomes the opened shell\'s own command', () => {
  it.each([
    // nix develop takes the command after -c, with the program and its arguments as separate words.
    ['nix develop', "nix develop -c sh -c 'exec claude'"],
    ['cd ~/proj && nix develop', "cd ~/proj && nix develop -c sh -c 'exec claude'"],
    ['nix develop .#dev --impure', "nix develop .#dev --impure -c sh -c 'exec claude'"],
    // nix-shell takes one string after --run.
    ['nix-shell', "nix-shell --run 'exec claude'"],
    ['cd ~/proj; nix-shell -p git nodejs\n', "cd ~/proj; nix-shell -p git nodejs --run 'exec claude'\n"],
    // poetry shell and pipenv shell: the word `shell` becomes `run` and the command.
    ['poetry shell', "poetry run sh -c 'exec claude'"],
    ['cd app; poetry shell;', "cd app; poetry run sh -c 'exec claude';"],
    ['pipenv shell', "pipenv run sh -c 'exec claude'"],
    ['cd app && pipenv shell', "cd app && pipenv run sh -c 'exec claude'"],
    // scl enable <collections> bash: the shell word becomes `-- sh -c <command>`, or `sh -c <command>` after a `--` the user wrote.
    ['scl enable rh-python38 bash', "scl enable rh-python38 -- sh -c 'exec claude'"],
    ['scl enable devtoolset-9 rh-git218 zsh', "scl enable devtoolset-9 rh-git218 -- sh -c 'exec claude'"],
    ['scl enable devtoolset-9 -- bash', "scl enable devtoolset-9 -- sh -c 'exec claude'"],
    // A plain bash, zsh or sh: its own -lc command.
    ['bash', "bash -lc 'exec claude'"],
    ['zsh', "zsh -lc 'exec claude'"],
    ['sh', "sh -lc 'exec claude'"],
    ['cd /srv && bash', "cd /srv && bash -lc 'exec claude'"],
    ['APP_ENV=dev bash', "APP_ENV=dev bash -lc 'exec claude'"],
    // What follows the command, a `;`, blanks and a comment, stays as it was.
    ['cd /srv && bash # work shell', "cd /srv && bash -lc 'exec claude' # work shell"],
    ['bash ;', "bash -lc 'exec claude' ;"],
    ['# set up\ncd /srv\nnix develop\n', "# set up\ncd /srv\nnix develop -c sh -c 'exec claude'\n"],
    // The user's own words are kept as typed: expansion, quotes and a path with a space.
    ['cd "$HOME/my proj" && nix develop', "cd \"$HOME/my proj\" && nix develop -c sh -c 'exec claude'"],
    ["cd '/srv/it s' && nix-shell shell.nix", "cd '/srv/it s' && nix-shell shell.nix --run 'exec claude'"],
  ])('%s', (command, want) => {
    expect(read(command)).toBe(want)
  })

  it('the CLI\'s start is one single-quoted word, whatever it holds (a quote, a dollar, a newline, a backslash)', () => {
    const start = "cd -- '/srv/it'\\''s' || exit 1; exec 'claude' 'a\"b' '$HOME *' 'x\ny' '\\'"
    const r = postCommandOpensRewrite('nix develop')
    expect(r.kind === 'table' ? r.rewrite(start) : r.kind).toBe(`nix develop -c sh -c '${start.replace(/'/g, "'\\''")}'`)
  })

  it('says which tool it read', () => {
    const tool = (c: string): string => {
      const r = postCommandOpensRewrite(c)
      return r.kind === 'table' ? r.tool : r.kind
    }
    expect(tool('nix develop')).toBe('nix develop')
    expect(tool('nix-shell')).toBe('nix-shell')
    expect(tool('poetry shell')).toBe('poetry shell')
    expect(tool('pipenv shell')).toBe('pipenv shell')
    expect(tool('scl enable a bash')).toBe('scl enable')
    expect(tool('bash')).toBe('bash')
    expect(tool('zsh')).toBe('zsh')
    expect(tool('sh')).toBe('sh')
  })
})

describe('any other command that opens a shell is refused', () => {
  it.each([
    // Another user, another machine, a session of its own.
    ['su', 'su - app'],
    ['sudo -i', 'sudo -i'],
    ['sudo as another user', 'sudo -u app -i'],
    ['sudo of a shell', 'sudo bash'],
    ['sudo of nix develop (it is root\'s)', 'sudo nix develop'],
    ['ssh', 'ssh inner'],
    ['ssh after a cd', 'cd /srv && ssh -t jump ssh inner'],
    ['tmux attach', 'tmux attach -t main'],
    ['screen', 'screen -r main'],
    ['a docker shell', 'docker exec -it dev bash'],
    ['kubectl', 'kubectl exec -it pod-0 -- bash'],
    ['exec of a shell', 'exec zsh'],
    // A table shell reached another way than by its own name.
    ['exec of nix develop', 'exec nix develop'],
    ['command nix develop', 'command nix develop'],
    ['env nix develop', 'env FOO=1 nix develop'],
    ['time bash', 'time bash'],
    ['bash by its path', '/usr/bin/bash'],
    ['nohup', 'nohup bash'],
    // A shell outside the table.
    ['dash', 'dash'],
    ['fish', 'fish'],
    ['the user\'s own shell', '$SHELL -l'],
    ['bash with an option', 'bash --login'],
    ['bash interactive', 'bash -i'],
    ['nix shell', 'nix shell nixpkgs#hello'],
    ['hatch shell', 'hatch shell'],
    ['poetry shell with an option', 'poetry shell --no-ansi'],
    ['poetry with an option before shell', 'poetry -q shell'],
    ['pipenv shell with an option', 'pipenv shell --fancy'],
    ['toolbox', 'toolbox enter'],
    ['distrobox', 'distrobox enter dev'],
    ['scl with an option among its collections', 'scl enable a -x bash'],
    // Not the last thing the command does.
    ['a shell and then more', 'nix develop; echo done'],
    ['a shell and then a shell', 'nix develop && nix-shell'],
    ['a shell in an if', 'if [ -d x ]; then nix develop; fi'],
    ['a shell in a loop', 'for d in a b; do bash; done'],
    ['two shells', 'bash; bash'],
    // The CLI would be run with the shell's own redirections, in the background or through a pipe.
    ['a backgrounded shell', 'nix develop &'],
    ['a pipe', 'nix develop | tee log'],
    ['an output redirection', 'nix develop > log'],
    ['an error redirection', 'nix develop 2>/dev/null'],
    ['fed by a pipe', 'echo x | bash'],
  ])('%s: %s', (_why, command) => {
    expect(read(command)).toBe('refused')
  })
})
