import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useMemoryStore, findMemory } from '../../../src/renderer/stores/memoryStore'
import type { MemoryFile, MemoryProject, MemoryScanResult } from '../../../src/shared/types'

function makeMemory(overrides: Partial<MemoryFile> = {}): MemoryFile {
  return {
    id: 'mem-' + Math.random().toString(36).slice(2, 8),
    name: 'Test Memory',
    filename: 'test.md',
    project: 'test-project',
    projectDir: 'F--TEST-PROJECT',
    type: 'reference',
    description: 'A test memory file',
    size: 1024,
    modified: Date.now(),
    hasFrontmatter: false,
    path: '/mock/.claude/projects/F--TEST-PROJECT/memory/test.md',
    ...overrides,
  }
}

function makeProject(overrides: Partial<MemoryProject> = {}): MemoryProject {
  return {
    name: 'test-project',
    projectDir: 'F--TEST-PROJECT',
    fileCount: 3,
    totalSize: 4096,
    lastModified: Date.now(),
    types: { reference: 1, feedback: 2 },
    ...overrides,
  }
}

function getMockMemoryAPI() {
  return (window as any).electronAPI.memory
}

describe('memoryStore', () => {
  beforeEach(() => {
    useMemoryStore.setState({
      projects: [],
      memories: [],
      totalSize: 0,
      scannedAt: 0,
      loading: false,
      error: null,
      selectedProject: null,
      selectedMemoryId: null,
      searchQuery: '',
      selectedContent: null,
      scopeFilter: 'all',
      typeFilter: null,
      sortBy: 'modified',
      sortDir: 'desc',
    } as never)
    // Reset mocks
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('has empty projects and memories', () => {
      const state = useMemoryStore.getState()
      expect(state.projects).toEqual([])
      expect(state.memories).toEqual([])
    })

    it('has no loading or error', () => {
      const state = useMemoryStore.getState()
      expect(state.loading).toBe(false)
      expect(state.error).toBeNull()
    })

    it('has no selection state', () => {
      const state = useMemoryStore.getState()
      expect(state.selectedProject).toBeNull()
      expect(state.selectedMemoryId).toBeNull()
      expect(state.selectedContent).toBeNull()
    })

    it('has empty search', () => {
      expect(useMemoryStore.getState().searchQuery).toBe('')
    })
  })

  describe('scan', () => {
    it('calls electronAPI.memory.scan and updates state', async () => {
      const mockResult: MemoryScanResult = {
        projects: [makeProject()],
        memories: [makeMemory()],
        warnings: [{ level: 'info', message: 'Test warning' }],
        totalSize: 4096,
        scannedAt: 1234567890,
      }
      getMockMemoryAPI().scan.mockResolvedValueOnce(mockResult)

      await useMemoryStore.getState().scan()

      expect(getMockMemoryAPI().scan).toHaveBeenCalledOnce()
      const state = useMemoryStore.getState()
      expect(state.projects).toHaveLength(1)
      expect(state.memories).toHaveLength(1)
      expect(state.totalSize).toBe(4096)
      expect(state.scannedAt).toBe(1234567890)
      expect(state.loading).toBe(false)
      expect(state.error).toBeNull()
    })

    it('sets loading to true while scanning', async () => {
      let loadingDuringScan = false
      getMockMemoryAPI().scan.mockImplementationOnce(() => {
        loadingDuringScan = useMemoryStore.getState().loading
        return Promise.resolve({
          projects: [],
          memories: [],
          warnings: [],
          totalSize: 0,
          scannedAt: Date.now(),
        })
      })

      await useMemoryStore.getState().scan()
      expect(loadingDuringScan).toBe(true)
      expect(useMemoryStore.getState().loading).toBe(false)
    })

    it('sets error on scan failure', async () => {
      getMockMemoryAPI().scan.mockRejectedValueOnce(new Error('Scan failed'))

      await useMemoryStore.getState().scan()

      const state = useMemoryStore.getState()
      expect(state.loading).toBe(false)
      expect(state.error).toContain('Scan failed')
    })
  })

  describe('selectProject', () => {
    it('sets selectedProject and clears selectedMemory', () => {
      useMemoryStore.setState({ selectedMemoryId: 'mem-1', selectedContent: 'old content' })

      useMemoryStore.getState().selectProject('my-project')

      const state = useMemoryStore.getState()
      expect(state.selectedProject).toBe('my-project')
      expect(state.selectedMemoryId).toBeNull()
      expect(state.selectedContent).toBeNull()
    })

    it('allows setting to null for all projects', () => {
      useMemoryStore.setState({ selectedProject: 'my-project' })

      useMemoryStore.getState().selectProject(null)

      expect(useMemoryStore.getState().selectedProject).toBeNull()
    })
  })

  describe('selectMemory', () => {
    it('calls electronAPI.memory.read and sets content', async () => {
      const mem = makeMemory({ id: 'mem-abc', path: '/test/path.md' })
      useMemoryStore.setState({ memories: [mem] })
      getMockMemoryAPI().read.mockResolvedValueOnce('# Hello World')

      await useMemoryStore.getState().selectMemory('mem-abc')

      expect(getMockMemoryAPI().read).toHaveBeenCalledWith('/test/path.md')
      const state = useMemoryStore.getState()
      expect(state.selectedMemoryId).toBe('mem-abc')
      expect(state.selectedContent).toBe('# Hello World')
    })

    it('clears selection when called with null', async () => {
      useMemoryStore.setState({ selectedMemoryId: 'mem-1', selectedContent: 'content' })

      await useMemoryStore.getState().selectMemory(null)

      const state = useMemoryStore.getState()
      expect(state.selectedMemoryId).toBeNull()
      expect(state.selectedContent).toBeNull()
    })

    it('does nothing for unknown memory id', async () => {
      useMemoryStore.setState({ memories: [makeMemory({ id: 'mem-1' })] })

      await useMemoryStore.getState().selectMemory('nonexistent')

      expect(getMockMemoryAPI().read).not.toHaveBeenCalled()
    })

    it('sets fallback content on read failure', async () => {
      const mem = makeMemory({ id: 'mem-fail' })
      useMemoryStore.setState({ memories: [mem] })
      getMockMemoryAPI().read.mockRejectedValueOnce(new Error('Read error'))

      await useMemoryStore.getState().selectMemory('mem-fail')

      expect(useMemoryStore.getState().selectedContent).toBe('(Failed to read file)')
    })
  })

  describe('setSearch', () => {
    it('updates searchQuery', () => {
      useMemoryStore.getState().setSearch('feedback')

      expect(useMemoryStore.getState().searchQuery).toBe('feedback')
    })

    it('can clear search', () => {
      useMemoryStore.setState({ searchQuery: 'old' })

      useMemoryStore.getState().setSearch('')

      expect(useMemoryStore.getState().searchQuery).toBe('')
    })
  })

  describe('deleteMemory', () => {
    it('calls electronAPI.memory.delete and triggers rescan', async () => {
      const mem = makeMemory({ id: 'mem-del', path: '/test/del.md' })
      useMemoryStore.setState({
        memories: [mem],
        selectedMemoryId: 'mem-del',
        selectedContent: 'content',
      })

      await useMemoryStore.getState().deleteMemory('mem-del')

      expect(getMockMemoryAPI().delete).toHaveBeenCalledWith('/test/del.md')
      expect(getMockMemoryAPI().scan).toHaveBeenCalled()
      const state = useMemoryStore.getState()
      expect(state.selectedMemoryId).toBeNull()
      expect(state.selectedContent).toBeNull()
    })

    it('does nothing for unknown memory id', async () => {
      useMemoryStore.setState({ memories: [makeMemory({ id: 'mem-1' })] })

      await useMemoryStore.getState().deleteMemory('nonexistent')

      expect(getMockMemoryAPI().delete).not.toHaveBeenCalled()
    })
  })

  describe('filter/sort state', () => {
    it('drilldown filters/sort defaults + setters', () => {
      const s = useMemoryStore.getState()
      expect(s.scopeFilter).toBe('all'); expect(s.typeFilter).toBeNull()
      expect(s.sortBy).toBe('modified'); expect(s.sortDir).toBe('desc')
      s.setScopeFilter('stale'); s.setTypeFilter('feedback'); s.setSort('size')
      const after = useMemoryStore.getState()
      expect(after.scopeFilter).toBe('stale'); expect(after.typeFilter).toBe('feedback')
      expect(after.sortBy).toBe('size'); expect(after.sortDir).toBe('desc')
      after.setSort('size')
      expect(useMemoryStore.getState().sortDir).toBe('asc')
    })
    // 2.1.3-beta.34 (lane MB, review round 1): the store no longer fetches a
    // project's recent sessions or writes frontmatter; both channels are gone.
    it('selectProject(projectDir) resets typeFilter and asks main for nothing', async () => {
      useMemoryStore.getState().setTypeFilter('feedback')
      useMemoryStore.getState().selectProject('F--X')
      await new Promise((r) => setTimeout(r, 0))
      expect(useMemoryStore.getState().typeFilter).toBeNull()
      expect(useMemoryStore.getState().selectedProject).toBe('F--X')
      expect(Object.keys(useMemoryStore.getState())).not.toContain('writeFrontmatter')
      for (const fn of Object.values(getMockMemoryAPI())) expect(fn).not.toHaveBeenCalled()
    })
  })
})

