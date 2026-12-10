import { writeFileSync } from "node:fs";

import type { ModsData } from "../src/lib/types";
import { fetchCatalogs } from "./catalog";
import {
  cleanupUnusedLocalImages,
  loadImageCache,
  resolvePreviewImages,
  saveImageCache,
} from "./previews";

async function main() {
  const catalogs = await fetchCatalogs();
  const mods = catalogs.flat();
  const imageCache = await loadImageCache();
  const { usedLocalImages, stats } = await resolvePreviewImages(mods, imageCache);
  const payload: ModsData = {
    mods,
    lastUpdated: new Date().toISOString(),
  };
  writeFileSync("public/mods.json", JSON.stringify(payload, null, 2) + "\n");
  await saveImageCache(imageCache);
  await cleanupUnusedLocalImages(usedLocalImages);
  console.log(
    catalogs.map((rows) => ({
      section: rows[0].catalogSection,
      rows: rows.length,
      readme: rows.filter((mod) => mod.sourceStatus === "readme").length,
      folder: rows.filter((mod) => mod.sourceStatus === "folder").length,
      unavailable: rows.filter((mod) => mod.sourceStatus === "unavailable").length,
    })),
  );
  console.log(
    `Image cache hits: ${stats.cacheHits}, revisited null entries: ${stats.revisited}, fetched readmes: ${stats.downloads}, GIFs converted: ${stats.gifConversions}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
