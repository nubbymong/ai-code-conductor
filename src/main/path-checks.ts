// Where a path the app writes really lands: the guards of a file or a link written under an account's home,
// used by the home build (account-profiles.ts) and by the settings copy (account-settings.ts).
import fs from 'node:fs'
import path from 'node:path'

const isWin = process.platform === 'win32'

/**
 * Path equality that folds case on the case-insensitive filesystems (Windows,
 * macOS) and is exact elsewhere; both inputs are resolved to absolute first. Used
 * to detect a would-be SELF-REFERENTIAL junction (`target === link`), which is
 * catastrophic and must never be created.
 */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string): string => {
    const r = path.resolve(p)
    return isWin || process.platform === 'darwin' ? r.toLowerCase() : r
  }
  return norm(a) === norm(b)
}

/**
 * Would junctioning `link` -> `target` create a SELF-REFERENCE (link resolving to
 * itself)? Checks the plain resolved strings first -- catches the reachable field
 * case, where CCC sets USERPROFILE to `getProfileConfigDir(id)` verbatim so
 * `sharedRoot()` yields a byte-identical config folder of the same profile. Then, best-effort,
 * canonicalises both so an ALTERNATE SPELLING cannot fool it: an 8.3 short name, a
 * `\\?\` extended prefix, or INDIRECTION (a symlinked shared root that resolves
 * back into the profile). Each side is realpath'd via its PARENT + basename -- the
 * leaf (`target`/`link`) usually does NOT exist yet (a junction about to be
 * created) or may loop, but its parent dir does. If a parent can't be resolved the
 * string check stands. realpath can only add TRUE positives here -- two paths that
 * canonicalise to one location genuinely are a loop -- so this never wrongly
 * refuses a valid, distinct junction.
 */
export function isSelfReferentialLink(target: string, link: string): boolean {
  if (samePath(target, link)) return true
  try {
    const canon = (p: string): string => path.join(fs.realpathSync.native(path.dirname(p)), path.basename(p))
    return samePath(canon(target), canon(link))
  } catch {
    return false // a parent isn't resolvable -> rely on the string check above
  }
}

/**
 * Does `child` resolve INSIDE `dir`?
 *
 * Both sides are canonicalised before comparing, so a junctioned profiles root
 * (which this app supports -- the resources directory is user-chosen and may
 * itself be a link) stays inside itself, while a link planted at
 * the account's config folder that points somewhere else does not. The comparison folds
 * case exactly where the filesystem does, and appends a separator so
 * `<...>/profiles/ab` is not read as inside `<...>/profiles/a`.
 *
 * `child` is resolved through its PARENT plus its basename: the leaf is usually
 * a file about to be written and may not exist yet. An unresolvable path falls
 * back to its textual resolution, which can only make the check STRICTER.
 */
export function resolvesInsideDir(dir: string, child: string): boolean {
  const canon = (p: string): string => {
    try { return fs.realpathSync.native(p) } catch { return path.resolve(p) }
  }
  const fold = (p: string): string => (isWin || process.platform === 'darwin' ? p.toLowerCase() : p)
  const root = fold(canon(dir))
  const leaf = fold(path.join(canon(path.dirname(child)), path.basename(child)))
  return leaf === root || leaf.startsWith(root.endsWith(path.sep) ? root : root + path.sep)
}

/**
 * Is `p` itself a link?
 *
 * Both path guards canonicalise through the PARENT and re-append the basename,
 * because the leaf is usually a file about to be created. That is right for the
 * case they were written for and blind to one they were not: a leaf that
 * ALREADY exists as a symlink, in an otherwise ordinary directory, resolves
 * "inside" and "not self-referential" on the strength of its parent alone. The
 * write is then a rename-over, which replaces the directory entry rather than
 * following the link -- but that is a property of the write, argued for POSIX,
 * and the adversarial pass could not verify it for a Windows symlink because
 * creating one needs a privilege the sandbox did not have (PLAUSIBLE, not
 * confirmed).
 *
 * So do not rely on rename semantics for it. A leaf this app owns is never a
 * link; if it is one, something else planted it, and refusing costs a settings
 * copy while accepting could cost whatever the link points at. Never throws: an
 * absent leaf is not a link.
 */
export function isLink(p: string): boolean {
  try { return fs.lstatSync(p).isSymbolicLink() } catch { return false }
}