// [host] WP2 PR 4, P4.4 (row 55): each provider account's own memories, kept
// apart from Claude's store: scanned in, found by id for the reading drawer,
// and never given a frontmatter write.
describe('memoryStore: account memories', () => {
  const accountFile = {
    ...makeMemory({ id: 'acc-1', name: 'MEMORY', filename: 'MEMORY.md', project: '', projectDir: 'account:acct-1', path: '/realms/r1/memories/MEMORY.md' }),
    providerId: 'codex' as const, accountId: 'acct-1', relPath: 'MEMORY.md',
  }
  const accounts = [{ providerId: 'codex' as const, accountId: 'acct-1', external: false, state: 'present' as const, truncated: false, files: [accountFile] }]

  beforeEach(() => {
    useMemoryStore.setState({ memories: [], accountMemories: [], selectedMemoryId: null, selectedContent: null } as never)
    vi.clearAllMocks()
  })

  it('scan keeps the accounts\' memories apart from Claude\'s, and an older main without them reads as none', async () => {
    getMockMemoryAPI().scan.mockResolvedValueOnce({ projects: [], memories: [makeMemory()], warnings: [], totalSize: 0, scannedAt: 1, accountMemories: accounts })
    await useMemoryStore.getState().scan()
    expect(useMemoryStore.getState().memories).toHaveLength(1)
    expect(useMemoryStore.getState().accountMemories).toEqual(accounts)
    getMockMemoryAPI().scan.mockResolvedValueOnce({ projects: [], memories: [], warnings: [], totalSize: 0, scannedAt: 2 })
    await useMemoryStore.getState().scan()
    expect(useMemoryStore.getState().accountMemories).toEqual([])
  })

  it('selectMemory finds an account file by id and reads its path', async () => {
    useMemoryStore.setState({ accountMemories: accounts } as never)
    getMockMemoryAPI().read.mockResolvedValueOnce('# Memory')
    await useMemoryStore.getState().selectMemory('acc-1')
    expect(getMockMemoryAPI().read).toHaveBeenCalledWith('/realms/r1/memories/MEMORY.md')
    expect(useMemoryStore.getState().selectedContent).toBe('# Memory')
  })

  it('nothing writes frontmatter, to an account file or any other (2.1.3-beta.34: the action and its channel are gone)', () => {
    useMemoryStore.setState({ accountMemories: accounts } as never)
    expect((useMemoryStore.getState() as unknown as Record<string, unknown>).writeFrontmatter).toBeUndefined()
    expect((getMockMemoryAPI() as unknown as Record<string, unknown>).writeFrontmatter).toBeUndefined()
  })

  it('findMemory: Claude\'s store first, then the accounts', () => {
    const claude = makeMemory({ id: 'same' })
    const acct = { ...accountFile, id: 'same' }
    expect(findMemory({ memories: [claude], accountMemories: [{ ...accounts[0], files: [acct] }] }, 'same')).toBe(claude)
    expect(findMemory({ memories: [], accountMemories: accounts }, 'acc-1')).toBe(accountFile)
    expect(findMemory({ memories: [] }, 'acc-1')).toBeUndefined()
  })
})
