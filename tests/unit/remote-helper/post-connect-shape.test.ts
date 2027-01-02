/**
 * 2.1.3-beta.26 (ADR-030 D8 and D14): which post-connect
 * commands of a CLI tab are read as opening a shell or a session of its own
 * (src/shared/post-connect-shape.ts). Such a tab keeps the usual
 * SSH path, which starts the CLI inside that shell; through the session
 * helper the CLI would start only after that shell ends. Every other command
 * is a step before the CLI, through the helper.
 *
 * Which commands call sudo by that name
 * (callsSudoByName), the only sudo the session helper answers.
 */
import { describe, it, expect } from 'vitest'
import { callsSudoByName, postCommandOpensShell, simpleCommands } from '../../../src/shared/post-connect-shape'

const OPENS: Array<[string, string]> = [
  ['a login shell as root', 'sudo -i'],
  ['a login shell as another user, its options run together', 'sudo -iu deploy'],
  ['a shell as root', 'sudo -s'],
  ['sudo su', 'sudo su -'],
  ['su to a user', 'su - deploy'],
  ['su, login', 'su --login deploy'],
  ['doas, a shell', 'doas -s'],
  ['a shell by its name', 'bash'],
  ['a login shell by its path', '/usr/bin/zsh -l'],
  ['the user\'s own shell', '$SHELL -l'],
  ['exec of a shell', 'exec zsh'],
  ['exec of any program (it takes the wrapper\'s place)', 'exec htop'],
  ['exec with -a', 'exec -a myshell bash'],
  // dash runs none of these (it looks for a program named {fd}, or stops on the here-string and ends the shell), so exec skips only a redirection with a digit or & in front.
  ['exec with a named descriptor only', 'exec {fd}>>~/log'],
  ['exec with a named descriptor, written to another descriptor', 'exec {fd}>&1'],
  ['exec with a here-string only', 'exec <<< text'],
  ['exec with a here-string on a descriptor', 'exec 3<<< text'],
  ['exec with a here-string joined to its word', 'exec <<<text'],
  ['exec with a here-string on a descriptor, joined to its word', 'exec 3<<<text'],
  ['ssh to another machine', 'ssh -p 2222 deploy@inner'],
  ['ssh on through a jump host', 'ssh -t jump ssh inner'],
  ['ssh with a remote command that ends in a shell', 'ssh build "cd /srv && exec bash"'],
  ['mosh', 'mosh inner'],
  ['telnet', 'telnet router'],
  ['tmux attach', 'tmux attach -t main'],
  ['tmux a, after a cd', 'cd /srv && tmux a'],
  ['tmux new, not detached', 'tmux new -A -s main'],
  ['tmux with a socket', 'tmux -L work attach'],
  ['tmux alone', 'tmux'],
  ['attach or create', 'tmux attach -t main || tmux new -s main'],
  ['screen -r', 'screen -r'],
  ['screen -d -r', 'screen -d -r main'],
  ['byobu', 'byobu'],
  ['docker exec -it into a program', 'docker exec -it db psql'],
  ['docker run -it', 'docker run --rm -it -v /a:/b ubuntu'],
  ['podman exec with long options', 'podman exec --interactive --tty app sh'],
  ['docker attach', 'docker attach app'],
  ['docker start -ai', 'docker start -ai app'],
  ['docker compose exec', 'docker compose -f dev.yml exec app bash'],
  ['docker-compose run', 'docker-compose run --rm app'],
  ['kubectl exec -it', 'kubectl -n dev exec -it pod-0 -- bash'],
  ['kubectl run -it', 'kubectl run -it --rm debug --image=busybox -- sh'],
  ['lxc shell', 'lxc shell box'],
  ['incus exec into a shell', 'incus exec box -- bash'],
  ['nix develop', 'nix develop'],
  ['nix shell', 'nix shell nixpkgs#hello'],
  ['nix-shell', 'nix-shell -p hello'],
  ['poetry shell', 'cd ~/app && poetry shell'],
  ['pipenv shell', 'pipenv shell'],
  ['toolbox enter', 'toolbox enter'],
  ['toolbox run of a shell', 'toolbox run -c dev bash -l'],
  ['distrobox enter', 'distrobox enter dev'],
  ['machinectl shell', 'machinectl shell deploy@'],
  ['chroot with no program', 'sudo chroot /srv/root'],
  ['scl enable, a shell', 'scl enable devtoolset-11 bash'],
  ['script', 'script -q /dev/null'],
  ['vagrant ssh', 'vagrant ssh'],
  ['newgrp', 'newgrp docker'],
  ['sg with no command', 'sg docker'],
  ['ssh-agent with a shell', 'ssh-agent bash'],
  ['env and assignments before a shell', 'env -i HOME=/x TERM=xterm bash -l'],
  ['an assignment before a shell', 'FOO=1 zsh'],
  ['a shell in a subshell', '(cd /srv && bash)'],
  ['a shell in a loop body', 'for f in a; do bash; done'],
  ['nice before a shell', 'nice -n 5 bash'],
  ['nohup before a shell', 'nohup zsh'],
  ['command before a shell', 'command -p bash'],
  ['systemd-run --shell', 'systemd-run --user --shell'],
  ['a shell after a comment line', '# get in\nsu - deploy'],
]

