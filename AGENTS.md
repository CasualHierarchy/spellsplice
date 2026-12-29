# Casual Hierarchy MTG — SpellSplice

Develop SpellSplice into a comprehensive Magic: The Gathering video production application. Initially, use SpellSplice to produce transparent overlays and DaVinci Resolve for editing and final rendering.

## Working rules

- Check the current branch and working tree with `git status -sb` before editing. Work exclusively on `casual-hierarchy` unless explicitly instructed otherwise. Keep `main` separate from custom development. If the branch is wrong, pause and report it.
- Obtain explicit authorization before committing, pushing, merging, switching branches or installing dependencies. This includes `npm install` and `npm ci`.
- Never commit credentials or private information. Use repository-relative paths and keep personal details and private machine paths out of public documentation and examples.
- Preserve compatibility with upstream SpellSplice releases. Keep upstream documentation intact and follow existing project conventions. Check the impact on saved projects and export formats when changing either.

## Development priorities

1. Make transparent overlay exports reliable and verify ZIP integrity.
2. Improve export speed, reduce memory use and shrink output files.
3. Automate post-export processing.
4. Integrate with DaVinci Resolve.
5. Improve editing workflows.
6. Add MTG-specific production features.
7. Expand into a comprehensive video production application.

Correctness and reliability take priority over performance at every stage.

## Before proposing changes

Treat the current repository as the source of truth. Read the relevant implementation, callers and tests. Consult [README.md](README.md) for setup, [CLAUDE.md](CLAUDE.md) for architecture and conventions, and [package.json](package.json) for available commands.

Use [the initial audit](docs/INITIAL_AUDIT.md) as a historical baseline only. Recheck each relevant finding against current code and reproduce runtime issues where possible. Distinguish what code inspection confirms, what tests demonstrate and what remains suspected.

Prefer small, incremental, testable changes over rewrites. Follow the existing feature structure and Prettier settings, including four-space indentation, single quotes and trailing commas. Avoid unrelated formatting changes.

## Verification and documentation

Target Windows with Node.js 24 and npm. After source changes, run `npm run build` for type checking and the production build, `npm run test` for automated tests and `npm run lint` for lint checks. Add focused regression tests where practical. Report any skipped or blocked checks and why.

For export changes, use a repeatable short project with transparent areas and moving overlays. Test the ZIP for errors, extract it and verify frame count and numbering against the selected range. Compare decoded PNGs with the preview at known times. Check transparency over a contrasting background in Resolve when available. For failure handling, verify that cancellation and write errors cannot be mistaken for success.

Maintain technical decisions, known issues, benchmarks and repeatable testing procedures under `docs/`. For performance comparisons, use the same project and export settings. Record the environment, elapsed time, peak memory and output size alongside correctness checks.

Explain important findings and changes in plain language for someone with limited coding experience. Describe the effect on their workflow, the evidence and any remaining uncertainty.
