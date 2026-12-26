// macOS names the app in its menu by Electron's app.name, the npm name ('claude-conductor', which stays: the userData folder and the kept
// sign-ins are tied to it), so the menu and every role that shows the app's name are given the program's display name.
import { describe, it, expect, vi, afterEach } from 'vitest'

const built = vi.hoisted(() => ({ template: [] as Array<{ label?: string; submenu?: Array<{ role?: string; label?: string }> }> }))
vi.mock('electron', () => ({
  Menu: {
    buildFromTemplate: (t: typeof built.template) => { built.template = t; return t },
    setApplicationMenu: vi.fn(),
  },
}))

import { buildAndSetAppMenu } from '../../../src/main/app-menu'
import { APP_NAME } from '../../../src/shared/app-name'

const platform = process.platform
const onPlatform = (p: NodeJS.Platform): void => { Object.defineProperty(process, 'platform', { value: p, configurable: true }) }

describe("the application menu's names", () => {
  afterEach(() => { onPlatform(platform) })

  it('on a Mac the first menu and About, Hide and Quit say the program name, not the npm name', () => {
    onPlatform('darwin')
    buildAndSetAppMenu()
    const app = built.template[0]
    expect(app.label).toBe(APP_NAME)
    const byRole = (role: string): string | undefined => app.submenu?.find((i) => i.role === role)?.label
    expect([byRole('about'), byRole('hide'), byRole('quit')]).toEqual([`About ${APP_NAME}`, `Hide ${APP_NAME}`, `Quit ${APP_NAME}`])
  })

  it('elsewhere there is no app menu to name', () => {
    onPlatform('win32')
    buildAndSetAppMenu()
    expect(built.template.map((m) => m.label)).toEqual(['Edit'])
  })
})
