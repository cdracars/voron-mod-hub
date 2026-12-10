import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { ModsData } from "../src/lib/types";
import { parseCatalog, resolveCatalogSources, type UpstreamTreeEntry } from "./catalog";
import { resolvePreviewImages, type ImageCache } from "./previews";

test("reads all pinned upstream sections and preserves compatibility evidence", () => {
  const current = parseCatalog(readFileSync("data/search/current-catalog.md", "utf8"), "printer_mods", "current");
  const legacy = parseCatalog(readFileSync("data/search/legacy-catalog.md", "utf8"), "legacy_printers/printer_mods", "legacy");
  const orphaned = parseCatalog(readFileSync("data/search/orphaned-catalog.md", "utf8"), "orphaned_mods", "orphaned");
  assert.deepEqual([current.length, legacy.length, orphaned.length], [436, 133, 8]);
  const fanny = current.find((mod) => mod.title === "FANnypack zero")!;
  assert.equal(fanny.compatibility.v0_2, "\u2713");
  assert.equal(fanny.compatibility.switchwire, "\u2713");
  assert.equal(fanny.compatibility.v0_1, "?");
  const fan = legacy.find((mod) => mod.title === "Fan Covers")!;
  assert.equal(fan.compatibility.v2_1, "\u2713");
  assert.equal(fan.compatibility.v2_4, "?");
  assert.ok(legacy.find((mod) => mod.title === "Toolhead Indicator Mounts")!.repoPath?.endsWith("toolhead_indicator_mounts"));
  assert.equal(orphaned.find((mod) => mod.title === "Rail Alignment")!.compatibility.v2_4, "\u2713");
});

test("preserves each source printer label exactly as the upstream catalog wrote it", () => {
  const current = parseCatalog(readFileSync("data/search/current-catalog.md", "utf8"), "printer_mods", "current");
  const legacy = parseCatalog(readFileSync("data/search/legacy-catalog.md", "utf8"), "legacy_printers/printer_mods", "legacy");
  const orphaned = parseCatalog(readFileSync("data/search/orphaned-catalog.md", "utf8"), "orphaned_mods", "orphaned");
  const labels = (mods: typeof current, title: string) => mods.find((mod) => mod.title === title)!.printerLabels;
  assert.deepEqual(labels(current, "Ballpoint pen spring DIN clips"), ["V2.4r2", "VT"]);
  assert.deepEqual(labels(current, "CYD Screen Case"), ["VSW"]);
  assert.deepEqual(labels(legacy, "Fan Covers"), ["V1.6", "V2.1", "V2.2"]);
  assert.deepEqual(labels(orphaned, "Rail Alignment"), ["V2.4"]);
  const broad = current.filter((mod) => mod.printerLabels?.includes("V2"));
  assert.equal(broad.length, 2);
  for (const mod of broad) {
    assert.deepEqual([mod.compatibility.v2_4, mod.compatibility.v2_1, mod.compatibility.v2_2], ["?", undefined, undefined]);
  }
});

