import { describe, it, expect } from 'vitest'
import { buildBrowserLaunchArgs } from '../../src/main/vision-manager'

describe('buildBrowserLaunchArgs (P2.7 CDP loopback bind)', () => {
  it('binds the CDP debug port to loopback only, on a port the system gives', () => {
    const args = buildBrowserLaunchArgs('/tmp/p', true)
    expect(args).toContain('--remote-debugging-port=0')
    expect(args.filter((a) => a.startsWith('--remote-debugging-port'))).toHaveLength(1)
    expect(args).toContain('--remote-debugging-address=127.0.0.1')
  })

  it('keeps user-data-dir + headless flags', () => {
    const args = buildBrowserLaunchArgs('/tmp/p', true)
    expect(args).toContain('--user-data-dir=/tmp/p')
    expect(args).toContain('--headless=new')
    expect(args).toContain('--disable-gpu')
  })

  it('suppresses first-run + default-browser prompts (no desktop-shortcut touching)', () => {
    const headed = buildBrowserLaunchArgs('/tmp/p', false)
    const headless = buildBrowserLaunchArgs('/tmp/p', true)
    for (const args of [headed, headless]) {
      expect(args).toContain('--no-first-run')
      expect(args).toContain('--no-default-browser-check')
    }
  })

  it('omits headless flags and appends the url when not headless', () => {
    const args = buildBrowserLaunchArgs('/tmp/p', false, 'https://example.com')
    expect(args).not.toContain('--headless=new')
    expect(args[args.length - 1]).toBe('https://example.com')
  })

  it('leaves out a start address that is no web page', () => {
    for (const url of ['file:///etc/hosts', 'data:text/html,<p>x</p>', 'chrome://settings/', 'view-source:http://example.com/', 'javascript:alert(1)', 'C:\\site\\index.html', 'example.com']) {
      const args = buildBrowserLaunchArgs('/tmp/p', true, url)
      expect(args.filter((a) => !a.startsWith('--')), url).toEqual([])
    }
  })

  it('takes a web page and the empty page as they are', () => {
    for (const url of ['http://example.com/', 'https://user:pass@example.com/x', 'http://localhost:5173/', 'about:blank', `http://example.com/${'a'.repeat(5000)}`]) {
      expect(buildBrowserLaunchArgs('/tmp/p', true, url).at(-1)).toBe(url)
    }
  })
})
