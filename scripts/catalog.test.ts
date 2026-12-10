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
