# SpellSplice development testing baseline

**The production build passed, all eight automated tests passed, and lint failed.** No lint finding pointed to the custom transparent overlay exporter. The tests did not run a browser export, so ZIP integrity, transparency and runtime reliability remain unverified.

## Tested revision and environment

| Item | Verified value |
| --- | --- |
| Repository | `CasualHierarchy/spellsplice` |
| Branch | `casual-hierarchy` |
| Tested commit | `5dbd4346204378b3f2fe9e37f8df4b6acc617a06` |
| Remote comparison | HEAD matched the GitHub branch tip before and after testing |
| Application | SpellSplice 1.4.0 |
| Cloud operating system | Linux x86_64 |
| Target platform | Windows with Node.js 24 |
| Node.js | v24.22.3, matching the major version in `.nvmrc` |
| npm | 11.19.1 |

The checkout was clean before and after the baseline run. `git status -sb` showed only the branch tracking line, and `git diff --exit-code HEAD` passed. Installation and building generated ignored `node_modules/` and `dist/` directories. No source, documentation, manifest or lockfile changed during testing. This report was added afterward.

## Commands and measured results

The three development checks ran sequentially and took **30.564 seconds** in total, excluding installation. Times below cover the full commands unless otherwise indicated.

| Command | Result | Elapsed time |
| --- | --- | ---: |
| `npm ci` | Failed, exit 254 | 1.382 s |
| `npm ci` with a temporary cache | Passed, 901 packages installed | About 19 s, reported by npm |
| `npm run build` | Passed, exit 0 | 14.764 s |
| `npm run test` | Passed, exit 0 | 1.449 s |
| `npm run lint` | Failed, exit 1 | 14.351 s |

Other scripts in `package.json` are `npm run dev` for the Vite development server, `npm run preview` for serving the production build and `npm run test:watch` for continuous Vitest runs. These were inspected but not run.

### Installation

The initial installation failed when npm could not create its default cache directory (`ENOENT`). npm also reported a possible corrupt tarball for `npm@11.12.1`, retried the download and reported nonempty directories during cleanup (`ENOTEMPTY`). The retry with a writable temporary cache succeeded. Persistent tarball corruption was not established.

The successful installation produced the following warnings and notice.

- `webm-muxer@5.1.4` and `mp4-muxer@5.2.2` are deprecated. Their maintainers recommend Mediabunny.
- `node-domexception@1.0.0` is deprecated in favor of the platform's native DOMException.
- npm reported install scripts without explicit `allowScripts` coverage for `esbuild@0.28.1`, `msw@2.13.2`, `sharp@0.34.5` and `workerd@1.20260714.1`.
- npm advertised version 12.2.3. No upgrades were applied.

### Production build

`npm run build` ran `tsc -b && vite build`. TypeScript passed. Vite 8.0.7 transformed 2,702 modules and completed bundling in 2.83 seconds. The output included the custom PNG worker.

| Output | Minified size | Gzip size |
| --- | ---: | ---: |
| Main JavaScript | 1,267.83 kB | 369.45 kB |
| PNG encoding worker | 0.46 kB | Unreported |

Vite warned that the main JavaScript chunk exceeded its 500 kB minified-size threshold. It suggested dynamic imports, configuring code splitting or adjusting the warning limit. This check did not measure export speed or memory usage.

### Automated tests

`npm run test` ran `vitest run` with Vitest 4.1.10. The single test file, `src/lib/deriveState.test.ts`, passed all eight tests with zero failures. Vitest reported 333 ms internally, including 11 ms executing tests.

Coverage includes deterministic starting-hand and added-card IDs, distinct duplicate cards, preserving identity after removal, repeatable state derivation, annotation removal positions, reset behavior and expiry of animation exits. No dedicated exporter tests were found.

### Lint findings

`npm run lint` ran `eslint .` and reported **68 findings across 19 files**.

