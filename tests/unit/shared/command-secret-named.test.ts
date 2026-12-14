/**
 * Named secrets for command buttons (2.1.3-beta.38): `{secret:NAME}` is a
 * token of its own, beside `{secret}`, and the scanner places it by the SAME
 * rules. One table, both tokens: every row of the measured placement table
 * (shared/command-secret, substituteSecretToken) is run once with `{secret}`
 * and once with `{secret:API}`, each resolved to its own reference, and must
 * come out the same shape. A row left literal for one is left literal for
 * the other, and the dialog's placement check refuses both.
 *
 * Fixture ids, names and refs are made up.
 */
import { describe, it, expect } from 'vitest'
import {
  COMMAND_SECRET_TOKEN, SECRET_NAME_PATTERN, namedSecretToken, secretTokensIn, holdsSecretToken,
  substituteSecretToken, substituteSecretTokens, secretPlacementProblem,
  NAMED_SECRETS_MAX, namedSecretsOf, commandSecretResolver, buildCommandLine,
  commandSecretIds, commandSecretKeys, droppedSecretKeys, commandHoldsSecret,
} from '../../../src/shared/command-secret'

const REF_OWN = '${env:CCC_CMD_SECRET_aa11}'
const REF_API = '${env:CCC_CMD_SECRET_bb22}'
const REF_DB = '${env:CCC_CMD_SECRET_cc33}'
/** The button's secrets: the unnamed one, API and DB. */
const resolve = (name: string | null): string | null => (name === null ? REF_OWN : name === 'API' ? REF_API : name === 'DB' ? REF_DB : null)

/** `T` is where the token goes, `R` its reference; `out` null: left exactly as written. */
type Row = { label: string; written: string; out: string | null; commandLine: boolean }
const ROWS: Row[] = [
  { label: 'a word of its own, quoted whole', written: '--out T', out: '--out "R"', commandLine: true },
  { label: 'a word with a suffix, quoted whole', written: '--out T.json', out: '--out "R.json"', commandLine: true },
  { label: 'a suffix of letters', written: 'x T_v2', out: 'x "R_v2"', commandLine: true },
  { label: 'a colon after it', written: 'x T:x', out: 'x "R:x"', commandLine: true },
  { label: 'a flag with an = sign', written: 'x --token=T', out: 'x "--token=R"', commandLine: true },
  { label: 'inside double quotes, bare', written: 'curl -H "Bearer T"', out: 'curl -H "Bearer R"', commandLine: true },
  { label: 'two in one word', written: 'x TT', out: 'x "RR"', commandLine: true },
  { label: 'word 0 of an arguments field is an argument', written: 'T', out: '"R"', commandLine: false },
  { label: 'just outside a closed quote: LEFT LITERAL', written: 'curl -H "Bearer"T', out: null, commandLine: true },
  { label: 'inside single quotes: LEFT LITERAL', written: "curl -H 'Bearer T'", out: null, commandLine: true },
  { label: 'the command word: LEFT LITERAL', written: 'T --help', out: null, commandLine: true },
  { label: 'after ; : LEFT LITERAL', written: 'cd .; T', out: null, commandLine: true },
  { label: 'after | : LEFT LITERAL', written: 'cd . | T', out: null, commandLine: true },
  { label: 'after && : LEFT LITERAL', written: 'cd . && T', out: null, commandLine: true },
  { label: 'after ; in an arguments field: LEFT LITERAL', written: '--x; T', out: null, commandLine: false },
  { label: 'on a second line: LEFT LITERAL', written: 'cd .\nT', out: null, commandLine: true },
  { label: 'in an unclosed quote: LEFT LITERAL', written: 'curl -H "Bearer T', out: null, commandLine: true },
  { label: 'a backslash anywhere: LEFT LITERAL', written: 'cd C:\\x\ncurl -H "Bearer T"', out: null, commandLine: true },
  { label: 'a backtick anywhere: LEFT LITERAL', written: 'echo `x\ncurl -H "Bearer T"', out: null, commandLine: true },
]
const TOKENS: Array<{ token: string; ref: string }> = [
  { token: COMMAND_SECRET_TOKEN, ref: REF_OWN },
  { token: '{secret:API}', ref: REF_API },
]

