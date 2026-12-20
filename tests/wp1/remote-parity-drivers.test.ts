// The controls of the provider drivers of the remote parity test (2.1.3-beta.42, ADR-067). The parity test itself
// (tests/unit/architecture/remote-parity.test.ts) names no assistant; what must be held about the drivers (tests/wp1/
// remote-parity-drivers.ts) lives here, in the folder the legacy-assistant manifest leaves out.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../unit/architecture/renderer-scan'
import { codexRemoteStartNames } from './remote-parity-drivers'

const drivers = readFileSync(join(ROOT, 'tests/wp1/remote-parity-drivers.ts'), 'utf8')

describe('the drivers read syntax trees through the one walker the architecture tests have', () => {
  it('walk and keyName come from renderer-scan, in one import line, and no second keyName is written', () => {
    const imports = drivers.match(/from '\.\.\/unit\/architecture\/renderer-scan'/g) ?? []
    expect(imports, 'the drivers import from renderer-scan in one line').toHaveLength(1)
    expect(drivers, 'walk is imported from renderer-scan').toMatch(/import \{[^}]*\bwalk\b[^}]*\} from '\.\.\/unit\/architecture\/renderer-scan'/)
    expect(drivers, 'keyName is imported from renderer-scan').toMatch(/import \{[^}]*\bkeyName\b[^}]*\} from '\.\.\/unit\/architecture\/renderer-scan'/)
    expect(drivers.match(/(?:const|function)\s+keyName\b/g) ?? [], 'a second keyName is written here').toEqual([])
  })

  it('no reader walks a tree by hand (a loop over the keys of a node)', () => {
    expect(drivers.match(/Object\.keys\((?:n|node)\)/g) ?? [], 'a reader walks a syntax tree by hand: write it as a walk callback').toEqual([])
  })
})

describe('a local -c key names a remote one only on a boundary', () => {
  /** A launch with only the arguments the reader looks at. */
  const launchOf = (args: string[]): Parameters<typeof codexRemoteStartNames>[0] => ({ first: { args }, spec: { env: {} } }) as never

  it('the same key, and a key under a local one (a dot after it), take the local key; a key that only starts with it keeps its own', () => {
    const flags = codexRemoteStartNames(
      launchOf(['-c', 'project_root_markers=[]', '-c', 'mcp_servers.tool.url=x', '-c', 'model_reasoning_effort=high', '-c', 'model=m']),
      ['project_root_markers', 'mcp_servers', 'model'],
    ).flags
    expect(flags, 'the same key').toContain('-c project_root_markers')
    expect(flags, 'a key under a local one: its first part, then a dot').toContain('-c mcp_servers')
    expect(flags, 'a longer name that merely starts with a local key is its own key').toContain('-c model_reasoning_effort')
    expect(flags, 'the local key itself').toContain('-c model')
  })

  it('a local key built from a name (it ends in a dot) takes every remote key under it', () => {
    const flags = codexRemoteStartNames(launchOf(['-c', 'mcp_servers.alpha.url=x', '-c', 'mcp_servers_other.url=y']), ['mcp_servers.']).flags
    expect(flags).toContain('-c mcp_servers.')
    expect(flags, 'a different name that shares the letters before the dot').toContain('-c mcp_servers_other.url')
  })
})