test("resolves verified README capitalization, folder fallback, and unavailable source states across sections", () => {
  const current = parseCatalog([
    "| Creator | Mod title | Description | Printer compatibility | Last Changed |",
    "| LoCoCNC | [3mm Top Hat Panels Clips](LoCoCNC/3mm_tophat_panel_parts) | Required for 3mm panels | V0.2 | 2024-01-08T16:38:25+00:00 |",
    "| davidauvergne | [Center_cable_management_duct](davidauvergne/Center_cable_management_duct) | Cable duct | V2.4 | 2024-01-08T16:38:25+00:00 |",
  ].join("\n"), "printer_mods", "current");
  const legacy = parseCatalog([
    "| Creator | Mod title | Description | V1.6 | V2.1 | V2.2 |",
    "| 3D_Black | [Fan Covers](3D_Black/Fan_Covers) | 40mm fan covers | :heavy_check_mark: | :heavy_check_mark: | :heavy_check_mark: |",
    "| PhilLeMint | [C920 Mount](PhilLeMint/c920_Mount) | Camera mount | :x: | :heavy_check_mark: | :x: |",
  ].join("\n"), "legacy_printers/printer_mods", "legacy");
  const orphaned = parseCatalog([
    "| Creator | Mod title | Description | V2.4 |",
    "| edwardyeeks | [Decontaminator Purge Bucket & Nozzle Scrubber](edwardyeeks/Decontaminator_Purge_Bucket_&_Nozzle_Scrubber) | Purge bucket | :heavy_check_mark: |",
    "| edwardyeeks | [V2.4 Z Drive Motor Tensioner Mod](edwardyeeks/V2.4_z_drive_motor_tensioner_mod) | Braced motor tensioner | :heavy_check_mark: |",
  ].join("\n"), "orphaned_mods", "orphaned");

  const tree: UpstreamTreeEntry[] = [
    { path: "printer_mods/LoCoCNC/3mm_tophat_panel_parts", type: "tree" },
    { path: "printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md", type: "blob" },
    { path: "printer_mods/davidauvergne/Center_cable_management_duct", type: "tree" },
    { path: "printer_mods/davidauvergne/Center_cable_management_duct/README.txt", type: "blob" },
    { path: "legacy_printers/printer_mods/3D_Black/Fan_Covers", type: "tree" },
    { path: "legacy_printers/printer_mods/3D_Black/Fan_Covers/Fan_cover_2holes.STL", type: "blob" },
    { path: "legacy_printers/printer_mods/PhilLeMint/c920_Mount", type: "tree" },
    { path: "legacy_printers/printer_mods/PhilLeMint/c920_Mount/ReadMe", type: "blob" },
    { path: "orphaned_mods/edwardyeeks/Decontaminator_Purge_Bucket_&_Nozzle_Scrubber", type: "tree" },
    { path: "orphaned_mods/edwardyeeks/Decontaminator_Purge_Bucket_&_Nozzle_Scrubber/README.md", type: "blob" },
  ];

  const resolved = resolveCatalogSources([...current, ...legacy, ...orphaned], tree);
  const byTitle = (title: string) => resolved.find((mod) => mod.title === title)!;

  const clips = byTitle("3mm Top Hat Panels Clips");
  assert.equal(clips.sourceStatus, "readme");
  assert.equal(clips.readmePath, "printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md");
  assert.equal(clips.readmeUrl, "https://github.com/VoronDesign/VoronUsers/blob/main/printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md");
  assert.equal(clips.link, "https://github.com/VoronDesign/VoronUsers/tree/main/printer_mods/LoCoCNC/3mm_tophat_panel_parts");

  const txtDoc = byTitle("Center_cable_management_duct");
  assert.equal(txtDoc.sourceStatus, "readme");
  assert.equal(txtDoc.readmePath, "printer_mods/davidauvergne/Center_cable_management_duct/README.txt");
  assert.equal(txtDoc.readmeUrl, "https://github.com/VoronDesign/VoronUsers/blob/main/printer_mods/davidauvergne/Center_cable_management_duct/README.txt");

  const folderOnly = byTitle("Fan Covers");
  assert.equal(folderOnly.sourceStatus, "folder");
  assert.equal(folderOnly.readmePath, undefined);
  assert.equal(folderOnly.readmeUrl, undefined);
  assert.equal(folderOnly.link, "https://github.com/VoronDesign/VoronUsers/tree/main/legacy_printers/printer_mods/3D_Black/Fan_Covers");

  const extensionless = byTitle("C920 Mount");
  assert.equal(extensionless.sourceStatus, "readme");
  assert.equal(extensionless.readmePath, "legacy_printers/printer_mods/PhilLeMint/c920_Mount/ReadMe");
  assert.equal(extensionless.readmeUrl, "https://github.com/VoronDesign/VoronUsers/blob/main/legacy_printers/printer_mods/PhilLeMint/c920_Mount/ReadMe");

  const encoded = byTitle("Decontaminator Purge Bucket & Nozzle Scrubber");
  assert.equal(encoded.sourceStatus, "readme");
  assert.equal(encoded.readmeUrl, "https://github.com/VoronDesign/VoronUsers/blob/main/orphaned_mods/edwardyeeks/Decontaminator_Purge_Bucket_%26_Nozzle_Scrubber/README.md");

  const absent = byTitle("V2.4 Z Drive Motor Tensioner Mod");
  assert.equal(absent.sourceStatus, "unavailable");
  assert.equal(absent.readmePath, undefined);
  assert.equal(absent.readmeUrl, undefined);
  assert.equal(absent.creator, "edwardyeeks");
  assert.equal(absent.authorSlug, "edwardyeeks");
  assert.deepEqual(absent.printerLabels, ["V2.4"]);
});

