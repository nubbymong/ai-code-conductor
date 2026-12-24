// @vitest-environment node
//
// 2.1.3-beta.43 (FLT43 PR 6): a utility process's post to a parent that has
// gone. While the app quits, the main process may be gone before a worker's
// last word; a post to it then threw, on whatever path was posting (a timer, a
// pass over the files), with nothing left to catch it. Every utility process of
// the app that posts to the main process (the two workers and the Hooks
// Gateway's) is loaded here as Electron runs it, with `process.parentPort`
// there when the module loads.
import { describe, it, expect, vi, afterEach } from 'vitest'

type Port = { postMessage: (msg: unknown) => void }
const made = vi.hoisted(() => ({ ports: [] as Port[] }))

vi.mock('../../../src/main/utility-post', async (orig) => {
  const real = await orig<typeof import('../../../src/main/utility-post')>()
  return {
    quietPost: (port: Port) => {
      made.ports.push(port)
      return real.quietPost(port)
    },
  }
})

import { quietPost } from '../../../src/main/utility-post'

afterEach(() => {
  delete (process as unknown as { parentPort?: unknown }).parentPort
  made.ports.length = 0
})

async function loadAsAUtilityProcess(load: () => Promise<unknown>): Promise<Port> {
  const port = { on: vi.fn(), postMessage: vi.fn() }
  Object.defineProperty(process, 'parentPort', { configurable: true, value: port })
  vi.resetModules()
  await load()
  expect(port.on, 'the worker listens to its parent').toHaveBeenCalled()
  return port
}

describe('a post to a main process that has gone', () => {
  it('is dropped, never thrown, and a post that can be made is made', () => {
    const gone = quietPost({ postMessage: () => { throw new Error('the parent has gone') } })
    expect(() => gone({ type: 'pong' })).not.toThrow()

    const heard: unknown[] = []
    quietPost({ postMessage: (m: unknown) => { heard.push(m) } })({ type: 'pong' })
    expect(heard).toEqual([{ type: 'pong' }])
  })

  it('the transcripts worker posts to its parent that way', async () => {
    made.ports.length = 0
    const port = await loadAsAUtilityProcess(() => import('../../../src/main/logging/transcripts-worker'))
    expect(made.ports).toEqual([port])
  })

  it('the tokenomics worker posts to its parent that way', async () => {
    made.ports.length = 0
    const port = await loadAsAUtilityProcess(() => import('../../../src/main/tokenomics/tokenomics-worker'))
    expect(made.ports).toEqual([port])
  })

  it('the Hooks Gateway\'s process posts to its parent that way', async () => {
    made.ports.length = 0
    vi.useFakeTimers() // the host's own one-second beat starts as it loads
    try {
      const port = await loadAsAUtilityProcess(() => import('../../../src/main/services/hooks-host'))
      expect(made.ports).toEqual([port])
    } finally {
      vi.useRealTimers()
    }
  })
})
