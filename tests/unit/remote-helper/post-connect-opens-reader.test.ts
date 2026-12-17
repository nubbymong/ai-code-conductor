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
    'bash -l setup.sh',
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
    // scl enable <collections> bash: the shell word becomes the command as ONE word (scl takes a lone word as the command text and
    // runs it as written; it joins several by rules of its own that quote nothing: the 1.x line with bare spaces, 2.0.x with each
    // later word in double quotes, 20130529 to 20140815 with EVERY word after a `--` in double quotes, the first too), and the `--` the user
    // wrote goes: with it, those three joins change or never run the start, and with none the last word is the command in every version.
    ['scl enable rh-python38 bash', "scl enable rh-python38 'exec claude'"],
    ['scl enable devtoolset-9 rh-git218 zsh', "scl enable devtoolset-9 rh-git218 'exec claude'"],
    ['scl enable devtoolset-9 -- bash', "scl enable devtoolset-9 'exec claude'"],
    ['scl enable devtoolset-9 rh-git218  --   zsh', "scl enable devtoolset-9 rh-git218  'exec claude'"],
    ['cd /srv && scl enable devtoolset-9 -- sh # shell', "cd /srv && scl enable devtoolset-9 'exec claude' # shell"],
    // A plain bash, zsh or sh: its own -lc command.
    ['bash', "bash -lc 'exec claude'"],
    ['zsh', "zsh -lc 'exec claude'"],
    ['sh', "sh -lc 'exec claude'"],
    // -l and --login, the only argument: the rewrite is a login shell already, so the option is the command's -lc.
    ['bash -l', "bash -lc 'exec claude'"],
    ['bash --login', "bash -lc 'exec claude'"],
    ['zsh -l', "zsh -lc 'exec claude'"],
    ['zsh --login', "zsh -lc 'exec claude'"],
    ['sh -l', "sh -lc 'exec claude'"],
    ['cd /srv && bash --login # work shell', "cd /srv && bash -lc 'exec claude' # work shell"],
    ['cd /srv && bash', "cd /srv && bash -lc 'exec claude'"],
    ['APP_ENV=dev bash', "APP_ENV=dev bash -lc 'exec claude'"],
    // A list the shell always follows: a step it needs (`&&` after a command that is no test), or one it does not depend on (`;`, a newline).
    ['source .venv/bin/activate && bash', "source .venv/bin/activate && bash -lc 'exec claude'"],
    ['cd app && source .venv/bin/activate && bash', "cd app && source .venv/bin/activate && bash -lc 'exec claude'"],
    ['[ -f flake.nix ]; nix develop', "[ -f flake.nix ]; nix develop -c sh -c 'exec claude'"],
    ['test -f x\nbash', "test -f x\nbash -lc 'exec claude'"],
    ['a || b; bash', "a || b; bash -lc 'exec claude'"],
    ['a || b\nbash', "a || b\nbash -lc 'exec claude'"],
    ['cd x # works || not\nbash', "cd x # works || not\nbash -lc 'exec claude'"],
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

  // Not a test: what looks like one in the text but is not, so the shell is rewritten and the CLI starts. (The skip check fails closed on a test it
  // cannot read; it does not refuse what is plainly a step or a value.)
  it.each([
    ['an arithmetic EXPANSION is no test', 'echo $((1 + 2)) && bash', "echo $((1 + 2)) && bash -lc 'exec claude'"],
    ['a step with a substitution is no test', 'cd "$(dirname $0)" && bash', "cd \"$(dirname $0)\" && bash -lc 'exec claude'"],
    ['a ; inside a substitution ends no list that holds a test before it', '[ -f x ]; y=$(a; b) && bash', "[ -f x ]; y=$(a; b) && bash -lc 'exec claude'"],
    ['a ; after a brace group ends the list', '{ [ -f x ]; }; bash', "{ [ -f x ]; }; bash -lc 'exec claude'"],
    ['&& after cd and source with a redirection of their own', 'source .env &>/dev/null; cd app && bash', "source .env &>/dev/null; cd app && bash -lc 'exec claude'"],
    ['a lone & after a test ends the list', '[ -f x ] & cd app && bash', "[ -f x ] & cd app && bash -lc 'exec claude'"],
    ['a newline after a ; ends the list', '[ -f x ];\n nix develop', "[ -f x ];\n nix develop -c sh -c 'exec claude'"],
    ['a backslash and a newline after a ; ends the list', 'pgrep x; \\\n bash', "pgrep x; \\\n bash -lc 'exec claude'"],
    ['true always succeeds: no test', 'true && nix develop', "true && nix develop -c sh -c 'exec claude'"],
    ['a group with a redirection, then a ;, ends the list', '{ [ -f x ]; } 2>/dev/null; bash', "{ [ -f x ]; } 2>/dev/null; bash -lc 'exec claude'"],
    ['a group with a redirection holding a step that says why it failed', '{ cd /srv; } 2>/dev/null && bash', "{ cd /srv; } 2>/dev/null && bash -lc 'exec claude'"],
    ['time before a step is no test', 'time make && bash', "time make && bash -lc 'exec claude'"],
    ['env before a step is no test', 'env FOO=1 make && bash', "env FOO=1 make && bash -lc 'exec claude'"],
    ['builtin cd is the step cd', 'builtin cd app && bash', "builtin cd app && bash -lc 'exec claude'"],
    ['sudo before a step is no test', 'sudo make install && nix develop', "sudo make install && nix develop -c sh -c 'exec claude'"],
    ['an arithmetic expansion with brackets is no test', 'echo $(( (1 + 2) * 3 )) && bash', "echo $(( (1 + 2) * 3 )) && bash -lc 'exec claude'"],
    // Round 3 (the LEG39 PR 4 merge check, NIT): an expansion whose first bracket after the two is written against them is an expansion too.
    ['an arithmetic expansion that opens with a bracket is no test', 'echo $(((1+2)*3)) && bash', "echo $(((1+2)*3)) && bash -lc 'exec claude'"],
    ['an arithmetic expansion in an assignment is no test', 'n=$(((1+2)*3)) && bash', "n=$(((1+2)*3)) && bash -lc 'exec claude'"],
    ['a continued step line', 'cd /srv &&\n nix develop', "cd /srv &&\n nix develop -c sh -c 'exec claude'"],
  ])('%s: %s', (_why, command, want) => {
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
    ['bash with an option', 'bash --norc'],
    ['bash interactive', 'bash -i'],
    ['bash login and interactive', 'bash -il'],
    ['bash login with another option', 'bash -l -x'],
    ['zsh with an option', 'zsh -f'],
    ['nix shell', 'nix shell nixpkgs#hello'],
    ['hatch shell', 'hatch shell'],
    ['poetry shell with an option', 'poetry shell --no-ansi'],
    ['poetry with an option before shell', 'poetry -q shell'],
    ['pipenv shell with an option', 'pipenv shell --fancy'],
    ['toolbox', 'toolbox enter'],
    ['distrobox', 'distrobox enter dev'],
    ['scl with an option among its collections', 'scl enable a -x bash'],
    // A shell the command may skip: after `||`, or after a test with `&&`, the CLI would not start, and nothing would say why.
    ['after ||', 'true || bash'],
    ['after a failing step with ||', 'source .venv/bin/activate || bash'],
    ['after || further back', 'a || b && bash'],
    ['after a [ test', '[ -f flake.nix ] && nix develop'],
    ['after a [[ test', '[[ -d x ]] && cd x && bash'],
    ['after test', 'test -f x && bash'],
    ['after command -v', 'command -v nix && nix develop'],
    ['after a negated test', '! [ -f x ] && bash'],
    ['after which', 'which nix && nix develop'],
    // The same tests with the text the pieces are split at inside them: a redirection (`&>`, `&>>`, `|&`), a substitution, a backquote,
    // an arithmetic test, a group, a pipeline.
    ['command -v with &>', 'command -v nix &>/dev/null && nix develop'],
    ['which with &> and a space', 'which nix &> /dev/null && nix develop'],
    ['[ test with &>', '[ -f flake.nix ] &>/dev/null && nix develop'],
    ['command -v with &>>', 'command -v nix &>>log && nix develop'],
    ['command -v with >/dev/null 2>&1', 'command -v nix >/dev/null 2>&1 && nix develop'],
    ['a substitution inside [', '[ $(uname) = Linux ] && bash'],
    ['a backquote inside test', 'test `hostname` = a && nix develop'],
    ['a substitution with a ; inside [[', '[[ $(a; b) = x ]] && bash'],
    ['a group inside [[', '[[ ( -f x ) ]] && bash'],
    ['an arithmetic test', '(( x > 1 )) && bash'],
    ['an arithmetic test after a step', 'cd /srv && (( n > 1 )) && bash'],
    ['a test in a subshell', '( [ -f x ] ) && bash'],
    ['a test in a brace group', '{ [ -f x ]; } && bash'],
    // A group whose closing brace carries a redirection (the brace shares its piece with it): the `;` inside the group is still no end of the list.
    ['a command -v in a brace group with a redirection', '{ command -v nix; } >/dev/null 2>&1 && nix develop'],
    ['a [ test in a brace group with 2>', '{ [ -f x ]; } 2>/dev/null && bash'],
    ['a [ test, || and a [ test in a brace group with 2>', '{ [ -f a ] || [ -f b ]; } 2>/dev/null && bash'],
    ['a test in a brace group with a redirection and a space', '{ test -f x; } > /dev/null && bash'],
    ['a test in a group after a step', 'cd /srv && { [ -f x ]; } 2>/dev/null && bash'],
    // Round 3 (the LEG39 PR 4 merge check, MINOR): the closing brace with its redirection written right against it, and a redirection written
    // BEFORE the test (it is a word of its own, then its target, then the program). Each was read as no test, so the CLI would not have started.
    ['a [ test in a brace group, the redirection against the brace', '{ [ -f x ]; }>/dev/null && bash'],
    ['a command -v in a brace group, two redirections against the brace', '{ command -v nix; }>/dev/null 2>&1 && nix develop'],
    ['a redirection before command -v', '>/dev/null 2>&1 command -v nix && nix develop'],
    ['a redirection before a [ test', '2>/dev/null [ -f x ] && bash'],
    ['a redirection and its target apart, before grep -q', '2> /dev/null grep -q a b && bash'],
    // The two rarer forms of the same (the LEG39 PR 5 merge recheck, NIT): a here-string with its word apart, and a named descriptor, each before a test.
    ['a here-string with its word apart, before grep -q', '<<< a grep -q a && bash'],
    ['a here-string with its word apart, before a [ test', '<<< a [ -f x ] && bash'],
    ['a named descriptor, before a [ test', '{fd}>/dev/null [ -f x ] && bash'],
    ['a named descriptor and its target apart, before grep -q', '{fd}> /dev/null grep -q a b && bash'],
    ['a named descriptor with an input redirection, before command -v', '{fd}</dev/null command -v nix && nix develop'],
    // A test behind a program that runs another (the reader looks past them for a shell): time, env, builtin, sudo, nice, nohup, doas.
    ['time before a test', 'time [ -f x ] && bash'],
    ['env before a test', 'env test -f x && bash'],
    ['env with an assignment and an option before a test', 'env -u X FOO=1 test -f x && bash'],
    ['builtin before a test', 'builtin test -f x && bash'],
    ['sudo before a test', 'sudo test -f /x && bash'],
    ['sudo with an option before a test', 'sudo -n [ -f /x ] && nix develop'],
    ['nice before a test', 'nice -n 5 grep -q a b && bash'],
    ['nohup before a test', 'nohup test -f x && bash'],
    ['doas before a test', 'doas test -f /x && bash'],
    ['two of them before a test', 'time sudo env FOO=1 test -f /x && bash'],
    // An arithmetic test whose first word is a bracket: more opening brackets after the two that open it.
    ['an arithmetic test that opens with a bracket', '(( (x) > 1 )) && bash'],
    ['an arithmetic test that opens with two brackets', '(( ((x)) > 1 )) && bash'],
    ['an arithmetic test with brackets after a step', 'cd /srv && (( (n + 1) > 2 )) && nix develop'],
    ['a test through a pipe', 'command -v nix | grep -q . && nix develop'],
    ['a test with |&', 'command -v nix |& cat && nix develop'],
    ['a test, a step and || before', 'a || b && c && bash'],
    ['a test, then a step with &&', '[ -f x ] && cd y && bash'],
    // A line that goes on: a newline right after && or || (or a backslash before it) does not end the list, so the test before it still decides.
    ['a test, && and a newline', '[ -f x ] &&\n nix develop'],
    ['a test, && and two newlines and a comment', '[ -f x ] &&\n\n# the shell\n nix develop'],
    ['a test, a backslash and a newline before &&', '[ -f x ] \\\n && nix develop'],
    ['a test, && and a backslash and a newline', 'test -d x &&\\\nbash'],
    ['|| and a newline', 'true ||\n bash'],
    ['|| and a backslash and a newline', 'source env || \\\n bash'],
    // The other programs that fail with no word: a pattern that is not found, a process or a key that is not there.
    ['grep -q', 'grep -q ubuntu /etc/os-release && bash'],
    ['egrep and a redirection', 'egrep -q "a|b" /etc/os-release &>/dev/null && nix develop'],
    ['pgrep', 'pgrep -x sshd >/dev/null && zsh'],
    ['getent', 'getent passwd app >/dev/null && nix develop'],
    ['cmp -s', 'cmp -s a b && bash'],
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

describe('the reading takes time in proportion to the command (no backtracking on a run of comment marks)', () => {
  // The first pattern read what follows the shell as (blank | `;` | comment)*, which can split a run of # in 2^n ways: 24 marks took 90 ms
  // and each one more doubled it. A divider of 40 marks after the shell, before a bracket, would have held the main process for an hour.
  it('a long run of # after the shell, with something that is not blank after it, is read at once', () => {
    const t0 = performance.now()
    expect(read('(bash ' + '#'.repeat(28) + '\n)')).toBe('refused')
    expect(read('bash ' + '#'.repeat(28) + '\n)')).toBe('refused')
    expect(performance.now() - t0).toBeLessThan(200)
  })

  // Round 3 (the merge check, NIT): the arithmetic-test pattern was tried at every `((` of a run of brackets and read to the end of the run each time.
  it('a long run of opening brackets before a step of the list is read at once', () => {
    const t0 = performance.now()
    // The text before the step ends in a long run of brackets and then something that is not a bracket or a blank: the old pattern began at
    // every `((` of the run and read to its end each time (8000 brackets: 36 ms, 80000: 3.5 s); the new one begins at the first only.
    read('('.repeat(40000) + ' z; y && bash')
    read('$' + '('.repeat(40000) + ' z && y && bash')
    expect(performance.now() - t0).toBeLessThan(300)
  })

  it('a comment that runs to the end of the text after the shell is still blank', () => {
    expect(read('bash ' + '#'.repeat(500))).toBe("bash -lc 'exec claude' " + '#'.repeat(500))
    expect(read('bash # one\n# two\n;\n')).toBe("bash -lc 'exec claude' # one\n# two\n;\n")
  })
})
