#!/usr/bin/env node
/**
 * Probe of lane MACP41 (issue #814): which settings of a Windows host the app
 * could read over ssh, as a standard account and as an administrator, with no
 * prompt, and how long each read takes. On a GitHub-hosted Windows runner only,
 * after tests/live/windows-host-setup.ps1 made its localhost sshd and accounts.
 *   node b41-windows-setup-reads.mjs <windows-hosts.json> <repository folder>
 * Nothing is changed: each body below only reads.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || process.platform !== 'win32') throw new Error('a GitHub-hosted Windows runner only')
const { encode, exitLine, script, wrapper } = await import(pathToFileURL(join(process.argv[3], 'tests/live/windows-c1.mjs')).href)
const hosts = JSON.parse(readFileSync(process.argv[2], 'utf8'))

const SLEEP = ['238c9fa8-0aad-41ed-83f4-97be242c8f20', '29f6c1db-86da-48c5-9fdb-f2b67b1f44da']
const READS = {
  'ssh server service, Get-Service': '$s = Get-Service -Name sshd; "$($s.Status) $($s.StartType)"',
  'ssh server service, the registry': '(Get-ItemProperty -LiteralPath HKLM:\\SYSTEM\\CurrentControlSet\\Services\\sshd).Start',
  'firewall rule, Get-NetFirewallRule': '$r = Get-NetFirewallRule -Name OpenSSH-Server-In-TCP; "$($r.Enabled) $($r.Profile) $($r.Action)"',
  // Only that a rule of that name is there: not whether it is on, or for which networks.
  'a firewall rule is there, netsh': '(netsh advfirewall firewall show rule name=all dir=in | Select-String -SimpleMatch OpenSSH | Select-Object -First 3) -join " / "',
  'administrator': '(New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
  'kind of account, the groups of its token': '(([Security.Principal.WindowsIdentity]::GetCurrent().Groups | ForEach-Object { $_.Value }) -match "^S-1-(5-(2|3|4|6|10|11|14|15|32-.*|64-.*|113|114)|11-.*|16-.*|12-.*)$") -join " "',
  'kind of account, Get-LocalUser': '"$((Get-LocalUser -SID ([Security.Principal.WindowsIdentity]::GetCurrent().User)).PrincipalSource)"',
  'sleep when idle, powercfg': `(powercfg /query SCHEME_CURRENT ${SLEEP.join(' ')} | Select-String -Pattern '0x[0-9a-f]+$' | ForEach-Object { $_.Matches[0].Value }) -join ' '`,
  'sleep states, powercfg /a': '((powercfg /a) -join " ").Substring(0, 200)',
  'what keeps it awake, powercfg /requests': '((powercfg /requests) -join " ").Substring(0, 120)',
  'battery': '"$((Get-CimInstance Win32_Battery | Measure-Object).Count)"',
  'ssh shell, DefaultShell': '"$((Get-ItemProperty -LiteralPath HKLM:\\SOFTWARE\\OpenSSH).DefaultShell)"',
  'language mode': '"$($ExecutionContext.SessionState.LanguageMode)"',
  'Windows build': '"$([Environment]::OSVersion.Version)"',
  'container engine': '$ErrorActionPreference = "Continue"; "$((docker version --format "{{.Server.Version}}" 2>&1 | Out-String).Trim())"',
  'docker group': '(([Security.Principal.WindowsIdentity]::GetCurrent().Groups | ForEach-Object { try { $_.Translate([Security.Principal.NTAccount]).Value } catch { } }) -match "docker") -join " "',
  'Controlled folder access': '"$((Get-MpPreference).EnableControlledFolderAccess)"',
}

for (const role of ['standard', 'administrator']) {
  const a = hosts.accounts.find((x) => x.role === role)
  for (const [name, body] of Object.entries(READS)) {
    const { text, nonce } = script(`$v = & { ${body} }; [Console]::Out.WriteLine("VAL " + (Hex ([string]$v)))`)
    const t = Date.now()
    const r = spawnSync(hosts.ssh, ['-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'ConnectTimeout=20', '-o', 'StrictHostKeyChecking=yes', '-i', a.key, '-p', String(hosts.port), '-l', a.user, '--', hosts.host, wrapper(encode(text))], { timeout: 60_000, input: '' })
    const ms = Date.now() - t
    const val = /^VAL ([0-9A-F]+|-)/m.exec(r.stdout.toString('utf8'))?.[1]
    const trap = /AICC-TRAP (.*)/.exec(r.stderr.toString('utf8'))?.[1]
    const end = exitLine(r.stderr, nonce)
    console.log(`@@windows ${role}, ${name}: ${val && val !== '-' ? Buffer.from(val, 'hex').toString('utf8').replace(/\s+/g, ' ').slice(0, 260) : '(empty)'}${trap ? ` | refused: ${trap.slice(0, 200)}` : ''} | status ${end?.status ?? 'none'} in ${ms} ms`)
  }
}