test("revisits cached null previews when the resolved README path changes and skips folder or unavailable mods", async () => {
  const current = parseCatalog([
    "| Creator | Mod title | Description | Printer compatibility | Last Changed |",
    "| LoCoCNC | [3mm Top Hat Panels Clips](LoCoCNC/3mm_tophat_panel_parts) | Required for 3mm panels | V0.2 | 2024-01-08T16:38:25+00:00 |",
    "| SameDoc | [Unchanged Null](SameDoc/unchanged_null) | No image | V2.4 | 2024-01-08T16:38:25+00:00 |",
    "| Renamed | [Renamed Readme](Renamed/renamed_readme) | Doc case changed | V2.4 | 2024-01-08T16:38:25+00:00 |",
    "| CachedOk | [Cached Preview](CachedOk/cached_preview) | Already cached | V2.4 | 2024-01-08T16:38:25+00:00 |",
  ].join("\n"), "printer_mods", "current");
  const legacy = parseCatalog([
    "| Creator | Mod title | Description | V2.4 |",
    "| 3D_Black | [Fan Covers](3D_Black/Fan_Covers) | 40mm fan covers | :heavy_check_mark: |",
    "| Badnoob | [Serial Plate](Badnoob/Serial_Plate) | Legacy plate | :heavy_check_mark: |",
  ].join("\n"), "legacy_printers/printer_mods", "legacy");
  const orphaned = parseCatalog([
    "| Creator | Mod title | Description | V2.4 |",
    "| edwardyeeks | [V2.4 Z Drive Motor Tensioner Mod](edwardyeeks/V2.4_z_drive_motor_tensioner_mod) | Braced motor tensioner | :heavy_check_mark: |",
  ].join("\n"), "orphaned_mods", "orphaned");

  const tree: UpstreamTreeEntry[] = [
    { path: "printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md", type: "blob" },
    { path: "printer_mods/SameDoc/unchanged_null/README.md", type: "blob" },
    { path: "printer_mods/Renamed/renamed_readme/readme.md", type: "blob" },
    { path: "printer_mods/CachedOk/cached_preview/README.md", type: "blob" },
    { path: "legacy_printers/printer_mods/3D_Black/Fan_Covers/Fan_cover_2holes.STL", type: "blob" },
    { path: "legacy_printers/printer_mods/Badnoob/Serial_Plate/readme.md", type: "blob" },
  ];

  const mods = resolveCatalogSources([...current, ...legacy, ...orphaned], tree);
  const cache: ImageCache = {
    // Legacy cache entry without readmePath (previously assumed README.md)
    "LoCoCNC/3mm_tophat_panel_parts": { image: null, lastChanged: "2024-01-08T16:38:25+00:00" },
    // Same resolved README.md and same lastChanged -> should NOT refetch
    "SameDoc/unchanged_null": { image: null, lastChanged: "2024-01-08T16:38:25+00:00", readmePath: "printer_mods/SameDoc/unchanged_null/README.md" },
    // Explicit cached readmePath changed from Readme.md to readme.md -> MUST refetch
    "Renamed/renamed_readme": { image: null, lastChanged: "2024-01-08T16:38:25+00:00", readmePath: "printer_mods/Renamed/renamed_readme/Readme.md" },
    // Cached valid image with matching README.md -> should reuse without fetching
    "CachedOk/cached_preview": { image: "https://example.com/cached.jpg", lastChanged: "2024-01-08T16:38:25+00:00" },
  };

  const fetched: string[] = [];
  const docs: Record<string, string> = {
    "printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md": "![clips](./images/clips.png)",
    "printer_mods/Renamed/renamed_readme/readme.md": "<img src=\"photo.jpg\" />",
    "legacy_printers/printer_mods/Badnoob/Serial_Plate/readme.md": "![plate](Images/plate.png)",
  };

  await resolvePreviewImages(mods, cache, {
    fetchReadme: async (readmePath) => {
      fetched.push(readmePath);
      return docs[readmePath];
    },
    materializeImage: async (url) => url,
    localFileExists: async () => true,
  });

  const byTitle = (title: string) => mods.find((mod) => mod.title === title)!;
  assert.deepEqual(fetched.sort(), [
    "legacy_printers/printer_mods/Badnoob/Serial_Plate/readme.md",
    "printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md",
    "printer_mods/Renamed/renamed_readme/readme.md",
  ]);
  assert.equal(
    byTitle("3mm Top Hat Panels Clips").image,
    "https://raw.githubusercontent.com/VoronDesign/VoronUsers/main/printer_mods/LoCoCNC/3mm_tophat_panel_parts/images/clips.png",
  );
  assert.equal(
    cache["LoCoCNC/3mm_tophat_panel_parts"].readmePath,
    "printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md",
  );
  assert.equal(
    byTitle("Renamed Readme").image,
    "https://raw.githubusercontent.com/VoronDesign/VoronUsers/main/printer_mods/Renamed/renamed_readme/photo.jpg",
  );
  assert.equal(byTitle("Cached Preview").image, "https://example.com/cached.jpg");
  assert.equal(byTitle("Unchanged Null").image, undefined);
  assert.equal(byTitle("Fan Covers").image, undefined);
  assert.equal(byTitle("V2.4 Z Drive Motor Tensioner Mod").image, undefined);
  assert.equal(
    byTitle("Serial Plate").image,
    "https://raw.githubusercontent.com/VoronDesign/VoronUsers/main/legacy_printers/printer_mods/Badnoob/Serial_Plate/Images/plate.png",
  );
  assert.equal(
    cache["legacy_printers/printer_mods/Badnoob/Serial_Plate"].readmePath,
    "legacy_printers/printer_mods/Badnoob/Serial_Plate/readme.md",
  );
});