| ESLint rule | Errors | Warnings |
| --- | ---: | ---: |
| `react-hooks/refs` | 29 | 0 |
| `react-hooks/immutability` | 3 | 0 |
| `react-hooks/set-state-in-effect` | 2 | 0 |
| `react-refresh/only-export-components` | 6 | 0 |
| `@typescript-eslint/no-explicit-any` | 5 | 0 |
| `@typescript-eslint/no-unused-vars` | 4 | 0 |
| `no-empty` | 6 | 0 |
| `react-hooks/exhaustive-deps` | 0 | 12 |
| `react-hooks/incompatible-library` | 0 | 1 |
| **Total** | **55** | **13** |

Most errors involved accessing React refs during rendering. Twelve warnings concerned Hook dependencies. The remaining warning concerned a library incompatible with React compiler optimization in `src/features/inspector/CardFields.tsx`.

### Inherited technical debt

**Verified by Git comparison.** None of the 19 flagged files changed between upstream release commit `e9d8f33` and the tested revision. That interval includes custom transparent overlay export commit `58cacec`. ESLint reported no findings under `src/features/export/`.

The exporter uses `src/lib/cardCache.ts`, where ESLint flagged six empty blocks at lines 253, 275, 478, 521, 535 and 541. Those blocks predate the custom exporter. No runtime effect on export was demonstrated.

**Assessment.** The file history supports treating these findings as inherited technical debt. The upstream revision was not linted separately, so the historical diagnostic count is unknown. No observed check failure was directly attributable to the custom exporter.

## Transparent overlay exporter reliability

The following findings from [the initial audit](INITIAL_AUDIT.md) were checked against the tested source. The right column lists possible consequences that were not reproduced.

| Verified by source inspection | Suspected runtime consequence |
| --- | --- |
| `src/features/export/ExportDialog.tsx` opens the writable stream before calling the pipeline. In `src/features/export/pipeline.ts`, range validation, artwork loading and compositor setup precede the cleanup block. The dialog catch does not abort the stream. | An early error or cancellation could leave the stream open and interfere with retry. |
| The PNG worker request in `src/features/export/pipeline.ts` has no timeout or message deserialization error handler. | A worker that stops responding could leave an export waiting indefinitely. |
| The pipeline checks cancellation between operations. Aborting does not directly settle a pending worker request. | Cancellation could be delayed or blocked while encoding. |
| The transparent path constructs the compositor in `src/features/export/compose.ts`, which requires WebGL even for overlay-only output. | A browser without usable WebGL could fail before PNG encoding starts. |

No stream leak, worker hang, corrupt archive or transparency defect was reproduced. The successful build confirms that the worker bundled. Its execution and fallback behavior still need browser testing.

## Cloud testing limitations

- `vitest.config.ts` uses a Node environment. The suite did not exercise the browser save picker, file permissions, writable streams, OffscreenCanvas, ImageBitmap transfers, PNG workers or WebGL rendering.
- The Linux cloud environment exposed no direct GPU device through the standard Linux graphics device interface. Software WebGL may still work. Browser graphics support was not tested.
- No ZIP was generated or extracted. Archive integrity, frame count, numbering, alpha preservation, animation timing and preview parity remain unverified.
- Windows filesystem behavior was not exercised. DaVinci Resolve was unavailable on the command path, so sequence import and compositing were not checked.
- No export duration, peak memory or output size was measured. The command timings above describe development checks only.

## Recommended next steps

1. **Run a repeatable one-second transparent overlay smoke test.** Use the same short project with transparent areas and a visible moving overlay at 30 and 60 FPS. Record the browser, operating system, hardware, output destination, settings, elapsed time, peak memory and archive size.
2. Test each ZIP for errors and extract it. Expect exactly 30 or 60 consecutive 1920 × 1080 PNGs, starting at `frame_000001.png` and ending at `frame_000030.png` or `frame_000060.png`. Compare decoded frames with the preview at known times and check transparent, partially transparent and opaque pixels.
3. On Windows, import each sequence into DaVinci Resolve at the matching frame rate. Check timing and transparency over a contrasting background.
4. Once the successful export is documented, add a focused regression test for an early failure after opening the writable stream. Verify that it aborts, reports no false success and permits retry. Address the cleanup gap before optimizing export speed. Follow with cancellation, worker silence and write-error tests.
