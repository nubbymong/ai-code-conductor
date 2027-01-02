// 2.1.3-beta.42 (#852): one reading of whether a conversation last had full
// access: the harness's launch gives main the resume list's own.
import { describe, it, expect, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '', getName: () => '', getVersion: () => '0', isPackaged: false, on: () => {} }, nativeTheme: {}, ipcMain: { handle: () => {}, on: () => {} } }))

import { CODEX_LOCAL_LAUNCH } from '../../../../src/main/providers/codex/local-launch'

describe('the Codex launch\'s reading of a conversation', () => {
  it('is the resume list\'s', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const list = require('../../../../scripts/lib/codex-resume-picker-lib.js') as { mayHaveFullAccess: unknown }
    expect(CODEX_LOCAL_LAUNCH.conversationMayHaveFullAccess).toBe(list.mayHaveFullAccess)
  })
})
