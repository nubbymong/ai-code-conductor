import { create } from 'zustand'
import type { MemoryFile, MemoryProject } from '../../shared/types'
import type { AccountMemories, AccountMemoryFile, MemoryScanWithAccounts } from '../../shared/account-memories'

// NOTE: the scanner still emits `warnings` in MemoryScanResult (oversized /
// missing MEMORY.md), but the rebuilt page derives index health from
// projects[].memoryMdLines instead — so the store no longer holds them.

interface MemoryState {
  // Data
  projects: MemoryProject[]
  memories: MemoryFile[]
  /** WP2 PR 4, P4.4: each provider account's own memories (an account
   *  folder's memories), apart from Claude's shared store above. */
  accountMemories: AccountMemories[]
  totalSize: number
  scannedAt: number

  // UI state
  loading: boolean
  error: string | null
  selectedProject: string | null // projectDir or null for all
  selectedMemoryId: string | null
  searchQuery: string
  selectedContent: string | null // content of selected memory

  // Drilldown filter/sort state
  scopeFilter: 'all' | 'active30d' | 'stale'
  typeFilter: string | null
  sortBy: 'modified' | 'size' | 'name'
  sortDir: 'asc' | 'desc'

  // Actions
  scan: () => Promise<void>
  selectProject: (dir: string | null) => void
  selectMemory: (id: string | null) => Promise<void>
  setSearch: (query: string) => void
  deleteMemory: (id: string) => Promise<void>
  setScopeFilter: (f: 'all' | 'active30d' | 'stale') => void
  setTypeFilter: (t: string | null) => void
  setSort: (k: 'modified' | 'size' | 'name') => void
}

/** A memory by id: Claude's store first, then the accounts' own files. */
export function findMemory(
  state: { memories: MemoryFile[]; accountMemories?: AccountMemories[] },
  id: string,
): MemoryFile | AccountMemoryFile | undefined {
  return state.memories.find((m) => m.id === id)
    ?? (state.accountMemories ?? []).flatMap((a) => a.files).find((m) => m.id === id)
}

export const useMemoryStore = create<MemoryState>((set, get) => ({
  projects: [],
  memories: [],
  accountMemories: [],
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

  scan: async () => {
    set({ loading: true, error: null })
    try {
      const result: MemoryScanWithAccounts = await window.electronAPI.memory.scan()
      set({
        projects: result.projects,
        memories: result.memories,
        accountMemories: Array.isArray(result.accountMemories) ? result.accountMemories : [],
        totalSize: result.totalSize,
        scannedAt: result.scannedAt,
        loading: false,
      })
    } catch (err) {
      set({ loading: false, error: String(err) })
    }
  },

  selectProject: (dir) => {
    set({ selectedProject: dir, selectedMemoryId: null, selectedContent: null, typeFilter: null })
  },

  selectMemory: async (id) => {
    if (!id) {
      set({ selectedMemoryId: null, selectedContent: null })
      return
    }
    const mem = findMemory(get(), id)
    if (!mem) return
    set({ selectedMemoryId: id, selectedContent: null })
    try {
      const content = await window.electronAPI.memory.read(mem.path)
      // Only update if still selected (user may have clicked elsewhere)
      if (get().selectedMemoryId === id) {
        set({ selectedContent: content })
      }
    } catch {
      set({ selectedContent: '(Failed to read file)' })
    }
  },

  setSearch: (query) => set({ searchQuery: query }),

  deleteMemory: async (id) => {
    const mem = findMemory(get(), id)
    if (!mem) return
    try {
      await window.electronAPI.memory.delete(mem.path)
      // Remove from local state and re-scan
      set({ selectedMemoryId: null, selectedContent: null })
      get().scan()
    } catch (err) {
      console.error('[memoryStore] Delete failed:', err)
    }
  },

  setScopeFilter: (f) => set({ scopeFilter: f }),

  setTypeFilter: (t) => set({ typeFilter: t }),

  setSort: (k) => {
    const { sortBy, sortDir } = get()
    if (k === sortBy) {
      set({ sortDir: sortDir === 'desc' ? 'asc' : 'desc' })
    } else {
      set({ sortBy: k, sortDir: 'desc' })
    }
  },
}))
