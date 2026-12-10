import { promises as fs } from "node:fs";
import path from "node:path";

import type { ModsData } from "@/lib/types";
import { fetchCatalogs } from "./catalog";
import {
  cleanupUnusedLocalImages,
  loadImageCache,
  resolvePreviewImages,
  saveImageCache,
} from "./previews";

async function main() {
  const currentReadmeUrl = process.env.VORON_USERS_README_URL;
  console.log(
    `Fetching VoronUsers catalogs and upstream tree${currentReadmeUrl ? ` (current override: ${currentReadmeUrl})` : ""}`,
  );
  const catalogs = await fetchCatalogs({ currentReadmeUrl });
  const mods = catalogs.flat();

  const imageCache = await loadImageCache();
  const { usedLocalImages, stats } = await resolvePreviewImages(mods, imageCache);

  const payload: ModsData = {
    mods,
    lastUpdated: new Date().toISOString(),
  };

  const outputPath = path.join(process.cwd(), "public", "mods.json");
  await fs.writeFile(outputPath, JSON.stringify(payload, null, 2) + "\n", "utf-8");
  console.log(`Wrote ${mods.length} mods to ${outputPath}`);
  console.log(
    `Image cache hits: ${stats.cacheHits}, revisited null entries: ${stats.revisited}, fetched readmes: ${stats.downloads}, GIFs converted: ${stats.gifConversions}`,
  );
  await saveImageCache(imageCache);
  await cleanupUnusedLocalImages(usedLocalImages);
}

main().catch((error) => {
  console.error("Failed to parse README", error);
  process.exitCode = 1;
});