const STEPS: Array<[string, string]> = [
  ['a folder', 'cd /srv/app'],
  ['an environment activated', 'cd ~/app && source .venv/bin/activate'],
  ['conda', 'conda activate dev'],
  ['nvm', '. ~/.nvm/nvm.sh && nvm use 20'],
  ['an export', 'export PATH="$HOME/bin:$PATH"'],
  ['a module', 'module load gcc/13'],
  ['a script run by a shell', 'bash ~/setup.sh'],
  ['a shell with -c', 'bash -lc "make deps"'],
  ['a shell with --command', 'fish --command="set -x A 1"'],
  ['sudo with a program', 'sudo systemctl restart app'],
  ['sudo -i with a program', 'sudo -i whoami'],
  ['sudo -v', 'sudo -v'],
  ['su -c', 'su -c "systemctl restart app" deploy'],
  ['su -lc', 'su -lc whoami deploy'],
  ['ssh with a remote command', 'ssh build uptime'],
  ['an ssh tunnel to the background', 'ssh -fN -L 8080:localhost:80 jump'],
  ['ssh-add', 'ssh-add ~/.ssh/id_ed25519'],
  ['ssh-agent for its variables', 'eval "$(ssh-agent -s)"'],
  ['tmux new, detached', 'tmux new -d -s build "make"'],
  ['tmux new, detached, run together', 'tmux new-session -ds build'],
  ['tmux ls', 'tmux ls'],
  ['tmux new-window', 'tmux new-window'],
  ['screen, detached', 'screen -dmS build make'],
  ['screen -ls', 'screen -ls'],
  ['docker exec with no terminal', 'docker exec app ls /'],
  ['docker run detached', 'docker run -d -it nginx'],
  ['docker ps', 'docker ps'],
  ['docker compose exec -T', 'docker compose exec -T app ls'],
  ['docker compose up -d', 'docker compose up -d'],
  ['kubectl exec with no terminal', 'kubectl exec pod-0 -- ls'],
  ['incus exec of a program', 'incus exec box -- apt update'],
  ['nix develop -c', 'nix develop -c make'],
  ['nix-shell --run', 'nix-shell -p hello --run hello'],
  ['poetry install', 'poetry install'],
  ['toolbox run of a program', 'toolbox run make'],
  ['distrobox enter with a program', 'distrobox enter dev -- make'],
  ['chroot with a program', 'chroot /srv/root ls'],
  ['scl enable with a program', 'scl enable devtoolset-11 make'],
  ['script -c', 'script -c make build.log'],
  ['vagrant ssh -c', 'vagrant ssh -c uptime'],
  ['sg with a command', 'sg docker -c "docker ps"'],
  ['exec with redirections only', 'exec >>~/log 2>&1'],
  ['exec with its input from a file', 'exec <in'],
  ['exec with a descriptor opened both ways', 'exec 3<>f'],
  ['exec with a here-document', 'exec <<EOF'],
  ['exec with its input from a descriptor', 'exec 0<&3'],
  ['a quoted word that reads like a shell', 'echo "bash"'],
  ['a shell named in a comment', 'cd /srv # then bash'],
  ['a program whose name holds a shell\'s', 'bashtop --version; zshdb --help'],
  ['command -v', 'command -v bash'],
  ['nothing', '   '],
]

