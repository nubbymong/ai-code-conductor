/**
 * tests/live/windows-passphrase-key.mjs (plan 2.1.3-beta.30, step L7.9; lane
 * L7 part 2b's fix round): the OpenSSH public key line it writes for the
 * key with a passphrase, and the ssh config alias it names that key under.
 * The script itself runs in the Windows host job only.
 */
import { describe, it, expect } from 'vitest'
import { createPublicKey, generateKeyPairSync } from 'crypto'
import { readFileSync } from 'fs'
import { join } from 'path'
import { ALIAS, aliasBlock, opensshEcdsaLine } from '../../live/windows-passphrase-key.mjs'

const unwire = (b: Buffer): Buffer[] => {
  const parts: Buffer[] = []
  for (let at = 0; at < b.length;) {
    const n = b.readUInt32BE(at)
    parts.push(b.subarray(at + 4, at + 4 + n))
    at += 4 + n
  }
  return parts
}

describe('windows-passphrase-key.mjs', () => {
  it('writes the public half as OpenSSH reads an ecdsa-sha2-nistp256 key: its name, its curve and its point, the point the key\'s own', () => {
    const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1', publicKeyEncoding: { type: 'spki', format: 'jwk' }, privateKeyEncoding: { type: 'sec1', format: 'pem' } })
    const line = opensshEcdsaLine(pair.publicKey, 'aicc-e2e-passphrase') as string
    const [kind, body, comment] = line.split(' ')
    expect([kind, comment]).toEqual(['ecdsa-sha2-nistp256', 'aicc-e2e-passphrase'])
    const [name, curve, point] = unwire(Buffer.from(body, 'base64'))
    expect(name.toString()).toBe('ecdsa-sha2-nistp256')
    expect(curve.toString()).toBe('nistp256')
    expect(point.length).toBe(65)
    expect(point[0]).toBe(4)
    // The point read back as a key is the same key.
    const back = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }, format: 'jwk' })
    expect(back.export({ format: 'jwk' })).toEqual(pair.publicKey)
    expect(() => opensshEcdsaLine({ kty: 'EC', crv: 'P-384', x: '', y: '' }, 'x')).toThrow(/P-256/)
  })

  it('names the key under its alias, the key port, that account and that key only, no agent', () => {
    expect(aliasBlock('aicc-std', 22, 'D:\\a\\_temp\\aicc-secrets\\passphrase-key')).toBe(`\n# tests/live/windows-passphrase-key.mjs\nHost ${ALIAS}\n  HostName 127.0.0.1\n  Port 22\n  User "aicc-std"\n  IdentityFile "D:/a/_temp/aicc-secrets/passphrase-key"\n  IdentitiesOnly yes\n  IdentityAgent none\n`)
    expect(ALIAS).toBe('aicc-passphrase')
    expect(() => aliasBlock('aicc-std', 22, 'C:\\a"b')).toThrow(/cannot go in an ssh config/)
  })

  // The Windows runners check this file out with CRLF line ends, and Vite's
  // shebang rule (/^#!.*\n/) does not take a CRLF first line: a `#!` line
  // made it "Invalid or unexpected token" there (run 47617824338; the
  // .gitattributes note on scripts/**/*.mjs).
  it('starts with no #! line, so it loads under a CRLF checkout', () => {
    const text = readFileSync(join(__dirname, '../../live/windows-passphrase-key.mjs'), 'utf8')
    expect(text.startsWith('#!')).toBe(false)
  })
})
