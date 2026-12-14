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
