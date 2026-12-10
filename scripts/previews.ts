import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

import sharp from "sharp";

import type { Mod } from "../src/lib/types";
import { encodeRepoPath } from "./catalog";

const RAW_REPO_BASE_URL = "https://raw.githubusercontent.com/VoronDesign/VoronUsers/main";
const IMAGE_FETCH_CONCURRENCY = 8;
const FETCH_TIMEOUT_MS = 30_000;
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg"];
const MOD_IMAGE_DIR = path.join(process.cwd(), "public", "mod-images");
const IMAGE_CACHE_PATH = path.join(process.cwd(), "data", "imageCache.json");

export type ImageCacheEntry = {
  image: string | null;
  lastChanged?: string;
  readmePath?: string;
};

export type ImageCache = Record<string, ImageCacheEntry>;

export interface ResolvePreviewOptions {
  /** Returns undefined when the README could not be read. An empty string is a README with nothing in it. */
  fetchReadme?: (readmePath: string) => Promise<string | undefined>;
  /** Returns undefined when the image could not be prepared this time. */
  materializeImage?: (url: string) => Promise<string | undefined>;
  localFileExists?: (imagePath: string) => Promise<boolean>;
}

export function previewCacheKey(repoPath: string): string {
  return repoPath.startsWith("printer_mods/") ? repoPath.slice("printer_mods/".length) : repoPath;
}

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

export function isLocalImage(image?: string | null): image is string {
  return !!image && image.startsWith("/mod-images/");
}

