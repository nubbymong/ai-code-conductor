// @vitest-environment jsdom
/**
 * The Local Git section when the changed files of a project are not read: the sentence stands in place of the
 * lists, and nothing counts it as no change.
 */
import React from 'react'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { LocalGitState } from '../../../src/shared/github-types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/githubStore', () => {
  const state = { sessionStates: {}, setSectionCollapsed: vi.fn() }
  const useGitHubStore: any = (selector: (s: typeof state) => unknown) => selector(state)
  useGitHubStore.getState = () => state
  return { useGitHubStore }
})

const { default: LocalGitSection } = await import('../../../src/renderer/components/github/sections/LocalGitSection')

const SENTENCE = 'Changed files are not shown here, because this project sets a git filter this panel does not read. Run git status in the session to see them.'
const state = (over: Partial<LocalGitState> = {}): LocalGitState => ({
  branch: 'main', ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], stashCount: 0,
  recentCommits: [{ sha: 'abc1234', subject: 'a subject', at: 0 }], ...over,
})

let root: Root | null = null
let box: HTMLDivElement | null = null
function draw(s: LocalGitState): HTMLDivElement {
  box = document.createElement('div')
  document.body.appendChild(box)
  root = createRoot(box)
  act(() => { root!.render(<LocalGitSection sessionId="s1" cwd="/repo" read={{ state: s, notRead: false }} />) })
  return box
}
afterEach(() => {
  act(() => { root?.unmount() })
  box?.remove()
  root = null
  box = null
})

const header = (el: HTMLElement) => el.querySelector('[data-testid="github-toggle-localGit"]')!.textContent ?? ''

describe('Local Git section: changed files that are not read', () => {
  it('says so in place of the files, and the header does not call the project clean', () => {
    const el = draw(state({ filesNotShown: true }))
    expect(el.textContent).toContain(SENTENCE)
    expect(header(el)).not.toContain('clean')
    expect(header(el)).not.toContain('changes')
    expect(el.textContent).toContain('a subject')
    expect(el.textContent).toContain('main')
  })

  it('a project whose files are read says clean, and nothing about filters', () => {
    const el = draw(state())
    expect(header(el)).toContain('clean')
    expect(el.textContent).not.toContain('not shown here')
  })

  it('a project with submodules: clean says what it leaves out', () => {
    expect(header(draw(state({ submodulesNotRead: true })))).toContain('clean, submodules not read')
  })

  it('a project with submodules and changes of its own: the count alone', () => {
    const el = draw(state({ submodulesNotRead: true, unstaged: ['a.ts'] }))
    expect(header(el)).toContain('1 changes')
    expect(header(el)).not.toContain('submodules')
  })
})
