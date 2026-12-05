/**
 * 2.1.3-beta.30 (plan C7, step L6.5; planning #492): a post-connect command
 * read as the Windows shell that runs it reads it (shared/post-connect-shape.ts
 * windowsSimpleCommands, windowsCommandOpensShell), and whether cmd.exe would
 * let it take the CLI's start, on the same line after it, with it
 * (cmdCommandTakesTheLine). The sh reader's own tables
 * (post-connect-shape.test.ts) read as before.
 *
 * PURE: text in, answers out.
 */
import { describe, it, expect } from 'vitest'
import { cmdCommandTakesTheLine, postCommandOpensShell, windowsCommandOpensShell, windowsSimpleCommands } from '../../../src/shared/post-connect-shape'

describe('windowsSimpleCommands: cmd.exe and PowerShell quoting, never a backslash as an escape', () => {
  it('cmd.exe: splits at & | ; line ends and brackets; double quotes group; ^ escapes; a backslash is a letter; @ dropped', () => {
    expect(windowsSimpleCommands('cd /d C:\\tools\\x & "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo', 'cmd')).toEqual([
      ['cd', '/d', 'C:\\tools\\x'], ['C:\\Program Files\\PowerShell\\7\\pwsh.exe', '-NoLogo'],
    ])
    expect(windowsSimpleCommands('echo a^&b | findstr a ; @echo off\r\n(set X=1) && echo "x & y"', 'cmd')).toEqual([
      ['echo', 'a&b'], ['findstr', 'a'], ['echo', 'off'], ['set', 'X=1'], ['echo', 'x & y'],
    ])
    // A single quote is a letter to cmd.exe; a backtick too.
    expect(windowsSimpleCommands('echo \'a b\' `c', 'cmd')).toEqual([['echo', '\'a', 'b\'', '`c']])
  })

  it('PowerShell: single quotes group too; a backtick escapes (also inside double quotes); ^ and a backslash are letters; braces split', () => {
    expect(windowsSimpleCommands('& \'C:\\Program Files\\PowerShell\\7\\pwsh.exe\' -NoLogo; if ($x) { wsl }', 'powershell')).toEqual([
      ['C:\\Program Files\\PowerShell\\7\\pwsh.exe', '-NoLogo'], ['if'], ['$x'], ['wsl'],
    ])
    expect(windowsSimpleCommands('echo "a`"b" a`&b x^y C:\\t\\x.exe', 'powershell')).toEqual([['echo', 'a"b', 'a&b', 'x^y', 'C:\\t\\x.exe']])
  })
})

