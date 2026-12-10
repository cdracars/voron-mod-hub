import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Mod, ModsData } from "../src/lib/types";
import { parseCatalog, resolveCatalogSources, type UpstreamTreeEntry } from "./catalog";
import { resolvePreviewImages, type ImageCache } from "./previews";
import { formatDay, formatMoment } from "../src/lib/dates";

test("malformed upstream dates are omitted without preventing a catalog render", () => {
  assert.equal(formatDay("not a date"), undefined);
  assert.equal(formatMoment(""), undefined);
  assert.equal(formatDay("2024-01-08T16:38:25+00:00"), "Jan 8, 2024");
});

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

test("refreshed catalog source metadata stays internally consistent", () => {
  const { mods } = JSON.parse(readFileSync(new URL("../public/mods.json", import.meta.url), "utf8")) as ModsData;
  assert.ok(mods.length > 0);
  for (const mod of mods) {
    assert.ok(["readme", "folder", "unavailable"].includes(mod.sourceStatus ?? ""), mod.title);
    if (mod.sourceStatus === "readme") {
      assert.ok(mod.readmePath?.startsWith(`${mod.repoPath}/`), mod.title);
      const encoded = mod.readmePath!.split("/").map(encodeURIComponent).join("/");
      assert.equal(mod.readmeUrl, `https://github.com/VoronDesign/VoronUsers/blob/main/${encoded}`);
    } else {
      assert.equal(mod.readmeUrl, undefined, mod.title);
      assert.equal(mod.readmePath, undefined, mod.title);
    }
  }
});

// A README that cannot be read is not evidence that a mod has no picture.
const readmeMod = (readmePath: string, lastChanged?: string): Mod => ({
  creator: "casey", title: "Fan", description: "", link: "https://example.com/fan", lastChanged,
  compatibility: { v0: "?", v0_1: "?", v1_8: "?", v2_4: "?", trident: "?" },
  repoPath: "legacy_printers/printer_mods/casey/fan", readmePath, sourceStatus: "readme",
});
const readmePath = "legacy_printers/printer_mods/casey/fan/README.md";

test("a failed README fetch is not remembered as no preview, and the next refresh retries", async () => {
  const cache: ImageCache = {};
  const options = { materializeImage: async (url: string) => url, localFileExists: async () => true };
  const failed = readmeMod(readmePath);
  await resolvePreviewImages([failed], cache, { ...options, fetchReadme: async () => undefined });
  assert.equal(failed.image, undefined);
  assert.deepEqual(cache, {});

  const retried = readmeMod(readmePath);
  await resolvePreviewImages([retried], cache, { ...options, fetchReadme: async () => "![fan](fan.png)" });
  assert.equal(retried.image, `https://raw.githubusercontent.com/VoronDesign/VoronUsers/main/legacy_printers/printer_mods/casey/fan/fan.png`);
});

test("a failed refetch keeps the earlier local preview, and a later success replaces it", async () => {
  // A legacy listing carries no Last Changed date, so only its renamed README triggers a refetch.
  const renamed = "legacy_printers/printer_mods/casey/fan/readme.md";
  const earlier = { image: "/mod-images/earlier.jpg", readmePath };
  const cache: ImageCache = { [readmeMod(renamed).repoPath!]: { ...earlier } };
  const options = { materializeImage: async () => "/mod-images/later.jpg", localFileExists: async () => true };

  const failed = readmeMod(renamed);
  const first = await resolvePreviewImages([failed], cache, { ...options, fetchReadme: async () => undefined });
  assert.equal(failed.image, "/mod-images/earlier.jpg");
  assert.deepEqual([...first.usedLocalImages], ["/mod-images/earlier.jpg"]);
  assert.deepEqual(cache[failed.repoPath!], earlier);

  const retried = readmeMod(renamed);
  const second = await resolvePreviewImages([retried], cache, { ...options, fetchReadme: async () => "![fan](fan.gif)" });
  assert.equal(retried.image, "/mod-images/later.jpg");
  assert.deepEqual([...second.usedLocalImages], ["/mod-images/later.jpg"]);
});

test("a preview that cannot be materialized keeps the earlier one and is retried", async () => {
  const earlier = { image: "/mod-images/earlier.jpg", lastChanged: "2024-01-01", readmePath };
  const cache: ImageCache = { [readmeMod(readmePath).repoPath!]: { ...earlier } };
  const options = { fetchReadme: async () => "![fan](fan.gif)", localFileExists: async () => true };

  const failed = readmeMod(readmePath, "2025-01-01");
  const first = await resolvePreviewImages([failed], cache, { ...options, materializeImage: async () => undefined });
  assert.equal(failed.image, "/mod-images/earlier.jpg");
  assert.deepEqual([...first.usedLocalImages], ["/mod-images/earlier.jpg"]);
  assert.deepEqual(cache[failed.repoPath!], earlier);

  const retried = readmeMod(readmePath, "2025-01-01");
  await resolvePreviewImages([retried], cache, { ...options, materializeImage: async () => "/mod-images/later.jpg" });
  assert.equal(retried.image, "/mod-images/later.jpg");
});

test("a README read successfully with no picture is remembered", async () => {
  const cache: ImageCache = {};
  let reads = 0;
  for (const markdown of ["", ""]) {
    await resolvePreviewImages([readmeMod(readmePath)], cache, {
      fetchReadme: async () => { reads += 1; return markdown; },
      materializeImage: async (url) => url,
    });
  }
  assert.equal(reads, 1);
});
