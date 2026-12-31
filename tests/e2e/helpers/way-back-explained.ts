/**
 * The changes to the user's files that are right across the chain of
 * tests/e2e/way-back.spec.ts, each named from the source (which code writes it,
 * and what), and the app.log error lines that are right to see on a runner.
 * A change or a line that is not here is a fault.
 */
import type { Explained } from './way-back-judges'
import type { AllowedError } from './update-unix-judges'

export const EXPLAINED: readonly Explained[] = []

export const ALLOWED_LOG: readonly AllowedError[] = []
