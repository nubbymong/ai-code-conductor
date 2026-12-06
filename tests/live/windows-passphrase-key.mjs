#!/usr/bin/env node
/**
 * The Windows host leg's key with a passphrase, for the password sign-in
 * check's passphrase case (plan 2.1.3-beta.30, step L7.9, E10; lane L7 part
 * 2b's fix round), as the Linux job's step makes its own (ci.yml, "Start a
 * second sshd that takes a password").
 *
 * Run by the dispatch-only `remote-helper-e2e-windows` job of ci.yml only,
 * after tests/live/windows-host-setup.ps1, never on a person's computer: it
 * adds a key to the standard throwaway account's key file in the machine's
 * ssh data folder, and an alias to this account's own ssh config.
 *
 *   node tests/live/windows-passphrase-key.mjs
 *
 * It makes an ECDSA P-256 key whose private half is written encrypted with
 * a random passphrase of the run (PEM, AES-256-CBC: the passphrase is never
 * in an argument, the file holding it is in the set-up's secrets folder,
 * which only this account and SYSTEM read, and the step's log masks it),
 * adds its public half to the standard account's key file (the `Match User`
 * rule's), and names it under the alias `aicc-passphrase` (the key port,
 * that account, that key only, no agent) in ~/.ssh/config. Then the
 * control: ssh by that alias with BatchMode on (no passphrase can be asked)
 * must NOT sign in, so the key does not open without its passphrase.
 *
 * From the environment:
 *   REMOTE_HELPER_OUT   the readings folder: windows-hosts.json is read from it
 *   RUNNER_TEMP         the runner's temp folder (the set-up's secrets folder is in it)
 */
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const need = (name) => {
  const v = process.env[name]
  if (!v) { console.log(`::error::${name} is not set`); process.exit(1) }
  return v
}
const fail = (why) => { console.log(`::error::${why}`); process.exit(1) }

export const ALIAS = 'aicc-passphrase'

/** An ssh wire string: its length, then its bytes. */
const wire = (b) => { const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]) }

/** The OpenSSH public key line of an EC P-256 key given as a JWK. */
export function opensshEcdsaLine(jwk, comment) {
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256') throw new Error('not a P-256 key')
  const x = Buffer.from(jwk.x, 'base64url')
  const y = Buffer.from(jwk.y, 'base64url')
  if (x.length !== 32 || y.length !== 32) throw new Error('a P-256 point is 32 bytes a side')
  const blob = Buffer.concat([wire(Buffer.from('ecdsa-sha2-nistp256')), wire(Buffer.from('nistp256')), wire(Buffer.concat([Buffer.from([4]), x, y]))])
  return `ecdsa-sha2-nistp256 ${blob.toString('base64')} ${comment}`
}

/** The ssh config block of the alias. */
export function aliasBlock(user, port, keyFile) {
  const key = keyFile.split('\\').join('/')
  if (/["\r\n]/.test(key) || /["\r\n]/.test(user)) throw new Error('the key file or user cannot go in an ssh config')
  return `\n# tests/live/windows-passphrase-key.mjs\nHost ${ALIAS}\n  HostName 127.0.0.1\n  Port ${port}\n  User "${user}"\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n  IdentityAgent none\n`
}

if (process.argv[1] && process.argv[1].endsWith('windows-passphrase-key.mjs')) {
  const out = need('REMOTE_HELPER_OUT')
  const hosts = JSON.parse(readFileSync(join(out, 'windows-hosts.json'), 'utf8'))
  const std = (hosts.accounts ?? []).find((a) => a.role === 'standard')
  if (!std) fail('the hosts file names no standard account')
  const secrets = join(need('RUNNER_TEMP'), 'aicc-secrets')
  if (!existsSync(secrets)) fail(`the set-up's secrets folder ${secrets} is not there`)
  const keysFile = join(process.env.ProgramData || 'C:\\ProgramData', 'ssh', 'aicc-keys', std.user)
  if (!existsSync(keysFile)) fail(`the standard account's key file ${keysFile} is not there`)

  const passphrase = randomBytes(24).toString('hex')
  console.log(`::add-mask::${passphrase}`)
  const pair = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'jwk' },
    privateKeyEncoding: { type: 'sec1', format: 'pem', cipher: 'aes-256-cbc', passphrase },
  })
  const keyFile = join(secrets, 'passphrase-key')
  writeFileSync(join(secrets, 'passphrase'), passphrase)
  writeFileSync(keyFile, pair.privateKey)
  if (!pair.privateKey.includes('ENCRYPTED')) fail('the passphrase key was not written encrypted')
  const line = opensshEcdsaLine(pair.publicKey, 'aicc-e2e-passphrase')
  writeFileSync(`${keyFile}.pub`, `${line}\n`)
  appendFileSync(keysFile, `${line}\n`, 'ascii')
  const sshDir = join(homedir(), '.ssh')
  mkdirSync(sshDir, { recursive: true })
  appendFileSync(join(sshDir, 'config'), aliasBlock(std.user, hosts.port, keyFile))

  // The control: by the alias, BatchMode on, the key cannot be opened, so no sign-in.
  const r = spawnSync(hosts.ssh || 'ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', ALIAS, 'echo AICC-NO-PASSPHRASE'], { encoding: 'utf8', timeout: 60_000, windowsHide: true })
  const reading = { alias: ALIAS, user: std.user, port: hosts.port, controlStatus: r.status, controlSignedIn: String(r.stdout).includes('AICC-NO-PASSPHRASE'), controlErr: String(r.stderr).slice(0, 300) }
  writeFileSync(join(out, 'passphrase-key.json'), JSON.stringify(reading, null, 2))
  console.log(JSON.stringify(reading))
  if (reading.controlSignedIn || r.status === 0) fail('the key with a passphrase signed in with no passphrase')
}