describe('postCommandOpensShell: a post-connect command that opens a shell or a session of its own', () => {
  for (const [what, command] of OPENS) it(`opens one: ${what} (${JSON.stringify(command)})`, () => {
    expect(postCommandOpensShell(command)).toBe(true)
  })
  for (const [what, command] of STEPS) it(`a step: ${what} (${JSON.stringify(command)})`, () => {
    expect(postCommandOpensShell(command)).toBe(false)
  })
})

describe('simpleCommands: the words of each simple command', () => {
  it('splits at ; & | && || newlines, brackets and backquotes; quotes and backslashes are honoured; redirections are words', () => {
    expect(simpleCommands('cd "/srv/my app" && echo \'a; b\' | tee x; ls 2>&1 >|out & (pwd)\nwho\\ ami `id`')).toEqual([
      ['cd', '/srv/my app'],
      ['echo', 'a; b'],
      ['tee', 'x'],
      ['ls', '2>&1', '>|out'],
      ['pwd'],
      ['who ami'],
      ['id'],
    ])
  })

  it('drops a comment, and a line joined by a backslash is one line', () => {
    expect(simpleCommands('# note\ncd /x \\\n  && bash # tail')).toEqual([['cd', '/x'], ['bash']])
  })
})

// The helper answers only a sudo the command
// calls by that name (remote-helper/session.ts SUDO_STEP's function); a config
// whose command calls none that way, and saves a sudo password, keeps the
// usual SSH path (route.ts sudoNotByName), which types it at any sudo prompt.
const BY_NAME: Array<[string, string]> = [
  ['at the start', 'sudo -v'],
  ['after &&', 'cd /srv && sudo systemctl restart app'],
  ['after ;', 'cd /srv; sudo -v'],
  ['after ||', 'test -e /run/app || sudo systemctl start app'],
  ['in a pipe', 'echo on | sudo tee /sys/x'],
  ['in a subshell', '(sudo -v)'],
  ['in a group', '{ sudo -v; }'],
  ['after !', '! sudo -n true'],
  ['after then', 'if test -e x; then sudo -v; fi'],
  ['after do', 'for i in 1; do sudo -v; done'],
  ['after else', 'if false; then :; else sudo -v; fi'],
  ['after if', 'if sudo -n true; then :; fi'],
  ['after an assignment (the function still runs)', 'LANG=C sudo -v'],
  ['on its own line', 'cd /srv\nsudo -v'],
  ['in a command substitution', 'echo $(sudo cat /etc/x)'],
  ['in backquotes', 'echo `sudo cat /etc/x`'],
  ['quoted (a function is still found by its name)', "'sudo' -v"],
  // 2.1.3-beta.39: the app composes no container entry any more; a docker line a config types itself (a Runtime on the host) is a command like any other.
  ['a docker line a config types itself', 'cd /srv && sudo docker exec -it dev bash'],
  ['a docker line a config types itself, with a line after it', "cd /srv && sudo docker exec -it dev bash; printf 'done\\n'"],
]
const NOT_BY_NAME: Array<[string, string]> = [
  ['a script', './bring-up.sh'],
  ['by its folder', '/usr/bin/sudo -v'],
  ['run by env', 'env X=1 sudo -v'],
  ['run by exec', 'exec sudo -i'],
  ['run by command', 'command sudo -v'],
  ['run by xargs', 'echo x | xargs sudo rm'],
  ['run by nohup', 'nohup sudo x'],
  ['run by time', 'time sudo -v'],
  ['in a sh -c text', "sh -c 'sudo -v'"],
  ['a word that starts with sudo', 'sudoedit /etc/x'],
  ['an argument', 'echo sudo'],
  ['a comment', 'cd /srv # sudo -v'],
  ['make', 'make install'],
  ['a docker line with no sudo, with a line after it', "./bring-up.sh && docker exec -it dev bash; printf 'done\\n'"],
  ['nothing', '   '],
]

describe('callsSudoByName: a post-connect command that calls sudo by that name (the sudo review)', () => {
  for (const [what, command] of BY_NAME) it(`calls it: ${what} (${JSON.stringify(command)})`, () => {
    expect(callsSudoByName(command)).toBe(true)
  })
  for (const [what, command] of NOT_BY_NAME) it(`does not: ${what} (${JSON.stringify(command)})`, () => {
    expect(callsSudoByName(command)).toBe(false)
  })
})