describe('windowsCommandOpensShell: the ways in, by cmd.exe\'s and PowerShell\'s reading', () => {
  const both = ['cmd', 'powershell'] as const
  const opens: string[] = [
    'cmd', 'cmd.exe', 'CMD /K echo hi', 'cmd /d /k', 'C:\\Windows\\System32\\cmd.exe',
    'powershell', 'pwsh', 'pwsh -NoLogo -NoProfile', 'powershell -ExecutionPolicy Bypass', 'pwsh -NoExit -Command Get-Date', 'pwsh -noe -c x',
    '"C:\\Program Files\\PowerShell\\7\\pwsh.exe"', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo',
    'wsl', 'wsl.exe', 'wsl -d Ubuntu', 'wsl ~', 'wsl --cd /srv -u root', 'wsl -e bash', 'wsl -- bash', 'wsl --distribution Ubuntu --user dev',
    'bash', 'bash.exe', 'sh', 'C:\\Windows\\System32\\bash.exe',
    'ssh build-box', 'ssh -p 2222 dev@build-box', 'ssh.exe jump', 'C:\\Windows\\System32\\OpenSSH\\ssh.exe build-box',
    'docker exec -it dev bash', 'kubectl exec -it pod -- sh', 'tmux attach -t main',
    'cd C:\\work & pwsh', 'cd /d C:\\work && cmd /k',
  ]
  const ends: string[] = [
    'cd /d C:\\tools\\x', 'C:\\tools\\x.exe --flag', '"C:\\Program Files\\Tools\\x.exe" --flag', 'call venv\\Scripts\\activate.bat',
    'cmd /c echo hi', 'cmd /C dir', 'cmd /c "C:\\Program Files\\x.exe"',
    'powershell -Command Get-Date', 'pwsh -c "Get-Date"', 'pwsh -File C:\\s\\setup.ps1', 'pwsh -EncodedCommand AAAA', 'pwsh -ec AAAA', 'pwsh -File:C:\\s\\setup.ps1', 'powershell -Command:Get-Date', 'pwsh C:\\s\\setup.ps1', 'pwsh -ExecutionPolicy Bypass -File C:\\s\\x.ps1',
    'wsl ls -la', 'wsl -e ls', 'wsl -- ls', 'wsl --list', 'wsl -l -v', 'wsl --shutdown', 'wsl --status', 'wsl -d Ubuntu -- ls',
    'bash -c "echo hi"', 'bash C:/s/setup.sh', 'ssh -f -N -L 8080:localhost:80 jump', 'ssh build-box uptime',
    'docker ps', 'set X=1', 'echo pwsh', 'start pwsh',
  ]
  for (const shell of both) {
    it(`${shell}: each way in opens a shell`, () => {
      for (const c of opens) {
        // `cmd /k` written with PowerShell's quoting reads the same.
        expect(windowsCommandOpensShell(c, shell), c).toBe(true)
      }
    })
    it(`${shell}: each command that ends does not`, () => {
      for (const c of ends) expect(windowsCommandOpensShell(c, shell), c).toBe(false)
    })
  }

  it('a Windows path is read whole, where the sh reader takes its backslashes as escapes', () => {
    // sh reads `C:\Windows\System32\cmd.exe` as `C:WindowsSystem32cmd.exe`: no shell it knows.
    expect(postCommandOpensShell('C:\\Windows\\System32\\bash.exe')).toBe(false)
    expect(windowsCommandOpensShell('C:\\Windows\\System32\\bash.exe', 'cmd')).toBe(true)
    expect(windowsCommandOpensShell('C:\\tools\\pwsh-helper.exe', 'cmd')).toBe(false)
  })

  it('PowerShell\'s call operator and single quotes; a backtick-escaped & is a letter', () => {
    expect(windowsCommandOpensShell('& \'C:\\Program Files\\PowerShell\\7\\pwsh.exe\'', 'powershell')).toBe(true)
    expect(windowsCommandOpensShell('echo a`&pwsh', 'powershell')).toBe(false)
    expect(windowsCommandOpensShell('echo a^&pwsh', 'cmd')).toBe(false)
    expect(windowsCommandOpensShell('echo a^&pwsh', 'powershell')).toBe(true)
  })

  // Lane L6's fix round (review MINOR): ways in the reader missed, each read
  // with both shells' quoting.
  const opensNow = [
    'cmd /c "pwsh -NoExit"', 'cmd /c "cd C:\\work & cmd /k"', 'cmd /d /s /c "powershell -NoLogo"', 'cmd /cpwsh', 'cmd /Cpowershell -NoLogo', 'cmd /kecho hi',
    'powershell -in text', 'powershell -inp text', 'powershell -inputf text', 'pwsh -wo C:\\work', 'pwsh -cus pipe', 'pwsh -settings C:\\s.json', 'powershell -psc C:\\c.psc1', 'pwsh -outp text', 'pwsh -ea AAAA',
    'pwsh -v -NoExit -c Get-Date', 'powershell -ex Bypass -noe -File C:\\s\\x.ps1',
    'Enter-PSSession build-box', 'etsn -ComputerName build-box', 'enter-pssession.exe build-box',
  ]
  const endsNow = [
    'cmd /c "echo hi & dir"', 'cmd /cdir', 'cmd /c "C:\\Program Files\\Tools\\x.exe" --go', 'cmd /c "C:\\Program Files\\x.exe"',
    'powershell -inp text -File C:\\s\\x.ps1', 'pwsh -wo C:\\work -c Get-Date', 'pwsh -config x -Command Get-Date', 'pwsh -settings C:\\s.json -c Get-Date', 'powershell -ex Bypass C:\\s\\x.ps1',
    'Exit-PSSession', 'Get-PSSession', 'New-PSSession build-box',
  ]
  for (const shell of both) {
    it(`${shell}: a quoted or glued command after cmd /c, every short form of a value-taking parameter, and an interactive remote session`, () => {
      for (const c of opensNow) expect(windowsCommandOpensShell(c, shell), c).toBe(true)
      for (const c of endsNow) expect(windowsCommandOpensShell(c, shell), c).toBe(false)
    })
  }
})

