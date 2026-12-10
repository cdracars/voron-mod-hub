import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseCatalog } from "./catalog";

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
