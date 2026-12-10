import { readFileSync, writeFileSync } from "node:fs";
import { fetchCatalogs } from "./catalog";
import type { ModsData } from "../src/lib/types";

async function main() {
  const existing = JSON.parse(readFileSync("public/mods.json", "utf8")) as ModsData;
  const images = new Map(existing.mods.map((mod) => [mod.repoPath, mod.image]));
  const catalogs = await fetchCatalogs();
  const mods = catalogs.flat().map((mod) => ({ ...mod, image: images.get(mod.repoPath) }));
  writeFileSync("public/mods.json", JSON.stringify({ mods, lastUpdated: new Date().toISOString() }, null, 2) + "\n");
  console.log(catalogs.map((rows) => ({ section: rows[0].catalogSection, rows: rows.length })));
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
