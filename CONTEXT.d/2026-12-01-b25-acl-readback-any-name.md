## 2026-12-01 -- The folder-rights read-back reads any account name and any path

aicc_planning#474, for the beta after 2.1.3-beta.24. On Windows the step that makes the app's
folders owner-only (`hardenDirAclWindows`, and its off-thread twin
`hardenCredentialDirOffThread` from #451) read a folder's list from what `icacls <folder>`
printed, decoded as UTF-8. icacls prints in the console's OEM code page, so a read-back missed
any account name or folder path with a character outside plain English: the user's own entry
never matched, and the path icacls echoes ahead of the first entry was not stripped. On such an
account every hardening call ended "not narrowed" (one log line per folder) and answered false,
paid four icacls runs, and was never remembered as done.

- **Measured first (Windows 11 VM, OEM code page 437; read-only icacls on a scratch folder
  named with an e-acute, an L-stroke, a z-acute and two Japanese characters).** The e-acute
  came out as byte 0x82 (U+FFFD once read as UTF-8), the L-stroke and z-acute as a plain L and
  z, the Japanese characters as `??`, and `chcp 65001` first changed nothing. So decoding with
  the OEM code page (ticket option 1) cannot work: the names are gone before Node sees them, and
  Node's TextDecoder has no 437 or 850 anyway. `icacls <folder> /save <file>` wrote the folder's
  name exactly and the list as SDDL with SIDs, in UTF-16LE, no BOM; `*SY` and `*BA` were read
  as SYSTEM and the Administrators group, a logon session's SID was taken back, and a SID no
  account answers to was refused with 1332. Ten plain reads took 70 ms, ten save-read-deletes
  79 ms; ten whoami runs 100 ms.
- **The read is by SID (ticket option 2).** A read saves the list to a file of its own in this
  user's temp folder (`/save <file> /Q`), reads it once and deletes it whatever happened; both
  drivers take the file through one function, and only after a run that ended with success.
  `aclEntriesFromSddl` writes each SDDL entry in the form the rest of the module already reads
  (`principal:(DENY)(I)(OI)(CI)(F)`), the principal a SID (well-known abbreviations mapped with
  owner-only-folders' table; one relative to this machine's domain kept as written and named
  back with a `*`). A list it cannot read reads as none, as a failed read always did.
- **The user's own entries by the user's SID.** whoami.exe (`/user /fo csv /nh`, by full path,
  once per process, a step of the same sequence so the off-thread driver asks it off the thread)
  gives it; SYSTEM's SID is fixed. Without that SID nothing is written and the call answers
  false; the next call asks again, and one fixed line in the log (once per process, no path,
  no SID) says why. Both are now granted principals from the first write, so the guess at
  SYSTEM's localized name from what a write made is gone; a test fails if it is put back.
  Grants still name the user as before (`DOMAIN\user`, then the bare name).
- **The computer's built-in Administrator.** SDDL writes that account (relative id 500) as `LA`,
  not by the SID whoami gives, so the step also knows the user by `LA` when the user's SID ends
  in -500: in what it grants, in the strip-and-grant's own removals, and in the read-back that
  must show the user's grant before anything is removed one at a time. The rule is
  owner-only-folders' (`sddlMayNameUserLA`), shared by both readers. Measured on the VM
  (read-only `/findsid`): icacls takes `*LA` and the -500 SID back; a made-up abbreviation, `*DU`
  off a domain, and a SID no account answers to are refused.
- **The read-back match is by SID alone.** `grantedUserEntryPrincipal` takes the user's SID and
  finds the user's own `(OI)(CI)(F)` entry; the matching of printed `DOMAIN\user` and bare names
  is gone with the reads that printed them, and the module's comments now describe a read as
  SIDs and abbreviations (the 2026-08-16 logon-session note kept, marked as made when reads gave
  printed names).
- **Users already hit.** Nothing was left on disk that needs a one-off repair: those folders
  kept the grants the strip-and-grant wrote, and the first hardening call after the update reads
  them by SID, replaces the list and settles.
- **Tests.** `acl-readback-any-name.test.ts` drives both threads against a simulation that
  answers a plain read with the measured OEM bytes and a save read with the UTF-16 file: red on
  beta, green now; plus the SDDL reading on every leg. Its cases for the built-in
  Administrator and for no SID from whoami are red with each of those changes taken out. The three
  icacls simulations (fallback, proven memo, off-thread) save SDDL now; their entry that cannot
  be named back is an account that no longer exists, as a logon session is named back by SID.
  The two whoami sites are in the spawn-site inventory; the new suite is listed host-safe.
