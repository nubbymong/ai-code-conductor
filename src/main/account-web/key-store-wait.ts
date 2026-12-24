// A window on an account's kept store opens only once this computer's key store
// has answered (browser-store/door.ts). That question can stand a long while, so
// the account is looked at again after it: the one way the handlers that open
// such a window do both.
import { openKeyStore } from '../browser-store/door'
import { closedSentence } from '../../shared/browser-store'

/** Null when a window may open on `partition`; otherwise the sentence to answer
 *  with: the key store's, or what `accountRefusal` says of the account now. */
export async function keyStoreThenAccount(partition: string, accountRefusal: () => string | null): Promise<string | null> {
  const stands = await openKeyStore(partition)
  if (stands !== 'open') return closedSentence(stands)
  return accountRefusal()
}
