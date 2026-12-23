// @vitest-environment jsdom
/**
 * The places that wait, drawn in their waiting state (#823, WAIT42 PR 3): the lighter components (a panel, a drawer,
 * a dialog with a press in it). Each shows the part, in the form the registry (waiting-places.test.tsx) names, with
 * the word the place has, the light running, and none of the old looks. A place that is not drawn here is drawn by
 * another waiting-places file; the registry says which.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import React from 'react'
import { act } from 'react'
import { startKit, putApi, expectPart, type Kit } from './waiting-places-kit'

let kit: Kit
afterEach(() => { kit.end() })

describe('a panel or a drawer that asks main', () => {
  it('the Git panel, local git: an edge on its row, asked and not answered', async () => {
    kit = startKit()
    putApi({ github: { getLocalGit: () => new Promise(() => undefined) } })
    const LocalGitSection = (await import('../../../src/renderer/components/github/sections/LocalGitSection')).default
    const { useLocalGitRead } = await import('../../../src/renderer/hooks/useLocalGitRead')
    const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')
    // The section with nothing to show is folded until it is opened.
    useGitHubStore.setState({ sessionStates: { s1: { collapsedSections: { localGit: false } } } } as never)
    // The panel's one read of the session's git asks main, and main has not answered: the section draws what it is given.
    const Panel = (): React.ReactElement => <LocalGitSection sessionId="s1" cwd="/repo" read={useLocalGitRead('s1', '/repo')} />
    await kit.draw(<Panel />)
    await kit.tick(300)
    expectPart(kit.host, 'edge', 'Loading', 'local-git-wait')
  })

  it('the memory drawer: a column while the file is read', async () => {
    kit = startKit()
    putApi()
    const MemoryReadingDrawer = (await import('../../../src/renderer/components/memory/MemoryReadingDrawer')).default
    const memory = { name: 'm.md', path: '/p/m.md', project: 'p', type: 'user', hasFrontmatter: false, size: 10, modified: 0 }
    await kit.draw(<MemoryReadingDrawer memory={memory as never} content={null} onClose={() => undefined} />)
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Loading', 'memory-wait')
  })
})

const press = async (el: Element | null): Promise<void> => {
  expect(el, 'the control to press').not.toBeNull()
  await act(async () => { (el as HTMLElement).click() })
}

describe('a dialog or a card with a press in it', () => {
  it('the saved screen of a canvas run: a column while its picture is read', async () => {
    kit = startKit()
    putApi({ canvas: { evidenceRead: () => new Promise(() => undefined) } })
    const { CanvasEvidenceRecall } = await import('../../../src/renderer/components/CanvasEvidenceRecall')
    const note = { id: 'n1', reviewId: 'R1', scope: 'general', note: 'a note', versionId: 'v1', state: 'open', evidence: { shotPath: 'reviews/evidence/n1.png', width: 800, height: 600, stamp: { capturedAt: '2026-08-29T16:44:02.000Z', route: '/', title: 'T', viewport: { width: 800, height: 600, scrollX: 0, scrollY: 0, dpr: 1, zoom: 1 }, dialogs: [], fields: [] }, trail: [] } }
    const version = { id: 'v1', mode: 'uat', createdAt: '2026-08-29T10:00:00Z', source: { mode: 'uat', distRoot: 'C:/b', entry: 'index.html', buildLabel: '1' }, verdict: { state: 'rejected', at: '2026-08-29T17:00:00Z', by: 'user' } }
    await kit.draw(<CanvasEvidenceRecall sessionId="s1" canvasId="c1" version={version as never} packName="Pack" verdict="FAILED" notes={[note] as never} observations={false} backLabel="Library" onBack={() => undefined} onClose={() => undefined} />)
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Loading the saved screen', 'canvas-recall-wait')
  })

  it('the GitHub settings: a column until the config has been read', async () => {
    kit = startKit()
    putApi()
    const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')
    useGitHubStore.setState({ config: null, loadConfig: async () => undefined, saveError: null } as never)
    const GitHubConfigTab = (await import('../../../src/renderer/components/github/config/GitHubConfigTab')).default
    await kit.draw(<GitHubConfigTab />)
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Loading GitHub config', 'github-config-wait')
  })

  it('Delete in the Transcripts delete dialog: the button keeps its label and the line runs on its edge, the word for a reader alone', async () => {
    kit = startKit()
    putApi()
    const { DeleteDialog } = await import('../../../src/renderer/components/logs/DeleteDialog')
    await kit.draw(<DeleteDialog all={false} name="A conversation" busy failed={null} onConfirm={() => undefined} onCancel={() => undefined} />)
    const wait = expectPart(kit.host, 'edge', 'Deleting', 'logs-delete-wait')
    // The button says Delete the whole time, so the part says the busy word for a reader and draws no second word.
    expect(kit.q('[data-testid="logs-delete-confirm"]')!.textContent).toContain('Delete')
    expect(wait.querySelector('output')!.className).toMatch(/\bsr-only\b/)
  })

  it('the old card to resume sessions: Refresh draws the line along its own edge', async () => {
    kit = startKit()
    putApi()
    const ResumeSessionsPrompt = (await import('../../../src/renderer/components/ResumeSessionsPrompt')).default
    await kit.draw(<ResumeSessionsPrompt sessions={[{ id: 'a', label: 'one' }]} onResume={() => undefined} onDontOpen={() => undefined} onRefresh={() => new Promise<void>(() => undefined)} />)
    await press(kit.q('button[aria-label="Refresh sessions"]'))
    const wait = expectPart(kit.host, 'edge', 'Refreshing', 'resume-refresh-wait')
    expect(wait.querySelector('output')!.className).toMatch(/\bsr-only\b/)
  })

  it('a captured command: the column while it prints nothing yet, and the running word on the dialog\'s edge', async () => {
    kit = startKit()
    putApi()
    const CapturedRunModal = (await import('../../../src/renderer/components/CapturedRunModal')).default
    await kit.draw(<CapturedRunModal runId="r1" label="Run it" command="echo hi" onClose={() => undefined} />)
    expectPart(kit.host, 'column', 'Waiting for output', 'captured-run-wait')
    expectPart(kit.host, 'edge', 'Running', 'captured-run-running')
  })

  it('Adopt on a machine: the dialog\'s button keeps the busy word and draws the line only', async () => {
    kit = startKit()
    const accountsAdopt = vi.fn(() => new Promise(() => undefined))
    putApi({ machines: { remote: { accountsAdopt } } })
    const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
    const HostSignInNotice = (await import('../../../src/renderer/components/HostSignInNotice')).default
    await kit.draw(<HostSignInNotice />)
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: 'did-1', machineName: 'Build box', profileIds: ['p2'] } as never) })
    await press(kit.q('[data-testid="host-adopt-run"]'))
    const line = kit.q('[data-testid="host-adopt-run"] [data-testid="host-adopt-wait"]')
    expect(line, 'the line on the button').not.toBeNull()
    expect(line!.getAttribute('data-wait-form')).toBe('edge')
    expect(line!.querySelector('.wt-light')).not.toBeNull()
    // The button changes its own word, so the line carries none.
    expect(line!.querySelector('output')).toBeNull()
    expect(kit.q('[data-testid="host-adopt-run"]')!.textContent).toContain('Adopting')
  })
})

describe('the lists of an open conversation', () => {
  it('Tools and Files while the detail is read: a column that says Loading', async () => {
    kit = startKit()
    putApi()
    const { ToolsList, FilesList } = await import('../../../src/renderer/components/logs/ConversationParts')
    await kit.draw(<ToolsList state={{ kind: 'loading' } as never} />)
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Loading', 'logs-part-wait')
    await kit.draw(<FilesList state={{ kind: 'loading' } as never} />)
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Loading', 'logs-part-wait')
  })
})

describe('a check or a sign-in that waits on main', () => {
  it('the GitHub device sign-in: a column, there at once because the user pressed for it, and its user-driven late point is long', async () => {
    kit = startKit()
    putApi({ github: { pollDeviceFlow: () => new Promise(() => undefined) } })
    const OAuthDeviceFlow = (await import('../../../src/renderer/components/github/config/OAuthDeviceFlow')).default
    await kit.draw(<OAuthDeviceFlow flow={{ flowId: 'f1', userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', interval: 5, expiresIn: 900 }} onDone={() => undefined} onCancel={() => undefined} />)
    const wait = expectPart(kit.host, 'column', 'Waiting for you to complete auth in the browser', 'gh-device-wait')
    // The user is the one acting: it is not late at 5 s, and it is at a minute.
    await kit.tick(5000)
    expect(wait.getAttribute('data-s')).toBe('work')
    await kit.tick(55_000)
    expect(wait.getAttribute('data-s')).toBe('late')
    expect(wait.querySelector('output')!.textContent).toBe('Still waiting for you to complete auth in the browser')
  })

  it('Claude Code check of the first-run step: a column there at once (the step opens on the check, the wait is its first word)', async () => {
    kit = startKit()
    putApi({ cli: { check: () => new Promise(() => undefined) }, accountProfiles: { globalEmail: () => new Promise(() => undefined) } })
    const { FindClaudeStep } = await import('../../../src/renderer/onboarding/FindClaudeStep')
    await kit.draw(<FindClaudeStep onNext={() => undefined} onBack={() => undefined} />)
    expectPart(kit.host, 'column', 'Checking for Claude Code', 'find-claude-wait')
  })

  it('the note that is decrypted: a column in the box where the text will be, after 300 ms', async () => {
    kit = startKit()
    putApi({ notes: { load: () => new Promise(() => undefined) } })
    const NoteDialog = (await import('../../../src/renderer/components/NoteDialog')).default
    await kit.draw(<NoteDialog note={{ id: 'n1', label: 'API keys', color: '#F9E2AF', createdAt: 1 } as never} configId="cfg" onSave={() => undefined} onCancel={() => undefined} />)
    expect(kit.q('[data-testid="note-decrypting-wait"] .wt-light'), 'nothing drawn yet').toBeNull()
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Decrypting', 'note-decrypting-wait')
  })

  it('the one-time transcript reset: the button keeps its busy word and the line runs on its edge', async () => {
    kit = startKit()
    putApi({ logsWipe: { confirm: () => new Promise(() => undefined) } })
    const LogsWipeModal = (await import('../../../src/renderer/components/LogsWipeModal')).default
    await kit.draw(<LogsWipeModal totalBytes={5 * 1024 * 1024 * 1024} onComplete={() => undefined} />)
    await press(kit.q('[data-testid="logs-wipe-wait"]') ?? [...kit.host.querySelectorAll('button')].find((b) => /Delete old transcripts/.test(b.textContent ?? '')) ?? null)
    const line = kit.q('[data-testid="logs-wipe-wait"]')
    expect(line, 'the line on the button').not.toBeNull()
    expect(line!.getAttribute('data-wait-form')).toBe('edge')
    expect(line!.querySelector('.wt-light')).not.toBeNull()
    // The button changed to its own busy word, so the part draws the line alone.
    expect(line!.querySelector('output')).toBeNull()
    expect([...kit.host.querySelectorAll('button')].some((b) => /Deleting/.test(b.textContent ?? ''))).toBe(true)
  })
})
