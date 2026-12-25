/**
 * #862: the folder a package's remote launch puts in its CLI's config variable
 * on a machine. Core makes the account's folder (`configDir`) and, where the
 * package declares a second name for it (RemoteAccounts.configLink) and the
 * folder has one, that name (`cliConfigDir`). One rule for every package: one
 * that declares nothing is given the folder itself, and a launch on no account
 * folder names none. Pure: the launches are asked under plain Node too.
 */
import type { RemoteLaunchOptions } from './types'

export function remoteConfigDir(o: Pick<RemoteLaunchOptions, 'configDir' | 'cliConfigDir'>): string | undefined {
  return o.configDir === undefined ? undefined : o.cliConfigDir ?? o.configDir
}
