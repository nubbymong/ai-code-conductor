/**
 * 2.1.3-beta.42 (lane PARI42, PR 7, D21): a review is OFFERED to a session on a machine exactly where the review would not be refused
 * for want of a proof, by the record the refusal itself reads.
 *
 * Why. A review on a machine runs only on a kind of machine the probes PV1 and PV2 have passed on (REMOTE_REVIEW_PROVEN, by host row:
 * the system and the architecture together). A call on any other kind is refused with "reviews on <row> machines have not been proven
 * yet". But the tool was OFFERED on the strength of the machine's record naming the assistant alone, so an agent on a Mac, on
 * Windows or on a Linux arm64 machine was shown a tool that could only ever refuse, and spent a turn on it. The offer now reads the
 * same record the refusal reads (provenFor), so a tool that is shown is a tool that can run on that kind of machine, and one that
 * could not is not shown.
 *
 * What this holds, over EVERY machine kind (each row of the helper's host table with each architecture it names, a system or
 * architecture that has no row, and hostile answers): the Codex review's offer and the Claude review's offer are each true exactly
 * where the real review, run for the same machine, does not stop at the proof; the refusal that stays in each review is the guard
 * behind the offer: the tool is not on the session's list where it is not offered, so a call by name never reaches it (the host answers
 * as for a tool it does not have, tests/unit/main/conductor-mcp-remote-review.test.ts), and it is reached only if the record changes after
 * the offer, in which case it still stops before anything is read or run there; the record can be given (tests, a build that records a PASS) and
 * the offer follows it; this build's own record proves a Linux x86-64 machine and no other kind. A third kind of record entry, a
 * row added to the table or a proof recorded for one, moves the offer with it and fails nothing here, but a tool offered where its
 * refusal comes fails here at once.
 *
 * Red before the change: the offer read the machine's record for the assistant and nothing else.
 */
import { describe, it, expect, vi } from 'vitest'
import { REMOTE_REVIEW_PROVEN, provenFor, remoteReviewOffered, runRemoteCodexReview, type RemoteReviewDeps, type RemoteReviewProof } from '../../../src/main/codex-review-remote'
import { remoteClaudeReviewOffered, runRemoteClaudeReview } from '../../../src/main/claude-review-remote'
import { HOST_HELPER_ROWS, hostHelperRow, type HostHelperRow } from '../../../src/main/remote-helper/manifest'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { HostMaterial } from '../../../src/main/remote-helper/review'
import { codexRemoteReview } from '../../../src/main/providers/codex/remote-review'
import { claudeRemoteReview } from '../../../src/main/providers/claude/remote-review'
import { mergeRegistry, type ModelRegistry } from '../../../src/shared/model-registry'
import registryJson from '../../../resources/model-registry.json'
import { changelog } from '../../../src/renderer/changelog'

const SHA = 'a'.repeat(64)
const REGISTRY = mergeRegistry(registryJson as unknown as ModelRegistry, null)
const PROOF_WORDS = /have not been proven/

/** A machine's record as its last Check left it: both assistants and git found, whatever its system. */
function machineOf(os: unknown, arch: unknown): RemoteMachineRecord {
  return {
    did: '0123456789abcdef0123456789abcdef', host: 'a-machine.example', port: 22, user: 'dev', label: 'A machine', addedAt: 1,
    os: os as string, arch: arch as string, home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
    path: '/usr/bin:/bin', lang: 'C.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
    codex: { path: '/home/dev/.npm-global/bin/codex', version: '0.157.1' },
    git: '2.47.1',
    claudeVersion: '2.1.332',
  } as RemoteMachineRecord
}

interface Kind { label: string; os: unknown; arch: unknown; row: HostHelperRow | null }

/** Every kind of machine: each row of the host table with each architecture it names, then answers that select no row. */
const KINDS: Kind[] = [
  ...HOST_HELPER_ROWS.flatMap((row) => row.arches.map((arch) => ({ label: `${row.id} (${row.os} ${arch})`, os: row.os, arch, row }))),
  { label: 'Linux armv7l (a row nobody has)', os: 'Linux', arch: 'armv7l', row: null },
  { label: 'Linux x86 (32-bit)', os: 'Linux', arch: 'i686', row: null },
  { label: 'FreeBSD amd64', os: 'FreeBSD', arch: 'amd64', row: null },
  { label: 'Darwin aarch64 (a Mac answers arm64)', os: 'Darwin', arch: 'aarch64', row: null },
  { label: 'Windows x86 (32-bit)', os: 'Windows', arch: 'x86', row: null },
  { label: 'no answer at all', os: undefined, arch: undefined, row: null },
  { label: 'empty answers', os: '', arch: '', row: null },
  { label: 'a system that names Object\'s prototype', os: '__proto__', arch: 'constructor', row: null },
  { label: 'an architecture that names Object\'s prototype', os: 'Linux', arch: 'hasOwnProperty', row: null },
  { label: 'answers of another type', os: { toString: () => 'Linux' }, arch: ['x86_64'], row: null },
]

