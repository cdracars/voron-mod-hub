# Voron Mod Hub: static catalog quick wins

## Scope and order

1. Recover existing upstream previews. Treat broken or undiscovered images as importer problems before making renders. Run from a pinned catalog and keep working previews intact.
2. Improve browser search. Maintain the static export and existing shared links.
3. Add optional printer filter mode and streamline the cards. These are specified for a separate change after search; not part of the importer PR.
4. Only then consider a bounded offline CAD render batch for truly missing previews. Not required to release search. Never replace original photos or imply a render is a successful print.

Use the current Next.js static export on GitHub Pages. Do not add API routes, a database, an external search service, sessions, or a runtime GitHub client. The build may fetch public sources, validate/preprocess assets and package JSON and files. The browser reads the built catalog and filters locally. Respect the `/voron-mod-hub/` base path on every asset and test a static export served there, not only the dev server.

## 1. Image recovery

- Prefer valid, explicitly curated upstream image metadata; fall back to the actual case-preserved README and eligible existing assets. Support extensionless GitHub attachments only when verified as images. Don't confuse an HTTP OK page, Git LFS pointer, or application icon with a preview.
- Version away stale negative cache entries and distinguish missing, failed to check, and recovered. Preserve working prior previews if a run hits transient errors. Keep upstream attribution and source references.
- Acceptance: the lowercase CornerPanel Spool Holder and Deck Panel Support Clips and mixed-case ESP32 DIN Rail Bracket recover their pictures. Tests cover metadata, extensionless assets, old misses and a working preview. Measure total, protected, recovered and unresolved against the same pinned input; don't turn 88 upstream-image leads into an automatic recovery claim. Do not generate CAD previews in this change.

## 2. Search

- Normalize case, accents, whitespace and punctuation when comparing. Match all meaningful query tokens independent of their order. Recognize known joined/split terms such as Stealthburner and toolhead. Prefer exact title, then title prefix, then other title matches, then creator/description for relevance. Avoid accidental short-token matches where practical.
- Default to relevance when a query is active and no explicit sort was chosen; with no query keep recent as the default. Preserve explicitly selected sort and existing `q`, `printers` and `sort` URL values. Reset pagination on search/filter changes. No new search dependency unless justified by a measured gap.
- Acceptance: `stealth burner`, `Stealthburner`, and `stealth-burner` find relevant titles in fixture data; `tool head` finds toolhead entries; `holder spool` includes `Spool Holder`; a nonsense query stays empty. Test exact-title ranking, creator match, punctuation, explicit sorts, empty query, URL reload, and focused input across searches. Replay on the 435-card snapshot: current literal search gives 0 for `stealth burner` and `tool head`. Report actual candidate results separately from ranking quality.

## 3. Filters and cards

- Preserve current **Match all** behavior for shared URLs and add an explicit **Match any** option. Put the choice in the URL using a new optional parameter and omit the default. Neither mode treats unknown as compatible. In the pinned snapshot, V2.4 plus Trident yields 79 for all versus 269 for any. Reset and reload must preserve the intended scope.
- Consolidate redundant source actions into one clear primary link per card. Keep a distinct README link only when it points to a verified separate destination. Give compatibility an accessible text equivalent (compatible, unconfirmed, or not listed) instead of depending on color or a hidden glyph.
- Keep existing photos intact. Fit future CAD renders uncropped in a consistent card frame, label them as CAD renders, and handle load failure without exposing a broken image. Prefer a verified fallback before a placeholder.
- Test the actual exported page at mobile and desktop widths. With a keyboard, verify focus visibility, that a card has one primary source stop, filters announce their state, and loading more does not displace focus. Check one representative card with a screen reader. Do not claim a compatibility guarantee.

## Delivery

Keep importer, search and later UI changes independently reviewable. Run unit/fixture tests, lint, and a static build. Document exact test inputs and what did not run. Review the image recovery first, then search. No deploy is required to validate either change.
