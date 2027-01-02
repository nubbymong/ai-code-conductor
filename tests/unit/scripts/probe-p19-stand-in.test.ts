// HOST QUARANTINE: starts probe P19's stand-in model endpoint, a node process that listens on the loopback. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi } from 'vitest'
import { spawn } from 'child_process'
import { join, resolve } from 'path'

const PROBES = resolve(__dirname, '../../../helper/probes')

describe('P19 stand-in: what a refused request is told', () => {
  it('the stand-in says a limit was reached to a request signed in with a token, and not to one with an API key', async () => {
    const child = spawn(process.execPath, [join(PROBES, 'p19-model-stand-in.cjs'), join(PROBES, 'p19-scenarios.json')], { stdio: ['pipe', 'pipe', 'inherit'] })
    try {
      const port = await new Promise<number>((done, failed) => {
        let out = ''
        child.stdout!.on('data', (c: Buffer) => {
          out += c.toString('utf8')
          const line = out.split('\n').find((l) => l.includes('"listening"'))
          if (line && out.includes('\n')) done((JSON.parse(line) as { port: number }).port)
        })
        child.on('exit', () => failed(new Error('the stand-in ended before it listened')))
      })
      const ask = (headers: Record<string, string>) => fetch(`http://127.0.0.1:${port}/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        // The typed message is not the last one: a CLI may put one of its own after it.
        body: JSON.stringify({ model: 'p19', stream: true, tools: [{}], messages: [{ role: 'user', content: 'p19 error 429 say anything' }, { role: 'user', content: 'a note of the CLI\'s own' }] }),
      })
      const token = await ask({ authorization: 'Bearer made-up-token' })
      const key = await ask({ 'x-api-key': 'made-up-key' })
      expect([token.status, token.headers.get('anthropic-ratelimit-unified-status')]).toEqual([429, 'rejected'])
      expect(Number(token.headers.get('anthropic-ratelimit-unified-reset'))).toBeGreaterThan(Date.now() / 1000)
      expect([key.status, key.headers.get('anthropic-ratelimit-unified-status')]).toEqual([429, null])
      await Promise.all([token.arrayBuffer(), key.arrayBuffer()])
    } finally {
      child.stdin!.end()
    }
  })
})