const TARGET = { did: '0123456789abcdef0123456789abcdef', cwd: '/home/dev/proj' }

/** The real review, run for a machine: the material read stops it there, so a run that gets past the proof says so by reading. */
function deps(machine: RemoteMachineRecord, reviewer: 'codex' | 'claude', proven?: RemoteReviewProof) {
  const read = vi.fn(async (): Promise<HostMaterial> => ({ ok: false, message: 'stopped for the test' } as HostMaterial))
  const run = vi.fn()
  const d: RemoteReviewDeps = {
    machine: () => machine,
    read: read as never,
    run: run as never,
    env: () => ({}),
    registry: () => REGISTRY,
    launchRefusal: () => null,
    reviewer: () => (reviewer === 'codex' ? codexRemoteReview : claudeRemoteReview) as never,
    ...(proven ? { proven } : {}),
  }
  return { d, read, run }
}

/** What the real review says for a machine: whether it stopped at the proof, and whether anything was read or run. */
async function codexAsks(machine: RemoteMachineRecord, proven?: RemoteReviewProof) {
  const f = deps(machine, 'codex', proven)
  const r = await runRemoteCodexReview({ cccSessionId: 'proof-codex', mode: 'working' }, TARGET, f.d)
  return { stoppedAtProof: PROOF_WORDS.test(r.text), text: r.text, read: f.read, run: f.run }
}
async function claudeAsks(machine: RemoteMachineRecord, proven?: RemoteReviewProof) {
  const f = deps(machine, 'claude', proven)
  const r = await runRemoteClaudeReview({ cccSessionId: 'proof-claude', mode: 'working' }, TARGET, f.d)
  return { stoppedAtProof: PROOF_WORDS.test(r.text), text: r.text, read: f.read, run: f.run }
}

const hostOf = (m: RemoteMachineRecord) => ({ machine: (did: string) => (did === m.did ? m : null) })

/** Records of the probes for the three cases a build can be in. */
const NOTHING_PROVEN: RemoteReviewProof = Object.freeze({})
const EVERY_ROW_PROVEN: RemoteReviewProof = Object.freeze(Object.fromEntries(HOST_HELPER_ROWS.map((r) => [r.id, { codex: '0.157.1', git: '2.47.1' }])))
const ONLY_ARM64: RemoteReviewProof = Object.freeze({ 'linux-arm64': { codex: '0.157.1', git: '2.47.1' }, 'linux-x64': null })