describe('one table, both tokens: {secret} and {secret:NAME} are placed by the same rules', () => {
  for (const { token, ref } of TOKENS) {
    for (const row of ROWS) {
      it(`${token}: ${row.label}`, () => {
        const text = row.written.split('T').join(token)
        const got = substituteSecretTokens(text, resolve, { isCommandLine: row.commandLine })
        const want = row.out === null ? text : row.out.split('R').join(ref)
        expect(got).toBe(want)
        // The dialog refuses exactly the rows left literal, and names the token as written.
        const problem = secretPlacementProblem(text, { isCommandLine: row.commandLine, counts: (n) => resolve(n) !== null })
        if (row.out === null) {
          expect(problem).not.toBeNull()
          expect(problem).toContain(token)
        } else {
          expect(problem).toBeNull()
        }
      })
    }
  }
})

describe('a named token resolves to its own reference', () => {
  it('each name to its own secret, never another\'s', () => {
    expect(substituteSecretTokens('deploy --api {secret:API} --db {secret:DB} --own {secret}', resolve, { isCommandLine: true }))
      .toBe(`deploy --api "${REF_API}" --db "${REF_DB}" --own "${REF_OWN}"`)
  })

  it('a name with no stored secret stays as written, and the rest of its word is placed as before', () => {
    expect(substituteSecretTokens('x --a {secret:OTHER}', resolve, { isCommandLine: true })).toBe('x --a {secret:OTHER}')
    expect(substituteSecretTokens('curl -H "{secret:OTHER} {secret:API}"', resolve, { isCommandLine: true }))
      .toBe(`curl -H "{secret:OTHER} ${REF_API}"`)
    // Not counted, so not refused: a name with no secret is a typo the line shows, not a placement.
    expect(secretPlacementProblem('{secret:OTHER} x', { isCommandLine: true, counts: (n) => resolve(n) !== null })).toBeNull()
  })

  it('names are matched exactly: case counts', () => {
    expect(substituteSecretTokens('x {secret:api}', resolve, { isCommandLine: true })).toBe('x {secret:api}')
  })

  it('what is not a name is not a token: it is left alone and refused nothing', () => {
    for (const text of ['x {secret:1abc}', 'x {secret:a-b}', 'x {secret:}', 'x {secret: API}', `x {secret:${'A'.repeat(33)}}`, 'x {Secret:API}']) {
      expect(substituteSecretTokens(text, () => REF_API, { isCommandLine: true }), text).toBe(text)
      expect(secretTokensIn(text), text).toEqual([])
    }
  })
})

describe('the terminal config\'s one secret takes no named token', () => {
  it('substituteSecretToken (one reference) fills {secret} only, as before', () => {
    expect(substituteSecretToken('run --a {secret:API} --b {secret}', REF_OWN, { isCommandLine: true }))
      .toBe(`run --a {secret:API} --b "${REF_OWN}"`)
  })

  it('the placement check counts {secret} only unless told otherwise', () => {
    expect(secretPlacementProblem("x '{secret:API}'", { isCommandLine: true })).toBeNull()
    expect(secretPlacementProblem("x '{secret}'", { isCommandLine: true })).not.toBeNull()
  })

  it('the escape refusal still catches a token whose brace the escape swallowed', () => {
    expect(secretPlacementProblem('x \\{secret:API}', { isCommandLine: true, counts: () => true })).toMatch(/backslash/)
  })
})

describe('the token and its name', () => {
  it('a name is a letter, then letters, digits or _, at most 32', () => {
    for (const ok of ['A', 'api', 'API_KEY', 'k8s_token2', 'A'.repeat(32)]) expect(SECRET_NAME_PATTERN.test(ok), ok).toBe(true)
    for (const bad of ['', '1a', '_a', 'a-b', 'a b', 'a.b', 'A'.repeat(33), 'é']) expect(SECRET_NAME_PATTERN.test(bad), bad).toBe(false)
  })

  it('the token a name is written as', () => {
    expect(namedSecretToken('API')).toBe('{secret:API}')
  })

  it('lists the tokens in a text, the unnamed as null, in order', () => {
    expect(secretTokensIn('a {secret:API} b {secret} {secret:DB}{secret:API}')).toEqual(['API', null, 'DB', 'API'])
    expect(holdsSecretToken('npm test')).toBe(false)
    expect(holdsSecretToken('npm test --t={secret:API}')).toBe(true)
    expect(holdsSecretToken('npm test {secret}')).toBe(true)
  })
})

