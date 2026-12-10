import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { ModsData } from "../src/lib/types";

async function main() {
  const coverage = JSON.parse(readFileSync("data/search/coverage.json", "utf8")) as { upstreamCommit: string };
  const response = await fetch(`https://api.github.com/repos/VoronDesign/VoronUsers/git/trees/${coverage.upstreamCommit}?recursive=1`);
  if (!response.ok) throw new Error(`Upstream tree returned ${response.status}`);
  const tree = await response.json() as { truncated: boolean; tree: { path: string }[] };
  if (tree.truncated) throw new Error("Upstream tree is truncated");
  const paths = new Set(tree.tree.map((entry) => entry.path));
  const { mods } = JSON.parse(readFileSync("public/mods.json", "utf8")) as ModsData;
  const sections = ["current", "legacy", "orphaned"].map((section) => {
    const bytes = readFileSync(`data/search/${section}-catalog.md`);
    return { section, sha256: createHash("sha256").update(bytes).digest("hex"),
      rows: mods.filter((mod) => mod.catalogSection === section).length };
  });
  const missingSourceDirectories = mods.filter((mod) => !paths.has(mod.repoPath ?? ""))
    .map((mod) => ({ title: mod.title, path: mod.repoPath, source: mod.link }));
  const names = new Map<string, string[]>();
  for (const mod of mods) {
    const title = mod.title.toLowerCase();
    names.set(title, [...(names.get(title) ?? []), mod.repoPath ?? mod.link]);
  }
  const duplicateNames = [...names].filter(([, paths]) => paths.length > 1)
    .map(([query, candidates]) => ({ query, candidates }));
  writeFileSync("data/search/coverage.json", JSON.stringify({ upstreamCommit: coverage.upstreamCommit,
    sections, missingSourceDirectories, duplicateNames }, null, 2) + "\n");
  console.log(JSON.stringify({ sourceRows: mods.length, missingSourceDirectories, ambiguousNames: duplicateNames.length }));
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
