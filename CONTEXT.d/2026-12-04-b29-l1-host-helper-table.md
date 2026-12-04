## 2026-12-04 -- beta.29 lane L1: the five-row host helper table and its packaging contract

Premise (aicc_planning#490, plan section 5.1): the app's helper table had two rows, Linux only
(`src/main/remote-helper/manifest.ts`), and the packaging check expected exactly those two files.
macOS hosts and 32-bit ARM Linux hosts each need a row, a file check and a place in the Windows
package before any later lane can build, push or route one. L1 lands that contract first; nothing
calls the new names yet, so the app behaves as before (Add still refuses `armv7l` and a Mac).

What changed:

- `manifest.ts`, additions only: `HOST_HELPER_ROWS` in a fixed order (linux-x64, linux-arm64,
  linux-armv7, darwin-arm64, darwin-x64), each with its system, its `uname -m` answers, the name
  shown, its manifest path `<id>/aicc-helper`, its dev place, its file check and `vendorCli` (false
  only for linux-armv7). `hostHelperRow(os, arch)` compares both answers by equality, so Darwin
  `x86_64` and Linux `x86_64` are two rows; `hostHelperRowById`, `manifestSha256ForHost`,
  `hostHelperFileFits`, `bundledHostHelperPaths`, `readBundledHostHelper(s)` (by row id, the row
  always named) and two sentences that do not say Linux. The Linux-only names are unchanged.
- File checks, by fixed offsets, in the app and in `scripts/verify-bundled-helper.mjs`: ELF32 ARM
  with EABI version 5 and the hard-float bit in the flags word; a thin 64-bit Mach-O executable for
  the row's CPU that carries LC_CODE_SIGNATURE, found by a load-command walk bounded by the stated
  total and the file. A universal file is refused. The packaging script adds the static rule for
  ELF32 (32-bit program headers, 8-byte dynamic entries).
- `scripts/ci/elf32-arm-fixture.mjs` writes the two made controls of the 32-bit ARM job's check
  (`dynamic`, `soft-float`); `tests/unit/scripts/elf-image.ts` builds its 32-bit fixtures with it,
  and a new `tests/unit/scripts/macho-image.ts` builds thin and fat Mach-O fixtures.
- The manifest writer lists five rows (`--only-present` lists the ones there); the Windows package
  check expects exactly five folders and five entries in table order; `package.json` copies the
  three new folders. The old two-row exports stay until L7.2: `LINUX_HELPERS`, and the writer's
  `helperManifest`, kept with its old answers because a unit test outside this lane
  (`remote-machines-arch-handlers.test.ts`) and the device check call it.

Known and expected: until L2's build jobs exist, a Windows installer cannot be built from this
branch (the package check wants five files and only two are built), as plan section 5.3 records.
The ELF32 controls were read by `file` here; whether `readelf` reads them as the job's check needs
(fact F10) is answered in CI by L2.

The review's four NITs are fixed: no default Mach-O CPU, named ELF32 tags, no dead re-exports, and
one parity test that runs the app's and the script's file checks over one shared set of files.
