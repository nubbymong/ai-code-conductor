// The DevToolsActivePort file of a browser started on a port the system gives.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { readDevtoolsEndpoint, removeDevtoolsPortFile, waitForDevtoolsEndpoint } from '../../../src/main/devtools-port-file'

const ID = '/devtools/browser/11111111-2222-3333-4444-555555555555'

describe('devtools-port-file', () => {
  let dir = ''
  const write = (text: string) => fs.writeFileSync(path.join(dir, 'DevToolsActivePort'), text)
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-port-file-')) })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('gives the port and the browser\'s own path, from both lines', async () => {
    write(`51234\n${ID}\n`)
    expect(await readDevtoolsEndpoint(dir)).toEqual({ port: 51234, path: ID })
    write(`51234\r\n${ID}\r\n`)
    expect(await readDevtoolsEndpoint(dir)).toEqual({ port: 51234, path: ID })
  })

  it('gives no path while the second line is not the browser\'s', async () => {
    for (const second of ['', '\n', '\n/devtools/page/abc', '\nws://elsewhere/devtools/browser/abc']) {
      write(`51234${second}`)
      expect(await readDevtoolsEndpoint(dir), second).toEqual({ port: 51234, path: null })
    }
  })

  it('gives nothing without a file, or without a port in it', async () => {
    expect(await readDevtoolsEndpoint(dir)).toBeNull()
    for (const text of ['', '\n', '0\n', '-1\n', '70000\n', '12.5\n', 'soon\n']) {
      write(text)
      expect(await readDevtoolsEndpoint(dir), JSON.stringify(text)).toBeNull()
    }
  })

  it('waits for the file, until the deadline or until it is told to stop', async () => {
    setTimeout(() => write(`51235\n${ID}\n`), 40)
    expect(await waitForDevtoolsEndpoint(dir, Date.now() + 5000, () => false, 10)).toEqual({ port: 51235, path: ID })
    await removeDevtoolsPortFile(dir)
    expect(await waitForDevtoolsEndpoint(dir, Date.now() + 60, () => false, 10)).toBeNull()
    const started = Date.now()
    expect(await waitForDevtoolsEndpoint(dir, started + 5000, () => true, 10)).toBeNull()
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('removes the file, and says nothing when there is none', async () => {
    write('51234\n')
    await removeDevtoolsPortFile(dir)
    expect(fs.existsSync(path.join(dir, 'DevToolsActivePort'))).toBe(false)
    await expect(removeDevtoolsPortFile(dir)).resolves.toBeUndefined()
  })
})
