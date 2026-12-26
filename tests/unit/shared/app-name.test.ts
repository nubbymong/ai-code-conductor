// The name the app shows is the package's (package.json build.productName), filled in at build time as the
// version is (src/shared/app-name.ts): no screen and no message writes it out.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { APP_NAME, MAC_FILE_NAME } from '../../../src/shared/app-name'

const ROOT = resolve(__dirname, '..', '..', '..')
const read = (rel: string): string => readFileSync(resolve(ROOT, rel), 'utf-8')
const build = (JSON.parse(read('package.json')) as { build: { productName: string; mac: { executableName: string } } }).build
const productName = build.productName

describe('the name the app shows', () => {
  it("is the package's product name", () => {
    expect(productName).toBeTruthy()
    expect(APP_NAME).toBe(productName)
  })

  it("on a Mac's permission lists is the name of the file, which the package's executableName gives", () => {
    expect(MAC_FILE_NAME).toBe(build.mac.executableName)
  })

  it('is filled in by the build for the main process, the preload and the window', () => {
    const config = read('electron.vite.config.ts')
    // One define of it per target: main, preload, renderer.
    expect(config.match(/__APP_NAME__:\s*JSON\.stringify\(pkg\.build\.productName\)/g)).toHaveLength(3)
  })

  it('is not written out in the main process\'s start file: its titles, its dialogs and its boot line use the constant', () => {
    const index = read('src/main/index.ts')
    expect(index).not.toContain(productName)
    expect(index).toMatch(/import \{[^}]*\bAPP_NAME\b[^}]*\} from '\.\.\/shared\/app-name'/)
  })
})
