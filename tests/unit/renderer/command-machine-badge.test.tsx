// @vitest-environment jsdom
/**
 * The marks on the command row.
 *
 * harmonise-remote Phase 3 (owner, 2026-08-30) kept one machine badge, "this
 * PC" on the partner cluster; #86 (2.1.1) took it off every session type,
 * since the partner of an SSH session runs on the host; 2.1.3-beta.31 took
 * the agent cluster's mark away.
 *
 * Command buttons v1 (approved 2026-12-11, canvas b02fbd20; ADR-040, PR 2):
 *   - the one new mark: a button that runs on this computer, on a tab whose
 *     session runs on another machine, ends in the sidebar's here glyph
 *     (.cb-here, named This computer, ux id cb-mark-this-computer-<label>);
 *     none on a tab on this computer, where every button runs here;
 *   - one shell mark, Partner terminal, opens a band's command chips, in one
 *     cluster (cb-shell-mark-global / cb-shell-mark-session); no badge;
 *   - a command chip's hover on a far tab is its place only (This computer,
 *     or the machine by its name, never its address); no hover on a tab on
 *     this computer.
 */
import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { TargetMark, CommandChip } from '../../../src/renderer/components/command-bar/chips'
import { sessionCapabilities } from '../../../src/renderer/lib/session-capabilities'
import type { CustomCommand } from '../../../src/renderer/stores/commandStore'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SSH = { provider: 'claude', sessionType: 'ssh', configId: 'cfg', sshConfig: { host: '192.0.2.201', port: 22, username: 'pi', remotePath: '/' } } as never
const far = sessionCapabilities(SSH, 'pi5')
const farUnnamed = sessionCapabilities(SSH)
const near = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg' } as never)

let root: Root | null = null
let host: HTMLElement | null = null

function render(el: React.ReactElement): void {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(el))
}

afterEach(() => {
  if (root) act(() => root!.unmount())
  host?.remove()
  root = null
  host = null
})

const cmd = (over: Partial<CustomCommand> = {}): CustomCommand => ({ id: 'c', label: 'Lint', prompt: 'npm run lint', scope: 'global', kind: 'shell', target: 'partner', ...over })
const chip = (c: CustomCommand, caps: ReturnType<typeof sessionCapabilities>) => <CommandChip key={c.id} cmd={c} caps={caps} onClick={() => {}} onContextMenu={() => {}} />
const q = (sel: string) => host!.querySelector(sel)

describe('the here mark', () => {
  it('a here button on a far tab ends in the here mark, named This computer, the chip\'s last part', () => {
    render(chip(cmd({ place: 'here' }), far))
    const mark = q('[data-testid="command-here-mark"]')!
    expect(mark).not.toBeNull()
    expect(mark.getAttribute('role')).toBe('img')
    expect(mark.getAttribute('aria-label')).toBe('This computer')
    expect(mark.classList.contains('cb-here')).toBe(true)
    expect(mark.getAttribute('data-ux-id')).toBe('cb-mark-this-computer-lint')
    expect(mark.querySelector('svg')).not.toBeNull()
    expect(q('[data-testid="command-chip"]')!.lastElementChild).toBe(mark)
  })

  it('no mark on a button set to the session\'s machine, nor on a tab on this computer, nor on a prompt', () => {
    render(<>{chip(cmd(), far)}{chip(cmd({ id: 'h', place: 'here' }), near)}{chip(cmd({ id: 'p', kind: 'prompt', target: 'claude', place: 'here' }), far)}</>)
    expect(q('[data-testid="command-here-mark"]')).toBeNull()
  })
})

describe('a command chip\'s hover is its place, on a far tab only', () => {
  it('This computer, or the machine by its name', () => {
    render(<>{chip(cmd({ id: 'a', place: 'here' }), far)}{chip(cmd({ id: 'b' }), far)}</>)
    const [a, b] = Array.from(host!.querySelectorAll('[data-testid="command-chip"]'))
    expect(a.getAttribute('title')).toBe('This computer')
    expect(b.getAttribute('title')).toBe('pi5')
  })

  it('a machine with no name read is the session\'s machine, never its address', () => {
    render(chip(cmd(), farUnnamed))
    expect(q('[data-testid="command-chip"]')!.getAttribute('title')).toBe("Session's machine")
    expect(host!.innerHTML).not.toContain('192.0.2.201')
  })

  it('no hover on a tab on this computer, nor on a prompt', () => {
    render(<>{chip(cmd({ id: 'a', place: 'here' }), near)}{chip(cmd({ id: 'b' }), near)}{chip(cmd({ id: 'p', kind: 'prompt', target: 'claude' }), far)}</>)
    for (const c of Array.from(host!.querySelectorAll('[data-testid="command-chip"]'))) expect(c.hasAttribute('title')).toBe(false)
  })
})

describe('the shell mark', () => {
  it('one mark named Partner terminal, with its band\'s ux id, and no badge', () => {
    render(<><TargetMark kind="partner" caps={far} band="global" /><TargetMark kind="partner" caps={far} band="config" /></>)
    const marks = Array.from(host!.querySelectorAll('[data-testid="command-cluster-partner"]'))
    expect(marks.map((m) => m.getAttribute('title'))).toEqual(['Partner terminal', 'Partner terminal'])
    expect(marks.map((m) => m.getAttribute('aria-label'))).toEqual(['Partner terminal', 'Partner terminal'])
    expect(marks.map((m) => m.getAttribute('data-ux-id'))).toEqual(['cb-shell-mark-global', 'cb-shell-mark-session'])
    expect(q('[data-testid="command-machine-badge"]')).toBeNull()
    expect(host!.textContent).toBe('')
  })

  it('a terminal-only tab\'s own shell is This terminal', () => {
    render(<TargetMark kind="main-shell" caps={near} />)
    expect(q('[data-testid="command-cluster-main-shell"]')!.getAttribute('title')).toBe('This terminal')
  })

  it('no mark for the agent cluster or a page (2.1.3-beta.31)', () => {
    render(<><TargetMark kind="agent" caps={far} /><TargetMark kind="page" caps={far} /></>)
    expect(host!.innerHTML).toBe('')
  })

  it('says "this PC" nowhere', () => {
    render(<><TargetMark kind="partner" caps={far} band="global" />{chip(cmd({ place: 'here' }), far)}{chip(cmd({ id: 'b' }), near)}</>)
    expect(host!.innerHTML.toLowerCase()).not.toContain('this pc')
  })
})
