# Search accuracy evidence

The checked-in evaluation covers 577 source listings from the current, legacy,
and orphaned VoronUsers catalog tables at upstream commit
`8e5067f4f6457da8a552983dd210ec48c40be2ca`.
The baseline search implementation was `9b882f6`, with 435 catalog entries.

## Verified behavior

- All 562 case-insensitively unique exact titles rank their source mod first.
- Every listing is retrieved by its creator name.
- All 18,464 generated cases retrieve their source listing. The cases vary
  capitalization, separators, surrounding whitespace, and word order.
  These are metamorphic retrieval checks, with the original source row as the
  expected identity. They do not judge the relevance of every returned mod.
- All 1,024 combinations of ten printer filters return exactly the source
  listings marked compatible with every selected printer.
- All 100 authored known-item queries rank their intended source listing first.
  The source title, creator, description, and link accompany every judgment.
- The exported site's search field, spelling feedback, Switchwire checkbox,
  URL restoration, empty state, and reset pass a real Chromium journey.

The original catalog had 876 failed generated cases. The baseline report stores
one representative per affected listing alongside the original failure count.
The expanded catalog adds 142 listings and exposes V0.2, Switchwire, and legacy
printer filters. Legacy and orphaned cards identify their source section.

Search now handles printer punctuation, camel-case names, and arbitrary word
boundaries in complete names. Literal exact names win over normalized aliases.
Approximate spelling matches are labeled in the interface.

## Benchmark interpretation

The first held-out run found 99 of 100 intended mods at rank one. Its failure
was `c92x psych o shafts mount`. The first result remains in
`data/search/held-out-first-run.json`. Complete-name matching across word
boundaries subsequently repaired that failure. The final 100-query score is
therefore calibrated. It is not an untouched held-out estimate.

Final recall and mean reciprocal rank are both 1.0 on this known-item benchmark.
Precision@5 is 0.20. Each query requests one particular named mod, so exactly
one listing is judged relevant. With five as the fixed denominator, the maximum
precision@5 for these judgments is 0.20 even when the correct mod is first.
This benchmark measures named-item retrieval. Broader recommendation questions
would require additional relevance judgments for every candidate.

## Proven limits

Seven names identify multiple source listings. For example, `Filament Runout
Sensor` identifies distinct mods from different creators. A query containing
only that name cannot reveal which creator the person intended. The competing
source paths are recorded in `data/search/coverage.json`.

The orphaned source table references
`orphaned_mods/edwardyeeks/V2.4_z_drive_motor_tensioner_mod`, which is absent
from the pinned upstream tree. The listing remains discoverable with its
original attribution. Three other stale paths were corrected against verified
upstream directories. Catalog coverage here means all rows in the three pinned
README tables. Unlisted files elsewhere in the repository are outside this
coverage claim.

Compatibility comes from explicit source flags. Unknown flags stay unknown.
The search corpus contains catalog summaries and source paths, and does not
index the complete text of every mod README. Unsupported synonyms, information
missing from those summaries, ambiguous intent, and future catalog changes can
still produce failures. These results establish the specific checks above.
Universal accuracy for arbitrary natural-language queries remains unverified.

The static export emits a 376 kB page-data warning. The expanded catalog loads
on the client as before.

## Reproduce

Install dependencies with `npm ci`. Run `npm run smoke` for regression tests,
the complete catalog evaluation, lint, TypeScript checking, and static export.
Install Chromium with `npx playwright install chromium`, then run
`npm run test:ui` to exercise the exported interface.

`npm run refresh:catalog` updates catalog metadata while preserving existing
previews. The existing `npm run parse` also refreshes previews and now includes
all three catalog sections. Network failures abort the refresh before publishing
a partial catalog.

`node --import tsx scripts/audit-catalog.ts` verifies source directories against
the pinned upstream tree. `data/search/coverage.json` contains the upstream
commit and section hashes. The pinned source tables are stored next to it.
The evaluation reports contain the exact catalog SHA-256 and benchmark judgment
SHA-256 so results can be associated with their inputs.

Pull requests run the smoke suite and exported-interface journey in GitHub
Actions. New catalog failures fail the evaluation command.

## Review regressions

The exported-interface server derives its mount path from the export's own
Next.js build data. It serves and visits that path, including the GitHub Pages
prefix used in Actions. The journey has bounded timeouts so missing hydration
fails the job promptly.

Printer versions normalize to one token. A V2.4 listing and a separate V1.1
mention cannot combine into a V2.1 match. A synthetic cross-field regression
and the catalog's C17-EXT counterexample enforce that distinction.
