import { promises as fs } from "fs";
import path from "path";
import { createHash } from "crypto";

import sharp from "sharp";
import { fetchCatalogs, parseCatalog } from "./catalog";

import type { Mod, ModsData } from "@/lib/types";

const README_URL =
  process.env.VORON_USERS_README_URL ??
  "https://raw.githubusercontent.com/VoronDesign/VoronUsers/master/printer_mods/README.md";

const MOD_BLOB_BASE_URL = "https://github.com/VoronDesign/VoronUsers/blob/master/printer_mods";
const RAW_BASE_URL = "https://raw.githubusercontent.com/VoronDesign/VoronUsers/master/printer_mods";
const README_FILENAME = "README.md";
const IMAGE_FETCH_CONCURRENCY = 8;
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg"];
const MOD_IMAGE_DIR = path.join(process.cwd(), "public", "mod-images");
const IMAGE_CACHE_PATH = path.join(process.cwd(), "data", "imageCache.json");

async function ensureImageDir() {
  await fs.mkdir(MOD_IMAGE_DIR, { recursive: true });
}

async function fileExists(filePath: string) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function downloadBuffer(url: string) {
  const response = await fetch(url);
  if (!response.ok) return undefined;
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

type ImageCacheEntry = {
  image: string | null;
  lastChanged?: string;
};

type ImageCache = Record<string, ImageCacheEntry>;

async function loadImageCache(): Promise<ImageCache> {
  try {
    const raw = await fs.readFile(IMAGE_CACHE_PATH, "utf-8");
    return JSON.parse(raw) as ImageCache;
  } catch {
    return {};
  }
}

async function saveImageCache(cache: ImageCache) {
  await fs.mkdir(path.dirname(IMAGE_CACHE_PATH), { recursive: true });
  await fs.writeFile(IMAGE_CACHE_PATH, JSON.stringify(cache, null, 2) + "\n", "utf-8");
}

async function fetchReadme() {
  const response = await fetch(README_URL);
  if (!response.ok) {
    throw new Error(`Failed to fetch README: ${response.status} ${response.statusText}`);
  }
  return response.text();
}

function stripTitle(url: string) {
  return url.trim().split(/\s+/)[0];
}

function isValidImage(url: string) {
  const target = url.toLowerCase().split(/[?#]/)[0];
  return IMAGE_EXTENSIONS.some((ext) => target.endsWith(ext));
}

function resolveImageUrl(url: string, relativePath: string) {
  const cleaned = stripTitle(url);
  if (!isValidImage(cleaned)) return undefined;
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (cleaned.startsWith("//")) return `https:${cleaned}`;
  const relative = cleaned.startsWith("./") ? cleaned.slice(2) : cleaned;
  return new URL(relative, `${RAW_BASE_URL}/${relativePath}/`).href;
}

function extractFirstImage(markdown: string, relativePath: string) {
  const markdownImageRegex = /!\[[^\]]*\]\(([^)]+)\)/g;
  for (const match of markdown.matchAll(markdownImageRegex)) {
    const candidate = resolveImageUrl(match[1], relativePath);
    if (candidate) return candidate;
  }

  const htmlImageRegex = /<img[^>]*src=["']([^"']+)["'][^>]*>/gi;
  for (const match of markdown.matchAll(htmlImageRegex)) {
    const candidate = resolveImageUrl(match[1], relativePath);
    if (candidate) return candidate;
  }

  return undefined;
}

async function maybeMaterializeImage(url: string) {
  const normalized = url.toLowerCase().split(/[?#]/)[0];
  if (!normalized.endsWith(".gif")) return url;

  await ensureImageDir();
  const filename = `${createHash("md5").update(url).digest("hex")}.jpg`;
  const localPath = path.join(MOD_IMAGE_DIR, filename);

  if (!(await fileExists(localPath))) {
    const buffer = await downloadBuffer(url);
    if (!buffer) return url;
    try {
      const frame = await sharp(buffer).jpeg({ quality: 85 }).toBuffer();
      await fs.writeFile(localPath, frame);
    } catch (error) {
      console.warn(`Failed to convert GIF preview ${url}`, error);
      return url;
    }
  }

  return `/mod-images/${filename}`;
}

function isLocalImage(image?: string | null) {
  return !!image && image.startsWith("/mod-images/");
}

function getLocalImagePath(image: string) {
  return path.join(process.cwd(), "public", image.replace(/^\//, ""));
}

type DraftMod = Mod & { sourcePath?: string };

function parseMods(markdown: string): DraftMod[] {
  return parseCatalog(markdown, "printer_mods", "current").map((mod) => ({
    ...mod, sourcePath: mod.repoPath?.replace(/^printer_mods\//, ""),
  }));
}

async function fetchPreviewImage(relativePath: string) {
  const readmeUrl = `${RAW_BASE_URL}/${relativePath}/${README_FILENAME}`;

  try {
    const response = await fetch(readmeUrl);
    if (!response.ok) return undefined;
    const markdown = await response.text();
    return extractFirstImage(markdown, relativePath);
  } catch (error) {
    console.warn(`Failed to fetch preview image for ${relativePath}`, error);
    return undefined;
  }
}

async function addPreviewImages(mods: DraftMod[], cache: ImageCache) {
  await ensureImageDir();
  const usedLocalImages = new Set<string>();
  let cacheHits = 0;
  let downloads = 0;
  let gifConversions = 0;

  for (let i = 0; i < mods.length; i += IMAGE_FETCH_CONCURRENCY) {
    const batch = mods.slice(i, i + IMAGE_FETCH_CONCURRENCY);
    await Promise.all(
      batch.map(async (mod) => {
        if (!mod.sourcePath) return;
        const cacheEntry = cache[mod.sourcePath];
        if (cacheEntry && cacheEntry.lastChanged === mod.lastChanged) {
          if (cacheEntry.image) {
            if (!isLocalImage(cacheEntry.image) || (await fileExists(getLocalImagePath(cacheEntry.image)))) {
              mod.image = cacheEntry.image;
              if (isLocalImage(cacheEntry.image)) {
                usedLocalImages.add(cacheEntry.image);
              }
              cacheHits += 1;
              return;
            }
          } else {
            return;
          }
        }

        const image = await fetchPreviewImage(mod.sourcePath);
        if (!image) {
          cache[mod.sourcePath] = { image: null, lastChanged: mod.lastChanged };
          return;
        }

        downloads += 1;
        const finalImage = await maybeMaterializeImage(image);
        cache[mod.sourcePath] = { image: finalImage ?? null, lastChanged: mod.lastChanged };
        if (finalImage) {
          mod.image = finalImage;
          if (isLocalImage(finalImage)) {
            usedLocalImages.add(finalImage);
            gifConversions += 1;
          }
        }
      }),
    );
  }

  return { usedLocalImages, stats: { cacheHits, downloads, gifConversions } };
}

async function cleanupUnusedLocalImages(usedImages: Set<string>) {
  try {
    const files = await fs.readdir(MOD_IMAGE_DIR);
    await Promise.all(
      files.map(async (file) => {
        const urlPath = `/mod-images/${file}`;
        if (!usedImages.has(urlPath)) {
          await fs.unlink(path.join(MOD_IMAGE_DIR, file));
        }
      }),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.warn("Unable to cleanup local preview images", error);
    }
  }
}

async function main() {
  console.log(`Fetching VoronUsers README from ${README_URL}`);
  const markdown = await fetchReadme();
  const drafts = parseMods(markdown).sort((a, b) => a.title.localeCompare(b.title));
  const imageCache = await loadImageCache();
  const { usedLocalImages, stats } = await addPreviewImages(drafts, imageCache);
  const mods: Mod[] = drafts.map((draft) => {
    const { sourcePath, ...rest } = draft;
    const repoPath = sourcePath ? `printer_mods/${sourcePath}` : undefined;
    const readmeUrl = sourcePath
      ? `${MOD_BLOB_BASE_URL}/${sourcePath}/${README_FILENAME}`
      : undefined;
    return {
      ...rest,
      repoPath,
      readmeUrl,
    };
  });
  const catalogs = await fetchCatalogs();
  const previousText = await fs.readFile(path.join(process.cwd(), "public", "mods.json"), "utf-8")
    .catch(() => '{"mods":[]}');
  const previous = JSON.parse(previousText) as ModsData;
  const images = new Map(previous.mods.map((mod) => [mod.repoPath, mod.image]));
  // Keep the current README override and its freshly recovered previews.
  const complete = [...mods, ...catalogs.slice(1).flat().map((mod) => ({ ...mod, image: images.get(mod.repoPath) }))];
  const payload: ModsData = {
    mods: complete,
    lastUpdated: new Date().toISOString(),
  };

  const outputPath = path.join(process.cwd(), "public", "mods.json");
  await fs.writeFile(outputPath, JSON.stringify(payload, null, 2) + "\n", "utf-8");
  console.log(`Wrote ${complete.length} mods to ${outputPath}`);
  console.log(
    `Image cache hits: ${stats.cacheHits}, fetched readmes: ${stats.downloads}, GIFs converted: ${stats.gifConversions}`,
  );
  await saveImageCache(imageCache);
  for (const mod of complete) {
    if (mod.image && isLocalImage(mod.image)) usedLocalImages.add(mod.image);
  }
  await cleanupUnusedLocalImages(usedLocalImages);
}

main().catch((error) => {
  console.error("Failed to parse README", error);
  process.exitCode = 1;
});
