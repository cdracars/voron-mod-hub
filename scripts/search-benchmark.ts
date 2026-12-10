import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildModSearchIndex, searchMods } from "../src/lib/modSearch";
import type { ModsData } from "../src/lib/types";

const catalog = readFileSync("public/mods.json");
const judgments = readFileSync("data/search/known-item-queries.json");
const { mods } = JSON.parse(catalog.toString()) as ModsData;
const cases = JSON.parse(judgments.toString()) as { query: string; relevant: string[] }[];
const index = buildModSearchIndex(mods);
const results = cases.map(({ query, relevant }) => {
  const found = searchMods(index, query);
  const rank = found.findIndex((mod) => relevant.includes(mod.repoPath ?? "")) + 1;
  const top5 = found.slice(0, 5);
  return { query, relevant, top5: top5.map((mod) => mod.repoPath),
    precisionAt5: top5.filter((mod) => relevant.includes(mod.repoPath ?? "")).length / 5,
    recall: relevant.filter((id) => found.some((mod) => mod.repoPath === id)).length / relevant.length,
    reciprocalRank: rank > 0 ? 1 / rank : 0, rank,
  };
});
const average = (key: "precisionAt5" | "recall" | "reciprocalRank") => results.reduce((sum, row) => sum + row[key], 0) / results.length;
const report = {
  catalogSha256: createHash("sha256").update(catalog).digest("hex"),
  judgmentsSha256: createHash("sha256").update(judgments).digest("hex"),
  scope: "100 manually authored known-item queries. Only the specifically named source mod is judged relevant. Precision@5 uses a fixed denominator of five, including unfilled slots.",
  cases: results.length, top1: results.filter((row) => row.rank === 1).length,
  precisionAt5: average("precisionAt5"), recall: average("recall"), meanReciprocalRank: average("reciprocalRank"), results,
};
writeFileSync(process.argv[2] ?? "data/search/benchmark.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ ...report, results: results.filter((row) => row.rank !== 1) }));

if (report.top1 !== report.cases || report.recall !== 1) process.exitCode = 1;
