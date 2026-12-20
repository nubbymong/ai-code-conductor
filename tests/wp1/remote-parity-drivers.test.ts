// The controls of the provider drivers of the remote parity test (2.1.3-beta.42, ADR-067). The parity test itself
// (tests/unit/architecture/remote-parity.test.ts) names no assistant; what must be held about the drivers (tests/wp1/
// remote-parity-drivers.ts) lives here, in the folder the legacy-assistant manifest leaves out.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../unit/architecture/renderer-scan'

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
