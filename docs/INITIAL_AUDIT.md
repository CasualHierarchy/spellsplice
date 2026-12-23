# SpellSplice initial repository audit

Casual Hierarchy MTG · December 23, 2026 · Local revision `58cacec`

## 1. Scope and decision

**Recommendation:** Stabilize transparent PNG sequence exports before optimizing speed or adding features. Keep the current streaming design while addressing cleanup, worker cancellation and missing regression coverage. Production readiness remains unverified.

**Evidence levels**

- **Verified** means observed in the local Git state, source code, configuration or installed dependency source.
- **Risk** means a plausible consequence that has not been reproduced.
- **Recommendation** means proposed future work. No fixes were applied.
- **Runtime check** means evidence still needed from a build, browser, archive reader or editing application.

This was a static, read-only investigation. No dependencies were installed, no builds, lint checks, tests or exports were run, and no GitHub fetch, branch switch, commit or push occurred. This report records the state before the documentation file was added. Line references use the audited checkout.

## 2. Repository and branch status

| Verified item | Observation |
|---|---|
| Branch | `casual-hierarchy`, confirmed by HEAD and Git status |
| Tracking reference | `origin/casual-hierarchy` |
| Git status | `## casual-hierarchy...origin/casual-hierarchy` with no file entries |
| Working tree | Clean, no staged changes, modified tracked files or reported untracked files |
| Synchronization | No ahead/behind count against the local tracking reference. GitHub's current state was not checked. |
| Package | Private ES module package `spellsplice`, version `1.4.0` |

## 3. Application architecture

**Verified.** SpellSplice is a browser-based MTG video editor. Users arrange media clips and record game events on player tracks. The application derives player state at a given timeline time and uses shared canvas renderers for preview, live overlays and export. Sharing rendering logic helps consistency, although visual parity needs testing.