describe('D21: a review is offered exactly where its refusal would not come (every machine kind)', () => {
  it('the host table has rows to run this over, and a kind that selects none', () => {
    expect(HOST_HELPER_ROWS.length).toBeGreaterThanOrEqual(6)
    expect(KINDS.filter((k) => k.row).length).toBeGreaterThanOrEqual(6)
    expect(KINDS.filter((k) => !k.row).length).toBeGreaterThanOrEqual(5)
    for (const k of KINDS) expect(hostHelperRow(k.os, k.arch)?.id ?? null, k.label).toBe(k.row?.id ?? null)
  })

  for (const [name, proof] of [['this build\'s own record', undefined], ['a record that proves nothing', NOTHING_PROVEN], ['a record that proves every row', EVERY_ROW_PROVEN], ['a record that proves arm64 only', ONLY_ARM64]] as const) {
    it(`Codex review, ${name}: offered on a kind iff the real review does not stop at the proof`, async () => {
      for (const k of KINDS) {
        const m = machineOf(k.os, k.arch)
        const asked = await codexAsks(m, proof)
        const offered = remoteReviewOffered(TARGET, hostOf(m), proof)
        expect(offered, `${k.label}: offered ${offered}, but the review ${asked.stoppedAtProof ? 'stops at the proof' : 'gets past it'}: ${asked.text}`).toBe(!asked.stoppedAtProof)
      }
    })

    it(`Claude review, ${name}: offered on a kind iff the real review does not stop at the proof`, async () => {
      for (const k of KINDS) {
        const m = machineOf(k.os, k.arch)
        const asked = await claudeAsks(m, proof)
        const offered = remoteClaudeReviewOffered(TARGET, hostOf(m), proof)
        expect(offered, `${k.label}: offered ${offered}, but the review ${asked.stoppedAtProof ? 'stops at the proof' : 'gets past it'}: ${asked.text}`).toBe(!asked.stoppedAtProof)
      }
    })
  }

  it('the offer reads the record the refusal reads: provenFor, kind by kind', () => {
    for (const proof of [REMOTE_REVIEW_PROVEN, NOTHING_PROVEN, EVERY_ROW_PROVEN, ONLY_ARM64]) {
      for (const k of KINDS) {
        const m = machineOf(k.os, k.arch)
        const proven = provenFor(proof, m) !== null
        expect(remoteReviewOffered(TARGET, hostOf(m), proof), `Codex, ${k.label}`).toBe(proven)
        expect(remoteClaudeReviewOffered(TARGET, hostOf(m), proof), `Claude, ${k.label}`).toBe(proven)
      }
    }
  })

  it('this build\'s own record proves Linux x86-64 and no other kind, so the tool is offered there and nowhere else', () => {
    const offeredKinds = KINDS.filter((k) => remoteReviewOffered(TARGET, hostOf(machineOf(k.os, k.arch)))).map((k) => k.row?.id ?? k.label)
    expect(offeredKinds).toEqual(['linux-x64'])
    const claudeKinds = KINDS.filter((k) => remoteClaudeReviewOffered(TARGET, hostOf(machineOf(k.os, k.arch)))).map((k) => k.row?.id ?? k.label)
    expect(claudeKinds).toEqual(['linux-x64'])
  })

  it('a review asked for by name where it is not offered is still refused, before anything is read or run, and the refusal names the kind', async () => {
    for (const k of KINDS.filter((x) => !remoteReviewOffered(TARGET, hostOf(machineOf(x.os, x.arch))))) {
      const m = machineOf(k.os, k.arch)
      for (const asked of [await codexAsks(m), await claudeAsks(m)]) {
        expect(asked.stoppedAtProof, k.label).toBe(true)
        expect(asked.text, k.label).toContain(k.row ? `reviews on ${k.row.name} machines have not been proven yet` : 'machines have not been proven yet')
        expect(asked.read, k.label).not.toHaveBeenCalled()
        expect(asked.run, k.label).not.toHaveBeenCalled()
      }
    }
  })

  it('where it is offered the review gets past the proof: it reads the change there', async () => {
    const m = machineOf('Linux', 'x86_64')
    for (const asked of [await codexAsks(m), await claudeAsks(m)]) {
      expect(asked.stoppedAtProof).toBe(false)
      expect(asked.read).toHaveBeenCalledTimes(1)
    }
  })

  it('a proof is not enough: the assistant must still be found on the machine, and the session must be registered', () => {
    const m = machineOf('Linux', 'x86_64')
    const noCodex = { ...m, codex: undefined } as RemoteMachineRecord
    const noClaude = { ...m, claudePath: null } as RemoteMachineRecord
    expect(remoteReviewOffered(TARGET, hostOf(noCodex), EVERY_ROW_PROVEN)).toBe(false)
    expect(remoteClaudeReviewOffered(TARGET, hostOf(noClaude), EVERY_ROW_PROVEN)).toBe(false)
    expect(remoteReviewOffered(null, hostOf(m), EVERY_ROW_PROVEN)).toBe(false)
    expect(remoteClaudeReviewOffered(null, hostOf(m), EVERY_ROW_PROVEN)).toBe(false)
    expect(remoteReviewOffered(TARGET, null, EVERY_ROW_PROVEN)).toBe(false)
    expect(remoteClaudeReviewOffered(TARGET, null, EVERY_ROW_PROVEN)).toBe(false)
    // A machine that is no longer on the list is not offered it either.
    expect(remoteReviewOffered({ did: 'ffffffffffffffffffffffffffffffff', cwd: '/x' }, hostOf(m), EVERY_ROW_PROVEN)).toBe(false)
  })

  it('the beta.42 changelog line says what the agent meets: the tool is not there, and no reply says why', () => {
    const line = changelog.find((e) => e.version === '2.1.3-beta.42')!.changes.find((c) => c.description.startsWith('A review is offered to a session on a machine only where'))!
    expect(line, 'the D21 line is in the beta.42 entry').toBeDefined()
    expect(line.description).not.toContain('it still says why')
    expect(line.description).toContain('does not have the tool')
  })

  it('a record or a machine that throws offers nothing and does not throw', () => {
    const boom = { machine: () => { throw new Error('the list is gone') } }
    expect(remoteReviewOffered(TARGET, boom)).toBe(false)
    expect(remoteClaudeReviewOffered(TARGET, boom)).toBe(false)
  })
})
