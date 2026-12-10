import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildModSearchIndex, searchMods } from "../src/lib/modSearch";
import type { ModsData } from "../src/lib/types";

const bytes = readFileSync("public/mods.json");
const { mods } = JSON.parse(bytes.toString()) as ModsData;
const index = buildModSearchIndex(mods);
const failures: { kind: string; query: string; expected: string; actual: string[] }[] = [];
const uniqueQueries = new Set<string>();
let generated = 0;
let retrieved = 0;
let creators = 0;
let exact = 0;
let unique = 0;
const start = performance.now();
for (const mod of mods) {
  if (searchMods(index, mod.creator).some((candidate) => candidate.link === mod.link)) creators++;
  else failures.push({ kind: "creator", query: mod.creator, expected: mod.link, actual: [] });
  const exactResults = searchMods(index, mod.title);
  if (mods.filter((other) => other.title.toLowerCase() === mod.title.toLowerCase()).length === 1) {
    unique++;
    if (exactResults[0]?.link === mod.link) exact++;
    else failures.push({ kind: "exact", query: mod.title, expected: mod.link, actual: exactResults.slice(0, 5).map((m) => m.link) });
  }
  // Metamorphic expectations come from the source row identity, independent of search normalization.
  const tokens = mod.title.match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const order of [tokens, [...tokens].reverse()]) {
    for (const separator of [" ", "-", "_", " / "]) {
      const query = order.join(separator);
      for (const variant of [query, query.toUpperCase(), query.toLowerCase(), `  ${query}  `]) {
        generated++;
        uniqueQueries.add(variant);
        const results = searchMods(index, variant);
        if (results.some((m) => m.link === mod.link)) retrieved++;
        else failures.push({ kind: "generated", query: variant, expected: mod.link, actual: results.slice(0, 5).map((m) => m.link) });
      }
    }
  }
}
let violations = 0;
const keys = ["v0", "v0_1", "v1_8", "v2_4", "trident", "v0_2", "switchwire", "v1_6", "v2_1", "v2_2"] as const;
for (let mask = 0; mask < 1 << keys.length; mask++) {
  const printers = keys.filter((_, i) => mask & (1 << i));
  const actual = searchMods(index, "", "relevance", printers);
  const expected = mods.filter((m) => printers.every((key) => m.compatibility[key] === "\u2713"));
  violations += actual.filter((m) => !expected.includes(m)).length + expected.filter((m) => !actual.includes(m)).length;
}
const report = {
  catalogSha256: createHash("sha256").update(bytes).digest("hex"),
  catalogSize: mods.length, creatorRetrieval: { passed: creators, total: mods.length }, uniqueExactTitles: { passed: exact, total: unique },
  generatedRetrieval: { passed: retrieved, total: generated, distinctQueries: uniqueQueries.size },
  compatibilityCombinations: 1 << keys.length, compatibilityViolations: violations,
  elapsedMs: Math.round(performance.now() - start), failures,
};
writeFileSync(process.argv[2] ?? "data/search/accuracy.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ ...report, failures: failures.length }));
if (uniqueQueries.size < 10000 || creators !== mods.length || exact !== unique || retrieved !== generated || violations) process.exitCode = 1;
