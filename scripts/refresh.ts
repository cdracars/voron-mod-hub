import { promises as fs } from "node:fs";
import path from "node:path";

import type { Mod, ModsData } from "../src/lib/types";
import { fetchCatalogs } from "./catalog";
import {
  cleanupUnusedLocalImages,
  loadImageCache,
  resolvePreviewImages,
  saveImageCache,
} from "./previews";

/**
 * Rebuilds public/mods.json, the preview cache and the local previews. Nothing is written unless
 * every catalog source is reached. Returns the mods of each catalog section.
 */
export async function refreshCatalog(): Promise<Mod[][]> {
  const currentReadmeUrl = process.env.VORON_USERS_README_URL;
  const overridden = Boolean(currentReadmeUrl || process.env.VORON_USERS_TREE_URL);
  console.log(
    `Fetching VoronUsers catalogs and upstream tree${currentReadmeUrl ? ` (current override: ${currentReadmeUrl})` : ""}`,
  );
  const catalogs = await fetchCatalogs({ currentReadmeUrl });
  const mods = catalogs.flat();

  const imageCache = await loadImageCache();
  const { usedLocalImages, stats } = await resolvePreviewImages(mods, imageCache);

  const payload: ModsData = { mods, lastUpdated: new Date().toISOString() };
  const outputPath = path.join(process.cwd(), "public", "mods.json");
  await fs.writeFile(outputPath, JSON.stringify(payload, null, 2) + "\n", "utf-8");
  console.log(`Wrote ${mods.length} mods to ${outputPath}`);
  console.log(
    `Image cache hits: ${stats.cacheHits}, revisited null entries: ${stats.revisited}, fetched readmes: ${stats.downloads}, GIFs converted: ${stats.gifConversions}, previews to retry: ${stats.failures}`,
  );
  await saveImageCache(imageCache);
  // An overridden source describes some other catalog, so what it omits is not evidence a preview is unused.
  if (!overridden) await cleanupUnusedLocalImages(usedLocalImages);

  return catalogs;
}