describe('a button\'s named secrets, as read from a record of any shape', () => {
  const ok = { id: 'aa11', hasSecretArg: true, secrets: [{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }] }

  it('reads each well-formed entry, its id and name only, in order', () => {
    expect(namedSecretsOf(ok)).toEqual([{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }])
    // Nothing else of an entry is carried: a value someone wrote there is not read.
    expect(namedSecretsOf({ secrets: [{ id: 'bb22', name: 'API', value: 'not-a-real-value' }] })).toEqual([{ id: 'bb22', name: 'API' }])
  })

  it('an id that could not be a variable name is never read', () => {
    for (const id of ['', 'a-b', 'a b', '$(id)', 'x'.repeat(65), 7, null, undefined]) {
      expect(namedSecretsOf({ secrets: [{ id, name: 'API' }] }), String(id)).toEqual([])
    }
  })

  it('a name that is not one is never read', () => {
    for (const name of ['', '1a', 'a-b', 'A'.repeat(33), 7, null]) {
      expect(namedSecretsOf({ secrets: [{ id: 'bb22', name }] }), String(name)).toEqual([])
    }
  })

  it('a name or an id taken already is not read again: the first wins', () => {
    expect(namedSecretsOf({ secrets: [{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'API' }, { id: 'bb22', name: 'DB' }] }))
      .toEqual([{ id: 'bb22', name: 'API' }])
  })

  it('an entry whose id is the button\'s own would share the unnamed secret: not read', () => {
    expect(namedSecretsOf({ id: 'aa11', secrets: [{ id: 'aa11', name: 'API' }] })).toEqual([])
  })

  it('only the first 8 entries are read', () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({ id: `id${i}`, name: `N${i}` }))
    expect(NAMED_SECRETS_MAX).toBe(8)
    expect(namedSecretsOf({ secrets: nine }).map((s) => s.name)).toEqual(['N0', 'N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7'])
  })

  it('anything that is not a list of entries is none', () => {
    for (const secrets of [undefined, null, 'API', 7, { 0: { id: 'bb22', name: 'API' }, length: 1 }, [null, 'x', 7]]) {
      expect(namedSecretsOf({ secrets } as never), JSON.stringify(secrets)).toEqual([])
    }
    expect(namedSecretsOf(undefined)).toEqual([])
    expect(namedSecretsOf(null)).toEqual([])
  })
})

describe('buildCommandLine takes a resolver: what a press types for each secret', () => {
  const both = { id: 'aa11', hasSecretArg: true, secrets: [{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }] }

  it('the unnamed and each named token, each by its own reference', () => {
    expect(buildCommandLine('deploy', ['--own {secret}', '--api {secret:API}', '--db={secret:DB}'], commandSecretResolver(both, true)))
      .toBe('deploy --own "${env:CCC_CMD_SECRET_aa11}" --api "${env:CCC_CMD_SECRET_bb22}" "--db=${env:CCC_CMD_SECRET_cc33}"')
    expect(buildCommandLine('curl -H "X-Api: {secret:API}"', [], commandSecretResolver(both, false)))
      .toBe('curl -H "X-Api: ${CCC_CMD_SECRET_bb22}"')
  })

  it('a name never resolves to another secret\'s reference', () => {
    const r = commandSecretResolver(both, true)!
    expect(r('API')).toBe('${env:CCC_CMD_SECRET_bb22}')
    expect(r('DB')).toBe('${env:CCC_CMD_SECRET_cc33}')
    expect(r(null)).toBe('${env:CCC_CMD_SECRET_aa11}')
    expect(r('OTHER')).toBeNull()
  })

  it('{secret} is filled only when the button holds its unnamed secret', () => {
    const namedOnly = { id: 'aa11', secrets: [{ id: 'bb22', name: 'API' }] }
    expect(buildCommandLine('x', ['{secret}', '{secret:API}'], commandSecretResolver(namedOnly, true)))
      .toBe('x {secret} "${env:CCC_CMD_SECRET_bb22}"')
  })

  it('a button with no secret has no resolver, and every token is typed as written', () => {
    expect(commandSecretResolver({ id: 'aa11' }, true)).toBeNull()
    expect(commandSecretResolver({ id: 'aa11', hasSecretArg: 'yes', secrets: [] }, true)).toBeNull()
    expect(buildCommandLine('x', ['{secret}', '{secret:API}'], commandSecretResolver({ id: 'aa11' }, true))).toBe('x {secret} {secret:API}')
  })

  it('a reference is all a press can type: no resolver answer is anything but a reference', () => {
    const r = commandSecretResolver(both, true)!
    for (const name of [null, 'API', 'DB']) expect(r(name)).toMatch(/^\$\{env:CCC_CMD_SECRET_[A-Za-z0-9]+\}$/)
  })
})

