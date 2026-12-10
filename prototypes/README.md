# Voron Mod Hub discovery prototype

Open `discovery.html` directly in a browser. The catalog and three creator thumbnails are embedded. Other thumbnails load from their existing locations when available.

## Decision

Keep search and printer selection together. Use compact rows with a single source action. Show the exact catalog claim in words, and put revision-unspecified matches below explicit matches. Keep the existing intersection behavior for shared links with multiple printer filters. Test a two-mod shortlist without making it a prerequisite for opening instructions.

The council agreed on accurate printer labels, denser results and source validation. The product seat favored a single “My printer” scope and a verified repository folder with files alongside instructions. The UX seat favored compact rows and deferring comparison because the catalog has little structured comparison data. The search seat favored a verified README with a folder fallback, exact-revision labels and recovering from individual constraints. The prototype uses the direct README and keeps comparison optional. The current data can support comparing creator notes and listed printers. Hardware and clearance decisions still require the creator’s documentation.

## Replay

The live baseline served 436 mods at `https://cdracars.github.io/voron-mod-hub/`. The local search checkout was inspected with 577 mods and uncommitted changes on top of `fa053cb803fb10e46e11834f0aad7cad06bc5297`. The standalone prototype uses the 577 catalog rows at VoronUsers `8e5067f4f6457da8a552983dd210ec48c40be2ca`. No production code is part of this branch.

| Journey | Live site | Prototype |
| --- | --- | --- |
| Find `stealtburner rapido` | Zero matches. Correcting the query finds one mod. | Finds Stealthburner Rapido UHF and explains the spelling recovery. |
| Find a `bedfan` for `V2.4r2` | Exact-revision query yields zero. Printer selection stops at V2.4. | One explicit match for the query and selected revision. Creator README opens directly. |
| Read the 3mm Top Hat Panels Clips instructions | Finds the mod and offers a case-mismatched `README.md` URL. | Uses the exact `Readme.md` path. Shows the upstream V0.2 listing alongside the creator description about V0.1 panels. |
| Compare V2.4 and Trident `spool holder` results | The shared filter returns three mods. Comparing longer creator instructions requires browsing out to the sources. | Restores query, title sort and both printer filters. Shows the same three titles and puts the two selected candidates together after two Compare actions. |
| Recover from `stealthburner rapido` with V1.8 selected | Turning off V1.8 restores one result. The empty-state buttons offer a full reset. | The empty state identifies the constraint. One action removes V1.8, keeps the current query and sort, and moves focus to results. |

At 390 × 844 CSS pixels, the first title appeared at 989 px on the live site and 248 px in the prototype. The prototype’s second full result ended at 506 px. At 1280 CSS pixels, the live first linked title was at 802 px and the prototype title was at 292 px. No horizontal overflow was observed at 320, 390 or 1280 px.

The live keyboard pass took 13 presses of Tab to focus the first README. The prototype exposes a first-focusable skip link to the results and two tab stops per row. Its intended path is Tab, Enter, Tab to focus the first source link. The preview probe verified focus on the comparison, recovery and Load more paths. A screen reader and physical keyboard pass on the prototype remain to be done.

Three warm runs of the correctly spelled search recorded median input-to-DOM times of 4.9 ms on the live site and 0.5 ms in the 390 px prototype preview. This probe compares two implementations and catalog sizes in different browser surfaces. It measures DOM updates only. It does not establish a human task-time speedup. The target of removing 90% of interaction steps was not demonstrated. In the ordinary successful search path, entering the query and activating the source link are still necessary.

The pinned Git tree confirms 529 README paths and another 33 existing source folders. The 15 missing folders direct visitors to the upstream catalog with an explicit status. Folder and catalog fallbacks do not imply instructions are available. Creator thumbnails are from the VoronUsers Waveshare Display and Ballpoint Pen DIN Clips folders and the cached PEI Stop image in `public/mod-images`.

## Ship order

1. Preserve exact upstream printer claims and resolve source paths against the Git tree during catalog refresh.
2. Land the compact result list with early mobile results, keyboard skip navigation and recovery that keeps the query and sort. Keep existing permalink semantics.
3. Test the optional shortlist with actual printer owners. Measure outbound tabs, choice time and whether people distinguish an exact revision from a family listing. Ship comparison if it materially helps those tasks.
