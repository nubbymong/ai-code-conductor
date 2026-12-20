import type { LocalGitState } from '../../../shared/github-types'
import { readLocalGitState } from './local-git-reader'
import type { RunGit } from './repo-detector'

export function lookAtLocalGit(cwd: string, run: RunGit): Promise<LocalGitState> {
  return readLocalGitState(cwd, run)
}