function getLocalImagePath(image: string) {
  return path.join(process.cwd(), "public", image.replace(/^\//, ""));
}

export async function loadImageCache(cachePath = IMAGE_CACHE_PATH): Promise<ImageCache> {
  try {
    const raw = await fs.readFile(cachePath, "utf-8");
    return JSON.parse(raw) as ImageCache;
  } catch {
    return {};
  }
}

export async function saveImageCache(cache: ImageCache, cachePath = IMAGE_CACHE_PATH) {
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  await fs.writeFile(cachePath, JSON.stringify(cache, null, 2) + "\n", "utf-8");
}

function stripTitle(url: string) {
  return url.trim().split(/\s+/)[0];
}

function isValidImage(url: string) {
  const target = url.toLowerCase().split(/[?#]/)[0];
  return IMAGE_EXTENSIONS.some((ext) => target.endsWith(ext));
}

function resolveImageUrl(url: string, repoPath: string) {
  const cleaned = stripTitle(url);
  if (!isValidImage(cleaned)) return undefined;
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (cleaned.startsWith("//")) return `https:${cleaned}`;
  const relative = cleaned.startsWith("./") ? cleaned.slice(2) : cleaned;
  try {
    return new URL(relative, `${RAW_REPO_BASE_URL}/${encodeRepoPath(repoPath)}/`).href;
  } catch {
    return undefined;
  }
}

export function extractFirstImage(markdown: string, repoPath: string) {
  const markdownImageRegex = /!\[[^\]]*\]\(([^)]+)\)/g;
  for (const match of markdown.matchAll(markdownImageRegex)) {
    const candidate = resolveImageUrl(match[1], repoPath);
    if (candidate) return candidate;
  }

  const htmlImageRegex = /<img[^>]*src=["']([^"']+)["'][^>]*>/gi;
  for (const match of markdown.matchAll(htmlImageRegex)) {
    const candidate = resolveImageUrl(match[1], repoPath);
    if (candidate) return candidate;
  }

  return undefined;
}

async function defaultMaterializeImage(url: string): Promise<string | undefined> {
  const normalized = url.toLowerCase().split(/[?#]/)[0];
  if (!normalized.endsWith(".gif")) return url;

  await ensureImageDir();
  const filename = `${createHash("md5").update(url).digest("hex")}.jpg`;
  const localPath = path.join(MOD_IMAGE_DIR, filename);

  if (!(await fileExists(localPath))) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!response.ok) return undefined;
      const frame = await sharp(Buffer.from(await response.arrayBuffer())).jpeg({ quality: 85 }).toBuffer();
      await fs.writeFile(localPath, frame);
    } catch (error) {
      console.warn(`Failed to convert GIF preview ${url}`, error);
      return undefined;
    }
  }

  return `/mod-images/${filename}`;
}

async function defaultFetchReadme(readmePath: string): Promise<string | undefined> {
  const readmeUrl = `${RAW_REPO_BASE_URL}/${encodeRepoPath(readmePath)}`;
  try {
    const response = await fetch(readmeUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) return undefined;
    return await response.text();
  } catch (error) {
    console.warn(`Failed to fetch preview README for ${readmePath}`, error);
    return undefined;
  }
}

export async function resolvePreviewImages(
  mods: Mod[],
  cache: ImageCache,
  options?: ResolvePreviewOptions,
) {
  const fetchReadme = options?.fetchReadme ?? defaultFetchReadme;
  const materializeImage = options?.materializeImage ?? defaultMaterializeImage;
  const localFileExists = options?.localFileExists ?? ((image: string) => fileExists(getLocalImagePath(image)));

  if (!options?.materializeImage) {
    await ensureImageDir();
  }

  const usedLocalImages = new Set<string>();
  let cacheHits = 0;
  let downloads = 0;
  let gifConversions = 0;
  let revisited = 0;
  let failures = 0;

  for (let i = 0; i < mods.length; i += IMAGE_FETCH_CONCURRENCY) {
    const batch = mods.slice(i, i + IMAGE_FETCH_CONCURRENCY);
    await Promise.all(
      batch.map(async (mod) => {
        if (!mod.repoPath || !mod.readmePath || mod.sourceStatus !== "readme") {
          delete mod.image;
          return;
        }

        const key = previewCacheKey(mod.repoPath);
        const cacheEntry = cache[key];
        const cachedReadmePath = cacheEntry ? (cacheEntry.readmePath ?? `${mod.repoPath}/README.md`) : undefined;
        const sameLastChanged = cacheEntry !== undefined && cacheEntry.lastChanged === mod.lastChanged;
        const sameReadmePath = cachedReadmePath === mod.readmePath;

        if (sameLastChanged && sameReadmePath) {
          if (cacheEntry.image) {
            if (!isLocalImage(cacheEntry.image) || (await localFileExists(cacheEntry.image))) {
              mod.image = cacheEntry.image;
              if (!cacheEntry.readmePath) {
                cacheEntry.readmePath = mod.readmePath;
              }
              if (isLocalImage(cacheEntry.image)) {
                usedLocalImages.add(cacheEntry.image);
              }
              cacheHits += 1;
              return;
            }
          } else {
            if (!cacheEntry.readmePath) {
              cacheEntry.readmePath = mod.readmePath;
            }
            cacheHits += 1;
            return;
          }
        } else if (cacheEntry && cacheEntry.image === null && sameLastChanged && !sameReadmePath) {
          revisited += 1;
        }

        const show = (image: string) => {
          mod.image = image;
          if (isLocalImage(image)) usedLocalImages.add(image);
        };
        // A failure says nothing about the mod, so the cache is left stale and the next refresh tries again.
        const keepPreviousPreview = async (fallback?: string) => {
          failures += 1;
          const previous = cacheEntry?.image;
          if (previous && (!isLocalImage(previous) || (await localFileExists(previous)))) show(previous);
          else if (fallback) show(fallback);
          else delete mod.image;
        };

        const markdown = await fetchReadme(mod.readmePath);
        if (markdown === undefined) return keepPreviousPreview();

        const image = extractFirstImage(markdown, mod.repoPath);
        if (!image) {
          delete mod.image;
          cache[key] = { image: null, lastChanged: mod.lastChanged, readmePath: mod.readmePath };
          return;
        }

        downloads += 1;
        const finalImage = await materializeImage(image);
        // With no earlier preview, the source image itself is still worth showing this time.
        if (!finalImage) return keepPreviousPreview(image);

        cache[key] = { image: finalImage, lastChanged: mod.lastChanged, readmePath: mod.readmePath };
        show(finalImage);
        if (isLocalImage(finalImage)) gifConversions += 1;
      }),
    );
  }

  return { usedLocalImages, stats: { cacheHits, downloads, gifConversions, revisited, failures } };
}

export async function cleanupUnusedLocalImages(usedImages: Set<string>) {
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
