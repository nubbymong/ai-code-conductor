// Where the usage index reads, as its worker's `open` and its supervisor's options say it, for the app's two
// assistants: each with this computer's own folder, and the account folders already named for the one whose accounts
// keep their own (null: not named yet).
import type { TkSessionsRoot } from '../../src/main/tokenomics/tk-types'
import type { TkAccountFolders, TkAssistantHome } from '../../src/main/tokenomics/tk-worker-transport'

export function tkFolders(claude: string, codex: string, accounts: TkSessionsRoot[] | null = []): { assistants: TkAssistantHome[]; accountFolders: TkAccountFolders[] } {
  return {
    assistants: [{ id: 'claude', dir: claude }, { id: 'codex', dir: codex }],
    accountFolders: accounts === null ? [] : [{ id: 'codex', dirs: accounts }],
  }
}