| Location | Role |
|---|---|
| `src/main.tsx`, `src/App.tsx` | Application entry and feature composition |
| `src/features/` | App bar, welcome screen, sources, timeline, inspector, settings, live mode, overlay and export |
| `src/components/`, `src/components/ui/`, `src/hooks/` | Shared components, interface primitives and hooks |
| `src/types/` | Card, player, event, clip, source, configuration and video models |
| `src/lib/` | State derivation, overlay preparation, card data and image caches, Scryfall access, project migration and export |
| `src/renders/` | Shared rendering for hands, annotations, card displays, scoreboards, card strips and layout |
| `src/assets/`, `assets/`, `public/` | Application assets, repository artwork and static resources |
| `docs/`, `.github/` | Documentation, templates and automation |
| `dist/`, `node_modules/` | Existing local build output and dependencies. Their presence does not establish a successful current build. |
| Root configuration | `package.json`, `package-lock.json`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts`, `eslint.config.js`, `wrangler.jsonc` |

**Maintenance risks.** The video and PNG paths duplicate animation and redraw decisions in [pipeline.ts](../src/features/export/pipeline.ts#L262) lines 262–295 and 543–586. Changes to one path could cause visual differences. The same file coordinates loading, rendering, encoding, progress, cancellation and output. The overlay path also depends on the video compositor. [CLAUDE.md](../CLAUDE.md) documents existing cross-feature imports from settings to live mode, timeline to export and welcome to live mode. These are documented examples, not an exhaustive dependency analysis.

## 4. Technology stack and commands

**Verified** from [package.json](../package.json) and [.nvmrc](../.nvmrc). Versions below are manifest ranges or major versions, not a verification of every installed version. Node.js 24 is specified.

| Area | Main dependencies and APIs |
|---|---|
| Application | React and React DOM ^19.2.4, TypeScript ~6.0.2, Vite ^8.0.4 |
| Interface | Tailwind CSS ^4.2.2, Base UI, Radix UI, shadcn, Lucide, resizable panels, DnD Kit core ^6.3.1 and sortable ^10.0.0 |
| State and data | Immer ^11.1.7, TanStack React Query ^5.99.2, React Virtual ^3.13.24 |
| Video | WebCodecs, WebGL, mp4box ^2.3.0, mp4-muxer ^5.2.2, webm-muxer ^5.1.4 |
| Transparent export | OffscreenCanvas, ImageBitmap, Web Workers, Blob, File System Access API, fflate ^0.8.4 |
| Other archive and image libraries | jszip ^3.10.1 and libimagequant-wasm ^0.5.0 are declared. Neither handles the inspected transparent PNG/ZIP path. |
| Development and delivery | Vitest ^4.1.10, ESLint ^9.39.4, typescript-eslint, semantic-release and Wrangler |

| Command | Configured action |
|---|---|
| `npm run dev` | Start Vite |
| `npm run build` | Run `tsc -b && vite build` |
| `npm run lint` | Run `eslint .` |
| `npm run preview` | Preview the production build |
| `npm test` or `npm run test` | Run Vitest once |
| `npm run test:watch` | Start Vitest in watch mode |

## 5. Transparent overlay exporter

### Verified control flow

Source paths in this section are relative to [src/features/export/](../src/features/export/).

1. **Choose output.** [ExportDialog.tsx](../src/features/export/ExportDialog.tsx#L52) lines 52–70, 95–148 and 178–251 check for the save picker, offer 30 or 60 FPS (default 60), collect start/end times and manage progress, errors and cancellation. [codec.ts](../src/features/export/codec.ts#L27) lines 27 onward suggest `spellsplice-transparent-overlay-<timestamp>.zip` and create a writable file stream.
2. **Calculate duration.** [pipeline.ts](../src/features/export/pipeline.ts#L397) lines 397–443 take the latest video clip, audio clip or event end. Events without numeric duration contribute their timestamp. A blank end defaults to the timeline end. The pipeline bounds the range, rejects invalid or empty intervals and calculates `ceil((rangeEnd - rangeStart) * fps)`. Frame index `i` samples `rangeStart + i / fps`. The dialog also calculates duration at lines 150–161. Gameplay media files are unnecessary for this path.
3. **Load artwork.** Lines 444–467 tolerate a missing eye SVG, request card images for all players, check cancellation and throw on missing card art, naming up to five distinct missing items. See [overlayData.ts](../src/lib/overlayData.ts#L39) lines 39 onward and [cardCache.ts](../src/lib/cardCache.ts#L387) lines 387–423.
4. **Prepare the overlay.** Lines 46–52 and 467–531 establish a 1920 × 1080 compositor and preload configured shared or separate scoreboard SVGs using derived player information. [compose.ts](../src/features/export/compose.ts#L110) lines 110–120 and 168–170 create WebGL and 2D surfaces and expose the overlay canvas. Lines 200–315 clear and draw the overlay. The PNG path passes `false` for WebGL upload at pipeline line 547.
5. **Decide whether to redraw.** Lines 528–586 reuse the overlay canvas until `overlayValidUntil`. The next event sets the normal deadline. Hand additions/removals, annotations and removals, hide/show, reset and timed card entrances/exits can force redraws. During animation the deadline advances by 0.001 seconds, causing repaint on the next supported frame. The code also schedules upcoming card exits.
6. **Encode PNG.** Lines 25–28 and 588–631 lazily create one worker, create a bitmap from the overlay canvas and transfer ownership through `postMessage`. The pipeline awaits a nonempty PNG blob. A reported failure disables the worker for the rest of the export, terminates it and retries with native `overlayCanvas.convertToBlob({ type: 'image/png' })`.
7. **Write each frame.** Lines 469–501 and 633–643 convert each blob to an ArrayBuffer and Uint8Array, add a numbered `ZipPassThrough` entry, push the bytes and await queued disk writes. Names start at `frame_000001.png` and increment by one. The ZIP contains isolated overlays without gameplay video or audio. Partial sequences restart numbering at one. The dialog advises placing them at the selected start time in DaVinci Resolve.
8. **Finish.** Lines 426–443 and 640–670 report frame count, rate and ETA, check cancellation, call `zip.end()`, drain pending writes and close the stream before reporting completion. The loop's `finally` terminates the worker, attempts to abort an unclosed stream and disposes of the compositor. [compose.ts](../src/features/export/compose.ts#L328) lines 328–332 delete WebGL textures and the program.

### Worker and PNG details

[PNG worker](../src/features/export/pngEncode.worker.ts#L1), lines 1–35. The worker reuses a 2D OffscreenCanvas unless dimensions change, clears it, draws the bitmap, closes the bitmap and encodes using the browser's PNG encoder. It posts a blob or an error message and attempts bitmap cleanup on failure. Only one request is outstanding at a time. This bounds in-flight work. Actual alpha fidelity and the effect on interface responsiveness remain unmeasured.

### Caching and ZIP details

- **Rendered pixels are reused. Encoded PNG bytes are not.** Even on unchanged frames, bitmap creation and worker communication occur when the worker is enabled. Both encoding paths repeat PNG compression, blob conversion, ZIP entry creation and writing.
- [cardCache.ts](../src/lib/cardCache.ts#L7) lines 7–18, 33–107, 173–185 and 525–540 maintain metadata, downloaded blobs and decoded images. Metadata is persisted in local storage. The code uses browser fetch caching and drops the corresponding blob reference after successful image decoding. No general eviction policy for successfully decoded images was found.
- `fflate.Zip` streams entries without recompressing the PNGs. Writes are serialized through a promise queue. The exporter checks ZIP and write errors when draining it. It does not explicitly build one archive-sized blob.
- Installed `node_modules/fflate/esm/browser.js` lines 1926–1946, 2110–2165 and 2193–2207 contain ZIP64 handling, per-entry records and final central-directory allocation. This local dependency source may vary by installation. Large archive extraction remains unverified.

## 6. Confirmed issues and suspected consequences

The priorities below are recommendations. The middle column describes verified code behaviour. The last column describes risks, not observed failures.

| Priority | Verified finding and evidence | Possible consequence to test |
|---|---|---|
| P1 | **Stream cleanup starts too late.** ExportDialog.tsx:116 opens the stream before pipeline.ts:409–534 validates duration/range, checks cancellation, loads art and initializes the compositor. The cleanup block starts around line 535. The dialog catch updates UI state without aborting the stream. | Early errors or cancellation can bypass explicit abort. File handles or temporary storage might persist and interfere with retry. |
| P1 | **Worker requests have no deadline.** pipeline.ts:598–619 handles messages and errors but lacks a timeout and message deserialization error handler. | A silent worker could leave the export waiting indefinitely. |
| P1 | **Cancellation is cooperative.** ExportDialog.tsx:146–148 aborts the controller. pipeline.ts:539, 600–619 and 646–652 check between operations but do not reject an outstanding worker request on abort. | Cancellation may be delayed or blocked if the worker stalls. |
| P1 | **No dedicated exporter tests were found.** See section 9. | Incorrect images, broken archives or incomplete cleanup could escape detection. |
| P2 | **Partial exports request project-wide art.** pipeline.ts:449–465 calls overlayData.ts:39–49 without a range and fails on missing images. | A missing card used only at minute 45 could block a minutes 5–10 export. Extra loading and memory use are possible. |
| P2 | **WebGL initialization remains required.** compose.ts:110–120 initializes the video compositor even with overlay upload disabled. | Unavailable WebGL could prevent otherwise feasible 2D exports. GPU overhead is unmeasured. |
| P2 | **Redraw decisions are duplicated and event-specific.** pipeline.ts:262–295 and 543–586. | Future or uncovered transitions could freeze, disappear early or differ from preview. No incorrect frame was demonstrated. |
| P2 | **Decoded images remain referenced in shared caches.** cardCache.ts:7–18 and 56–71. | Memory use could grow across decks, projects or repeated exports. |
| P3 | **Static images are encoded repeatedly and frame processing is serial.** pipeline.ts:543–643. | Redundant compression and waiting for writes may dominate export time. Profiling is needed to rank costs. |

**Additional risks.** A failed bitmap transfer before the worker takes ownership may delay resource release. Repeated allocation of PNG blobs and buffers may increase garbage collection pressure. Large archive integrity, browser compatibility and Resolve import behaviour require direct testing. No sustained memory leak, corrupt archive, worker hang or alpha defect was reproduced.

## 7. Memory and production scale

**Calculated estimates, not measurements.** One 1920 × 1080 four-channel image at one byte per channel occupies 8,294,400 bytes, about 7.91 MiB. Canvas backing stores, bitmaps and GPU allocations may coexist. Browser implementation details determine actual peak memory.

| Duration | Frames at 30 FPS | Frames at 60 FPS |
|---|---:|---:|
| 1 minute | 1,800 | 3,600 |
| 10 minutes | 18,000 | 36,000 |
| 30 minutes | 54,000 | 108,000 |
| 60 minutes | 108,000 | 216,000 |
| 90 minutes | 162,000 | 324,000 |

**Illustrative disk usage** using hypothetical average PNG sizes in decimal units, excluding archive overhead. Card art, scoreboards and overlay complexity affect actual size.

| Average PNG | 30 minutes at 60 FPS | 60 minutes at 60 FPS |
|---|---:|---:|
| 50 KB | 5.4 GB | 10.8 GB |
| 100 KB | 10.8 GB | 21.6 GB |
| 250 KB | 27 GB | 54 GB |
| 500 KB | 54 GB | 108 GB |

**Verified protections** include reusable canvases, transferable bitmaps, explicit worker-side bitmap closing, one frame in flight, incremental disk writes, release of some cached blobs and normal worker/WebGL cleanup.

**Runtime checks.** Streaming limits queued image data, but ZIP metadata grows with frame count and finalization allocates the central directory. Watch memory during startup, steady rendering, finalization, cancellation and retries. Test beyond 65,535 entries (about 18 minutes 12 seconds at 60 FPS) and 4 GiB, independently and together. Check extraction with the actual production tools.

## 8. Performance opportunities after stabilization

**Recommendations in order**

1. Reuse only the last encoded PNG while the overlay is unchanged. Invalidate it on redraw. A fully static minute currently requires 1,800 or 3,600 encodes at 30 or 60 FPS. One encode could suffice if all pixels are identical. Preserve every numbered entry. This saves encoding work without reducing the required number of files or their stored payloads.
2. Limit preloading to relevant art while preserving cards already visible at the range start and any transitions crossing it.
3. Profile bitmap creation, buffer conversion, event scans, repeated player state calculation, scoreboard preparation, compression and disk writes separately. Reduce allocations where measurements justify it.
4. Keep serial processing as the stability baseline. Evaluate bounded concurrency only with frame ordering, cancellation, write backpressure and memory limits covered by tests.
5. Compare alternative compression options only after defining alpha and visual fidelity requirements. Evaluate a dedicated 2D overlay path to remove the WebGL dependency.
6. Consolidate duplicated redraw logic after establishing preview/export parity tests. Avoid an application-wide rewrite.

## 9. Existing tests, CI and documentation

**Verified.** The only tracked test file found was [deriveState.test.ts](../src/lib/deriveState.test.ts#L35). Its eight Vitest cases cover deterministic initial hand IDs, stable added-card IDs, distinct duplicate copies, removal preserving the remaining copy, deterministic repeated evaluation (lines 35–83), annotation exits with previous positions, reset clearing slots and stale exit removal (lines 84 onward).

[CI build.yml](../.github/workflows/build.yml) runs separate build and test jobs for pull requests targeting `main`. Both use the Node version file and `npm ci`. The jobs run `npm run build` and `npm run test` respectively. Other workflows are `deploy.yml`, `promote.yml` and `release.yml`. No CI run result was verified.

No dedicated automated coverage was found for PNG encoding, alpha preservation, worker fallback, cancellation, ZIP integrity, numbering, range boundaries, animation invalidation, write failures, cleanup or long exports.

| Existing resource | Content |
|---|---|
| [README.md](../README.md) | Overview, features, screenshots and installation |
| [CLAUDE.md](../CLAUDE.md) | Development commands and architecture conventions |
| [CHANGELOG.md](../CHANGELOG.md) | Release history |
| [backlog.md](backlog.md) | Planned work |
| [live-relay-cloud-proposal.md](live-relay-cloud-proposal.md) | Live relay proposal |
| [.github](../.github/) | Issue and pull request templates, automation |

No dedicated exporter guide was found before this audit. Future documentation should cover supported browsers, system requirements, the pipeline, alpha expectations, archive limits, Resolve import, failure recovery and repeatable validation.

## 10. Recommended development priorities and runtime validation

### Phase 1 — Establish a baseline

Run build, lint and tests in a separately authorized development session. Create a deterministic short project with static content, transparent areas, overlapping art, hand changes, annotations, scoreboards and card transitions. Compare preview and decoded PNGs at known timestamps. Record browser, hardware, output destination, timings and peak memory.

### Phase 2 — Fix failure handling

Validate parameters before opening the save picker where practical. Protect the stream from creation through completion, including preload and compositor errors. Add bounded worker waits, message-error handling and cancellation that settles pending requests. Keep cancellation distinct from recoverable encoding failures so aborting does not start fallback encoding. Ensure resources are released on every exit and errors are actionable. Add regression tests for each path.

### Phase 3 — Verify production behaviour

These are proposed tests and expected outcomes. **None were run during this audit.**

| Scenario | Acceptance check |
|---|---|
| One static second at both rates | Exactly 30 or 60 consecutive 1920 × 1080 PNGs. Check fully transparent, partially transparent and opaque pixels. |
| Ten seconds of animation | Compare entrances, holds, exits, hand changes, annotations, hide/show and resets against preview. Check for stale pixels. |
| Partial and fractional ranges | Verify initial state, frame count, numbering, end boundary and alignment in Resolve. Include cards visible before the range. |
| Empty or invalid timeline, missing art, initialization failure | Clear error, no abandoned writable stream and successful retry. |
| Cancel during loading, encoding and writing | Prompt return to idle, no false completion, resources released and file reusable. |
| Worker startup failure, error, malformed response or silence | Verify fallback image equivalence or bounded, clear failure. Confirm cancellation remains effective. |
| Disk write, finalization or close failure | No success message or misleading completed archive. Verify cleanup and retry. |
| More than 65,535 entries and archives above 4 GiB | Verify ZIP64 metadata, extraction, file count, CRCs and decoded samples throughout the archive. |
| Repeated exports and project changes | Measure browser heap, image/GPU memory, retained resources and finalization peaks. Investigate sustained growth. |
| Full-length production match | Extract and import into DaVinci Resolve at matching FPS. Check transparency over gameplay, timing, continuity and final frame. |

### Phase 4 — Optimize

Proceed with section 8 after the reliability checks pass. Compare results against the same baseline project and retain the regression suite. The immediate decision is whether production exports finish, cancel and recover reliably with correct frames.