describe('cmdCommandTakesTheLine: what cmd.exe would let take the CLI\'s start with it', () => {
  it('takes it: rem, a label, if, for, an open quote or bracket, a line end, a trailing & | or ^', () => {
    for (const c of ['rem setup', 'REM', ':: note', ':label', 'cd x & rem done', 'if exist venv call venv\\Scripts\\activate.bat', 'If 1==1 (echo a) else (echo b)',
      'for %i in (1 2) do echo %i', '@rem quiet', 'echo "open', 'echo (x', '(echo a', 'echo a)', 'echo a\necho b', 'echo a\r\n', 'cd x &', 'dir |', 'echo a ^']) {
      expect(cmdCommandTakesTheLine(c), JSON.stringify(c)).toBe(true)
    }
  })

  it('keeps it: plain steps, with each of % ^ & ! " ( ) where cmd.exe reads them as letters', () => {
    for (const c of ['cd /d C:\\work', 'call venv\\Scripts\\activate.bat', 'set "X=a&b" & echo %X%', 'echo a^&b ^(c^) ^^ 50%% !x!', 'echo "q (r) & s"', 'echo f(x)',
      '(echo a) & echo b', 'cd "C:\\Program Files (x86)\\tool" && echo ok', 'conda activate dev', 'remote-thing --go', 'iffy', 'format-x', 'echo rem']) {
      expect(cmdCommandTakesTheLine(c), JSON.stringify(c)).toBe(false)
    }
  })

  // Lane L6's fix round (review MINOR): a line cmd.exe refuses whole ("&
  // was unexpected at this time.", run on a Windows PC's cmd.exe through the
  // app's own CLI line) starts nothing after it.
  it('takes it: an empty command before an & or |, and a < or > with no file after it', () => {
    for (const c of ['cd x & & echo b', '& echo b', 'echo a | | echo b', 'cd x &&& y', 'a & ; & b', '( & echo b)', 'echo hi >', 'echo hi > & echo b', 'echo hi 2>', 'echo a <', 'echo a >> ', 'echo a > | more', '(echo a >)', 'echo a > > b', 'rem>nul', 'if>x']) {
      expect(cmdCommandTakesTheLine(c), JSON.stringify(c)).toBe(true)
    }
  })

  it('keeps it: redirections with a file or a stream, a whole && or ||, and an escaped & at the end', () => {
    for (const c of ['echo ok >nul & echo b', 'echo a 2>&1', 'echo a>x', 'echo a >> "C:\\logs\\a b.txt"', 'dir 2>nul || echo none', 'sort <in.txt', 'echo a 1>&2', 'cd x && echo b', 'echo ^&', 'echo a & (echo b)', 'echo () & echo b']) {
      expect(cmdCommandTakesTheLine(c), JSON.stringify(c)).toBe(false)
    }
  })
})

// Lane L6's second fix round (review MAJOR F5(b)): PowerShell 7's command is
// read as Windows PowerShell reads it; Git Bash's by the sh reader, with the
// Windows programs by their Windows names and their words as Git Bash passes
// them on; a POSIX machine's reading is as before.
describe('PowerShell 7 and Git Bash as the shell that runs the command', () => {
  it('PowerShell 7 reads a command as Windows PowerShell does', () => {
    const cases = ['pwsh', 'cmd /k', 'wsl', 'Set-Location C:\\w; pwsh -NoLogo', "& 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'", 'echo a`; pwsh', 'pwsh -File x.ps1', 'wsl ls', "echo 'pwsh'", "echo 'a b'; pwsh", 'C:\\tools\\x.exe', 'if ($x) { wsl }']
    for (const c of cases) {
      expect(windowsCommandOpensShell(c, 'pwsh'), c).toBe(windowsCommandOpensShell(c, 'powershell'))
      expect(windowsSimpleCommands(c, 'pwsh'), c).toEqual(windowsSimpleCommands(c, 'powershell'))
    }
    expect(windowsCommandOpensShell("echo 'pwsh'", 'pwsh')).toBe(false)
    expect(windowsCommandOpensShell("echo 'a b'; pwsh", 'pwsh')).toBe(true)
    expect(windowsCommandOpensShell('echo a`; pwsh', 'pwsh')).toBe(false)
  })

  it('Git Bash: the sh reader, with the Windows programs by their Windows names and their words as Git Bash passes them on', () => {
    const opens = ['cmd', 'cmd.exe', 'CMD /k', 'cmd /c dir', '/c/Windows/System32/cmd.exe', 'pwsh', 'pwsh.exe -NoLogo', 'PowerShell -NoExit -Command x', 'wsl', 'wsl ~', 'bash', 'bash.exe', 'BASH', 'env pwsh', 'command cmd', 'nohup pwsh', 'sudo pwsh', 'cd /c/work && pwsh', 'X=1 pwsh', 'ssh host', 'exec cmd //c dir', 'time pwsh.exe']
    const steps = ['cmd //c dir', 'cmd //C "echo hi"', 'pwsh -File a.ps1', 'pwsh -c Get-Date', 'powershell -Command x', 'wsl ls', 'wsl -e true', 'cd /c/work; export X=1', "echo 'cmd'", 'echo cmd', 'C:/tools/x.exe --go', 'bash -c true', 'ssh host true', 'command -v pwsh']
    for (const c of opens) expect(windowsCommandOpensShell(c, 'git-bash'), c).toBe(true)
    for (const c of steps) expect(windowsCommandOpensShell(c, 'git-bash'), c).toBe(false)
  })

  it('a POSIX machine\'s reading is as before: no Windows name in its sh reader, in any of its simple commands', () => {
    for (const c of ['cmd', 'pwsh.exe', 'BASH', 'cd x; cmd', 'cd x; BASH', 'true; pwsh.exe', 'cd x; bash.exe', 'true; true; CMD']) expect(postCommandOpensShell(c), c).toBe(false)
    for (const c of ['bash', 'cd x; bash', 'cd x; su -', 'true; true; zsh']) expect(postCommandOpensShell(c), c).toBe(true)
  })
})