test("checked-in catalog records verified README capitalization, folder fallback, and unavailable source states", () => {
  const { mods } = JSON.parse(readFileSync(new URL("../public/mods.json", import.meta.url), "utf8")) as ModsData;
  assert.ok(mods.every((mod) => mod.sourceStatus === "readme" || mod.sourceStatus === "folder" || mod.sourceStatus === "unavailable"));

  const clips = mods.find((mod) => mod.title === "3mm Top Hat Panels Clips")!;
  assert.equal(clips.sourceStatus, "readme");
  assert.equal(clips.readmePath, "printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md");
  assert.equal(
    clips.readmeUrl,
    "https://github.com/VoronDesign/VoronUsers/blob/main/printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md",
  );

  const folderOnly = mods.find((mod) => mod.repoPath === "legacy_printers/printer_mods/3D_Black/Fan_Covers")!;
  assert.equal(folderOnly.sourceStatus, "folder");
  assert.equal(folderOnly.readmeUrl, undefined);
  assert.equal(folderOnly.readmePath, undefined);
  assert.equal(
    folderOnly.link,
    "https://github.com/VoronDesign/VoronUsers/tree/main/legacy_printers/printer_mods/3D_Black/Fan_Covers",
  );

  const absent = mods.find((mod) => mod.repoPath === "orphaned_mods/edwardyeeks/V2.4_z_drive_motor_tensioner_mod")!;
  assert.equal(absent.sourceStatus, "unavailable");
  assert.equal(absent.readmeUrl, undefined);
  assert.equal(absent.readmePath, undefined);
  assert.equal(absent.creator, "edwardyeeks");
  assert.equal(absent.authorSlug, "edwardyeeks");
});
