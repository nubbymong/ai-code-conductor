## 2026-12-21 -- The suite itself keeps HOST QUARANTINE files off a workstation (#830)

**What happened.** A build agent ran a plain `vitest run` on a developer workstation without naming files. That run includes every test file headed HOST QUARANTINE: suites that plant junctions, write a probe registry key, start real processes, and build and run real NSIS installers. The stand-in installer from `tests/unit/main/installer-nsis-behaviour.test.ts` opened its setup window on the desktop. Antivirus flagged the test-built installers as a potentially unwanted download manager, here and on earlier whole-suite runs on 18, 19 and 20 Dec. Nothing was downloaded: `makensis` builds those installers in a temp folder. The header said "never run on the owner's machine", but only the comment and the agent briefs said so, and a brief rule failed at least four times.

**The change: two locks, one inside the other.**

- **The list.** `scripts/host-quarantine.mjs` lists the files under `tests/` that carry the header, by the one rule `host-quarantine-headers.test.ts` now imports from it: `// HOST QUARANTINE: ...` in the first 4,000 characters, after an optional byte-order mark. There are 224 today.
- **The configs.** `vitest.config.ts` and `vitest.native.config.ts` spread that list into `test.exclude`, unless `GITHUB_ACTIONS=true` (every GitHub-hosted job) or `CCC_HOST_QUARANTINE=run` (a deliberate test-VM run). `CI=true` alone does not open them, because people set it by hand to stop watch mode. A run that leaves the files out says so in one line. A workstation run that names a quarantined file collects nothing.
- **The gate in each file.** Straight after the header of each of the 224 files sits one line, `GATE_LINE`, a `vi.hoisted` call. It throws on any other run before the file's imports or later hoisted blocks run.
  - It holds where the configs do not reach. A review found the main gap: vitest started from a subfolder, or with `--root`, loads no config at all. Another config, and watch mode after a file gains the header, are the same.
  - The header test makes every headed file carry the line, with nothing vitest hoists above it.
  - Every headed file that imports from vitest imports `vi` there too, so the gate needs no globals. A second review found that the CI-only b32 capture config has none, and the gate would have thrown `vi is not defined` on that run.
  - The guard test evaluates the line itself against a stand-in environment; it never loads a quarantined file.
- **Red first.** `host-quarantine-guard.test.ts` pins the switch, the list (across unit, integration and wp1, glob-safe names) and the wiring of both configs. Each new case was red before its change: the config cases on the old configs, and the gate case on the 224 files without the line.

**Checked.**
- `vitest list --filesOnly` collects 2,392 files on a workstation and 2,607 on GitHub Actions. The 215 between them are the quarantined files that match `test.include`; the other 9 are helpers, captures or native files. The native config drops its 5.
- Every importer of a quarantined helper is quarantined itself.
- No quarantined file was run on the workstation for any of these checks.

**Test VMs** now set `CCC_HOST_QUARANTINE=run` for a run that should include these files. Without it a VM run skips them and says so in one line.

**Not covered.**
- The live SSH config (`vitest.live.config.ts`) is run deliberately against real hosts and is untouched; its files carry no header.
- `npm test` still ends in `npx playwright test`, which starts the app under test on the desktop. That is a separate runner, to be looked at on its own.