describe('the one helper that lists a button\'s keys', () => {
  const both = { id: 'aa11', hasSecretArg: true, secrets: [{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }] }

  it('the ids of the secrets it holds: its own for the unnamed one, then each named one', () => {
    expect(commandSecretIds(both)).toEqual(['aa11', 'bb22', 'cc33'])
    expect(commandSecretIds({ ...both, hasSecretArg: undefined })).toEqual(['bb22', 'cc33'])
    expect(commandSecretIds({ id: 'a b', hasSecretArg: true })).toEqual([])
  })

  it('their keys, each <id>_cmdsecret, so the credential key pattern holds', () => {
    expect(commandSecretKeys(both)).toEqual(['aa11_cmdsecret', 'bb22_cmdsecret', 'cc33_cmdsecret'])
    for (const k of commandSecretKeys(both)) expect(k).toMatch(/^[A-Za-z0-9]{1,64}_cmdsecret$/)
  })

  it('withOwn: the button\'s own key even when its record holds no unnamed secret (a delete clears what a save may have left)', () => {
    expect(commandSecretKeys({ id: 'aa11' })).toEqual([])
    expect(commandSecretKeys({ id: 'aa11' }, { withOwn: true })).toEqual(['aa11_cmdsecret'])
    expect(commandSecretKeys({ id: 'aa11', secrets: [{ id: 'bb22', name: 'API' }] }, { withOwn: true })).toEqual(['aa11_cmdsecret', 'bb22_cmdsecret'])
    expect(commandSecretKeys(both, { withOwn: true })).toEqual(['aa11_cmdsecret', 'bb22_cmdsecret', 'cc33_cmdsecret'])
  })

  it('the keys a save drops: a secret removed, the unnamed one turned off, or every one when the save drops them', () => {
    expect(droppedSecretKeys(both, both)).toEqual([])
    expect(droppedSecretKeys(both, { ...both, secrets: [{ id: 'cc33', name: 'DB' }] })).toEqual(['bb22_cmdsecret'])
    // Renamed: the same id keeps its key.
    expect(droppedSecretKeys(both, { ...both, secrets: [{ id: 'bb22', name: 'KEY' }, { id: 'cc33', name: 'DB' }] })).toEqual([])
    expect(droppedSecretKeys(both, { ...both, hasSecretArg: undefined })).toEqual(['aa11_cmdsecret'])
    expect(droppedSecretKeys(both, { id: 'aa11', hasSecretArg: undefined, secrets: undefined })).toEqual(['aa11_cmdsecret', 'bb22_cmdsecret', 'cc33_cmdsecret'])
    // A save with no unnamed secret clears the button's own key, held or not, as every edit always has.
    expect(droppedSecretKeys({ id: 'aa11' }, { id: 'aa11' })).toEqual(['aa11_cmdsecret'])
  })

  it('whether a button holds any secret, unnamed or named', () => {
    expect(commandHoldsSecret(both)).toBe(true)
    expect(commandHoldsSecret({ id: 'aa11', secrets: [{ id: 'bb22', name: 'API' }] })).toBe(true)
    expect(commandHoldsSecret({ id: 'aa11', hasSecretArg: true })).toBe(true)
    expect(commandHoldsSecret({ id: 'aa11', hasSecretArg: false, secrets: [{ id: 'bad id', name: 'API' }] })).toBe(false)
    expect(commandHoldsSecret({ id: 'aa11' })).toBe(false)
  })
})
