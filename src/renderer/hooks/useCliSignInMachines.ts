import { useMemo } from 'react'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import type { CliSignInMachines } from '../utils/accountChip'

/**
 * 2.1.3-beta.42 (PARI42 PR 5, D7): the machines and each one's last read of its accounts, as cliSignInOf (utils/accountChip.ts)
 * takes them. Only reads the store; a tab through the session helper asks the store for the machines' last reads once it is
 * shown (useHelperTabHost: no exec, main reads a machine at each launch on it anyway), and main's push keeps them current.
 */
export function useCliSignInMachines(): CliSignInMachines {
  const machines = useHostAccountsStore((s) => s.machines)
  const byProvider = useHostAccountsStore((s) => s.byProvider)
  const loaded = useHostAccountsStore((s) => s.loaded)
  return useMemo(() => ({ machines, byProvider, loaded }), [machines, byProvider, loaded])
}
