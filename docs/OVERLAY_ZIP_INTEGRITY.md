# Transparent overlay ZIP integrity

## Evidence and scope

The Ontario Pauper Classic **Round 3** controlled test exported 00:01:00 to
00:01:01 at 30 FPS. The 20,384,932-byte archive contained 30 identical
1920 × 1080 RGBA PNGs numbered from `frame_000001.png` to `frame_000030.png`.
Each stored payload was 679,373 bytes. Independent CRC32 calculations matched
`519BB69E` for every frame. PNG chunk checksums and decoded alpha were valid.

| Record | Observed bytes or values |
| --- | --- |
| Local file header | Flags at +6 were `08 00`, method 0, CRC and sizes zero |
| File data | 46 bytes after each local header start, including the filename |
| Signed descriptor | `50 4B 07 08 9E B6 9B 51 CD 5D 0A 00 CD 5D 0A 00` |
| Central entry | Flags at +8 were `00 00`, correct CRC, sizes and local offset |
| Directory | 30 × 62 bytes at offset 20,383,050 |
| End record | 22 bytes at offset 20,384,910 |

Bit 3 signals that the file data is followed by a descriptor. The two
headers disagreed on all 30 entries. See the [ZIP specification](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT)
sections 4.3.9 and 4.4.4, and the [7-Zip header check](https://github.com/ip7z/7zip/blob/main/CPP/7zip/Archive/Zip/ZipIn.cpp#L1349-L1353).

A controlled repair of a separate copy set bit 3 in the central records.
Exactly **30 bytes changed and zero PNG payload bytes changed**. Every PNG
matched its original byte for byte. All timestamps stayed unchanged, including
the 17 local times that differed from their central records. The original
archive's SHA-256 remained unchanged.

| 7-Zip 26.06 x64 integrity test | Result | Exit code |
| --- | --- | ---: |
| Original Round 3 test | 30 header errors | 2 |
| Repaired copy | Everything is Ok, 30 files | 0 |

This experiment verified the metadata correction. The original **Round 4**
full-match archive had header warnings. Their cause and that archive's payload
integrity remain unverified. The production results below cover a fresh export.

## Windows runtime validation

The operator reported the following results for fresh exports from the
corrected application on Windows.

| Export | 7-Zip integrity | Extraction |
| --- | --- | --- |
| 30 frames | Passed | Passed |
| 300 animated frames | Passed | Passed |
| 1,800 animated frames | Passed | Unreported |
| 9,000 frames, physical ZIP64 | Passed | Passed |

The five-minute ZIP64 archive measured **4,384,425,391 bytes**. All 9,000
extracted frames were verified in sequence from `frame_000001.png` through
`frame_009000.png`. Transparent compositing and animation playback both
passed in DaVinci Resolve.

Observed export speed was approximately **8–10 FPS**. Exact elapsed time
and peak memory were not recorded here.

### Round 4 production validation

The full-match transparent overlay export completed successfully at **30 FPS**.
The user confirmed import, visual compositing and synchronization in DaVinci
Resolve.

| Check | Result |
| --- | --- |
| Physical ZIP64 archive | 11,866,973,960 bytes |
| 7-Zip 26.06 integrity test | Passed |
| Full extraction | Passed without errors, 11,861,077,230 bytes extracted |
| PNG frames | 41,510, from `frame_000001.png` through `frame_041510.png` |
| Observed export speed | Approximately 11–13 FPS during production. The final average was not recorded. |

The exporter rounds the selected duration multiplied by FPS up to the next
whole frame when the result is fractional. Rounding in the displayed duration
most likely explains the apparent one-frame discrepancy. The exact underlying
duration remains unconfirmed. The investigation found no evidence of an
off-by-one defect.

### Remaining validation and usability

- Test and extract a physical archive with more than 65,535 entries. Round 4
  crossed the 4 GiB size boundary. Only in-memory tests have exceeded the
  entry-count limit.
- Validate a production export at 60 FPS.
- As a future usability improvement, display the exact calculated frame count
  so users can check the export without relying on the rounded duration.

## Dependency and decision

The installed and locked version is fflate 0.8.4. In its
`esm/browser.js`, line 1880 derives bit 3 from whether the compressed size is
negative. The streaming writer passes -1 for local headers (2105), emits
descriptors (2147–2154), and supplies actual sizes for central records (2203).
A one-byte stored entry reproduced the mismatch without a browser or disk.

The upstream review found the same logic in the [header writer](https://github.com/101arrowz/fflate/blob/master/src/index.ts#L2664-L2672)
and no verified corrected [release](https://github.com/101arrowz/fflate/releases).
The [Windows extraction fix](https://github.com/101arrowz/fflate/pull/297)
concerns DEFLATE. An [older 7-Zip discussion](https://github.com/101arrowz/fflate/discussions/92)
does not establish a fix for this version. Recheck upstream before upgrading.

The feature-local adapter avoids a dependency fork, install-time patch,
or library replacement. It only handles this exporter's streaming format.
It does not open existing archives or change project files.

## Writer contract

- `pipeline.ts` sends one complete PNG per `ZipPassThrough` entry. It awaits
  the serialized writes before advancing a frame. The worker, fallback,
  rendering and Store compression are unchanged.
- `overlayZip.ts` checks each local header, sequential frame name, flags,
  zero placeholders, one payload chunk and signed 16-byte descriptor. It
  compares both descriptor sizes with the actual payload length. It retains
  the CRC, length and UTF-8 bit in typed arrays (nine bytes per frame, about
  0.93 MiB for 108,000 frames). It does not retain image data or recompute
  payload checksums in production.
- The final callback must contain the entire single-disk directory and
  footer, without an archive comment. The validator compares counts,
  directory bounds, accumulated byte positions, flags, names, Store method,
  CRCs and sizes. It walks variable-length records and checks ZIP64 extra
  fields and locator against observed offsets. It reads 64-bit values as
  BigInt and rejects values beyond safe integer precision.
- The adapter sets only central bit 3 in place. Correct flags remain unchanged.
  A rejected buffer is never submitted for writing. Queue rejection skips
  subsequent writes and reaches the existing abort and cleanup path.
  Success requires a validated final callback, drained writes, a cancellation
  check and successful close.
- The validation pass is linear in entry count. fflate still retains entry
  metadata and allocates the final directory. The observed export speed
  does not isolate validation overhead. Changes in chunk boundaries, local
  extra fields, per-image ZIP64 descriptors or directory encoding require
  review before accepting a different writer.

## Automated evidence

The original regression called `exportTransparentOverlay` with a simulated
canvas and sink and the real `fflate/browser` writer. Before the change,
Vitest exited 1 with one failed test at the central flag comparison
(`expected +0 to be 8`). The same test passed after integration.

Windows, Node 24.24.0, npm 11.21.3, Vitest 4.1.10 and Vite 8.0.7 were used.
The suite passed 63 tests across two files, including 55 ZIP cases. Both
TypeScript projects passed non-emitting checks. Vite built 18 outputs in
memory. The standard disk-writing build was excluded by the four-file
write restriction. Cache-free Vitest used the runner config loader with
the repository directory supplied as `__dirname`. Lint reproduced the
[baseline](TESTING_BASELINE.md) of 55 errors and 13 warnings, with none
in the changed files.

For normal development run `npm run build`, `npm run test` and `npm run lint`.
The ZIP suite checks one, 30 and 60 entries, identical and different RGBA
fixtures, byte equality, independent Node CRC32, metadata preservation,
idempotence, malformed records, delayed writes, cancellation, failed writes,
validation rejection and failed close.

### ZIP64 coverage and limits

- Real browser-module output with empty entries passed at 65,534, 65,535
  and 65,536 entries in memory. The last case emitted a ZIP64 footer.
- Synthetic directory fixtures passed with local offsets 4,294,967,294
  through 4,294,967,297 and 8,589,934,592. Corrupted fields and unsafe
  offsets were rejected. These fixtures simulate preceding data lengths.
  They do not exercise physical multi-gigabyte writes or extraction.
- fflate 0.8.4 uses strict greater-than thresholds, writes both sizes and
  the offset in ZIP64 extra field 1 for large offsets, and emits entry
  extraction version 2.0 even when a central entry uses ZIP64. The adapter
  preserves these fields. Exact sentinel handling and reader interoperability
  remain risks. No independent ZIP64 failure has been established.

## Windows acceptance procedure

1. Use Chrome or Edge and a fresh destination outside any compression
   watcher. Keep previous files untouched. Repeat the Round 3 settings
   above. Repeat at 60 FPS and with an interval containing visible motion,
   transparent, partially transparent and opaque areas.
2. Test each untouched application output with 7-Zip. For example, with
   `7z.exe` available on PATH and a new empty extraction directory, run

   ```powershell
   7z.exe t .\overlay.zip
   if ($LASTEXITCODE -ne 0) { throw 'ZIP test failed' }
   7z.exe x .\overlay.zip -o.\overlay-frames
   if ($LASTEXITCODE -ne 0) { throw 'ZIP extraction failed' }
   ```

3. Require zero warnings, the expected count and consecutive six-digit
   names starting at 1. Compare decoded frames with the preview at the
   start, middle and last sample using start + index / FPS, indexed from 0.
   Check movement and alpha edges in DaVinci Resolve over a contrasting
   background and then gameplay footage at the matching frame rate.
4. Repeat with physical output whose local header offsets exceed 4 GiB,
   another sequence exceeding 65,535 entries and a representative full
   match. Verify frames on both sides of each boundary. Check cancellation
   and simulated disk failure separately. Neither may report completion.
5. Record revision, Windows and browser versions, project settings, elapsed
   time, peak memory, archive size, counts, exit codes and visual checks.
   Full-match readiness requires successful physical ZIP64 and Resolve tests.

## Removal and rollback

When a maintained upstream version passes the direct browser-writer
regression without correction, repeat the Windows and ZIP64 checks. Remove
the adapter and its integration after verification. Keep independent output
and failure tests, retiring only adapter-specific fixtures.

To roll back, restore the prior ZIP callback, entry naming and flush logic
in `pipeline.ts` together and remove the adapter and tests that import it.
Retain this evidence and rerun the checks. Rolling back restores the known
header risk. No project migration or dependency reversal is needed.
