// The sign-in guard (owner, 12 Dec 2026): the pure parts of the CI case that
// asks whether a CLI's own browser launch runs BROWSER in the app's form
// (browser-recorder-lib.ts). Nothing here writes a file or starts anything.
import { describe, it, expect } from 'vitest'
import { recorderSource, recorderBrowserValue, browserLaunchVerdict, browserExpectation, printedHttpsLink } from './browser-recorder-lib'

describe('the browser recorder (the sign-in guard conformance case)', () => {
  it('the script writes its arguments to the file it names, as JSON, and nothing else', () => {
    const src = recorderSource('/tmp/r x/"q".json')
    expect(src).toContain(JSON.stringify('/tmp/r x/"q".json'))
    expect(src).toContain('process.argv.slice(2)')
    expect(src).not.toMatch(/child_process|spawn|exec|open\(/)
  })

  it('BROWSER in the app\'s form: the program, one space, the script', () => {
    expect(recorderBrowserValue('/usr/bin/node', '/tmp/a/rec.cjs', 'linux')).toBe('/usr/bin/node /tmp/a/rec.cjs')
    expect(recorderBrowserValue('C:\\node\\node.exe', 'C:\\t\\rec.cjs', 'win32')).toBe('C:\\node\\node.exe C:\\t\\rec.cjs')
  })

  it('a part the form would split or expand: no value', () => {
    expect(recorderBrowserValue('/opt/my node/node', '/tmp/rec.cjs', 'linux')).toBeNull()
    expect(recorderBrowserValue('/usr/bin/node', '/tmp/%s.cjs', 'darwin')).toBeNull()
    expect(recorderBrowserValue('/usr/bin/node', '/tmp/a:b.cjs', 'linux')).toBeNull()
    expect(recorderBrowserValue('', '/tmp/rec.cjs', 'linux')).toBeNull()
  })

  it('the record: not called, called with a link (bare or quoted), called with none', () => {
    expect(browserLaunchVerdict(null)).toEqual({ called: false, args: 0, https: false })
    expect(browserLaunchVerdict(JSON.stringify(['https://example.org/oauth?x=1']))).toEqual({ called: true, args: 1, https: true })
    expect(browserLaunchVerdict(JSON.stringify(['"https://example.org/oauth?x=1"']))).toEqual({ called: true, args: 1, https: true })
    expect(browserLaunchVerdict(JSON.stringify(['http://localhost:1455/x']))).toEqual({ called: true, args: 1, https: false })
    expect(browserLaunchVerdict('not json')).toEqual({ called: true, args: 0, https: false })
    expect(browserLaunchVerdict(JSON.stringify({ a: 1 }))).toEqual({ called: true, args: 0, https: false })
  })

  it('the expectation: the table\'s for the system, turned over when proving red', () => {
    const table = { linux: true }
    expect(browserExpectation(table, 'linux', false)).toBe(true)
    expect(browserExpectation(table, 'darwin', false)).toBe(false)
    expect(browserExpectation(table, 'win32', false)).toBe(false)
    expect(browserExpectation(table, 'linux', true)).toBe(false)
    expect(browserExpectation(table, 'win32', true)).toBe(true)
    expect(browserExpectation({}, 'linux', false)).toBe(false)
  })

  it('a printed link is noticed, never returned', () => {
    expect(printedHttpsLink('Open https://example.org/x to sign in')).toBe(true)
    expect(printedHttpsLink('Starting local login server on http://localhost:1455.')).toBe(false)
  })
})
