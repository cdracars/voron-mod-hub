import { createHash } from "node:crypto";
import { JSON_SCHEMA, load } from "js-yaml";

const REPO = "VoronDesign/VoronUsers";
export const REVISION = process.env.VORON_USERS_REVISION ?? "main";
const REF = encodeURIComponent(REVISION);
const RAW = `https://raw.githubusercontent.com/${REPO}/${REF}/`;
const MEDIA = `https://media.githubusercontent.com/media/${REPO}/${REF}/`;
const BLOB = `https://github.com/${REPO}/blob/${REF}/`;
const FILE_IMAGE = /\.(?:png|jpe?g|gif|webp|bmp|svg|avif)$/i;
const IMAGE_TYPE = /^image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml|avif)$/i;
const PREVIEW_TIMEOUT_MS = 8_000;

type SourceFile = { path: string; sha: string };
export type ModSources = { readme?: SourceFile; metadata?: SourceFile; images: SourceFile[] };

function encodePath(file: string) {
  return file.split("/").map(encodeURIComponent).join("/");
}

export function rawUrl(file: string) {
  return RAW + encodePath(file);
}

export function readmeLink(source?: ModSources) {
  return source?.readme ? BLOB + encodePath(source.readme.path) : undefined;
}

export function sourceKey(source: ModSources) {
  const files = [source.metadata, source.readme, ...source.images].filter(Boolean);
  return createHash("sha256").update(JSON.stringify([REVISION, files])).digest("hex");
}

export async function fetchModSources() {
  const response = await fetch(`https://api.github.com/repos/${REPO}/git/trees/${REF}?recursive=1`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Failed to fetch VoronUsers tree: ${response.status}`);
  const payload = await response.json() as {
    truncated?: boolean;
    tree?: Array<{ path: string; type: string; sha: string }>;
  };
  if (payload.truncated || !Array.isArray(payload.tree)) {
    throw new Error("VoronUsers tree missing or truncated; leaving previous catalog in place");
  }
  const result = new Map<string, ModSources>();
  for (const { path: file, type, sha } of payload.tree) {
    const parts = file.split("/");
    if (type !== "blob" || parts.length < 4 || parts[0] !== "printer_mods") continue;
    const key = parts.slice(1, 3).join("/");
    const source = result.get(key) ?? { images: [] };
    result.set(key, source);
    const entry = { path: file, sha };
    if (parts.length === 4 && parts[3].toLowerCase() === ".metadata.yml") source.metadata = entry;
    if (parts.length === 4 && parts[3].toLowerCase() === "readme.md") {
      if (!source.readme || parts[3] === "README.md") source.readme = entry;
    }
    if (FILE_IMAGE.test(file)) source.images.push(entry);
  }
  return result;
}

function isAttachment(url: URL) {
  return url.hostname === "github.com" && url.pathname.startsWith("/user-attachments/assets/");
}

export function isTrustedImageUrl(value: string) {
  const url = new URL(value);
  return url.href.startsWith(RAW) || url.href.startsWith(MEDIA) || isAttachment(url);
}

function resolveImageUrl(value: string, parent: string) {
  const clean = value.trim().replace(/\s+["'][^"']*["']\s*$/, "").replace(/^<(.*)>$/, "$1");
  const url = new URL(clean, rawUrl(parent));
  if (url.protocol !== "https:" || url.username || url.password) return undefined;
  return FILE_IMAGE.test(url.pathname) || isAttachment(url) ? url.href : undefined;
}

function extractReadmeImages(markdown: string) {
  const references = /!\[[^\]]*\]\((<[^>]+>|(?:[^()\n]|\([^()]*\))+)\)|<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
  return [...markdown.matchAll(references)].map((match) => match[1] ?? match[2]);
}

// A failed lookup is not evidence an author removed their preview.
type Lookup<T> = { value?: T; retry: boolean };

function retryStatus(status: number) {
  // Only an explicit missing response confirms absent content. Auth/proxy,
  // throttling, timeouts and upstream failures should all be retried.
  return status !== 404 && status !== 410 && (status < 200 || status >= 300);
}

async function readText(file: SourceFile): Promise<Lookup<string>> {
  try {
    const response = await fetch(rawUrl(file.path), { signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS) });
    return response.ok ? { value: await response.text(), retry: false } : { retry: retryStatus(response.status) };
  } catch {
    return { retry: true };
  }
}

async function probe(u: string, method: "HEAD" | "GET") {
  try {
    const response = await fetch(u, {
      method,
      headers: method === "GET" ? { Range: "bytes=0-255" } : undefined,
      signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS),
    });
    const type = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
    await response.body?.cancel();
    return { image: response.ok && IMAGE_TYPE.test(type), status: response.status, type };
  } catch {
    return { image: false, status: 0, type: "" };
  }
}

async function selectImage(url: string): Promise<Lookup<string>> {
  // Keep supporting external README image links without fetching arbitrary
  // URLs from CI. Only probe repository assets and GitHub attachments.
  if (!isTrustedImageUrl(url)) return { value: url, retry: false };
  let result = await probe(url, "HEAD");
  if (result.image) return { value: url, retry: false };
  const attachment = isAttachment(new URL(url));
  if (attachment || result.status === 405 || result.status === 403 ||
      (result.status >= 200 && result.status < 300 && !result.type)) {
    result = await probe(url, "GET");
    if (result.image) return { value: url, retry: false };
  }
  if (url.startsWith(RAW) && result.status >= 200 && result.status < 300 &&
      /^(?:text\/plain|application\/octet-stream)$/i.test(result.type)) {
    const lfs = MEDIA + url.slice(RAW.length);
    const media = await probe(lfs, "HEAD");
    if (media.image) return { value: lfs, retry: false };
    return { retry: retryStatus(media.status) };
  }
  return { retry: retryStatus(result.status) };
}

export async function findPreview(source: ModSources): Promise<Lookup<string>> {
  const seen = new Set<string>();
  let retry = false;
  function observe<T>(outcome: Lookup<T>) {
    retry ||= outcome.retry;
    return outcome.value;
  }

  async function candidates(references: string[], parent: string) {
    for (const value of references) {
      let url: string | undefined;
      try {
        url = resolveImageUrl(value, parent);
      } catch {
        continue;
      }
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const selected = observe(await selectImage(url));
      if (selected) return selected;
    }
    return undefined;
  }

  if (source.metadata) {
    let images: string[] = [];
    const text = observe(await readText(source.metadata));
    if (text !== undefined) {
      try {
        const doc = load(text, { schema: JSON_SCHEMA }) as { images?: unknown } | undefined;
        if (Array.isArray(doc?.images)) images = doc.images.filter((x): x is string => typeof x === "string");
      } catch {
        // Malformed upstream metadata cannot establish what its author intended.
        // Still try other sources, and don't cache a degraded answer as final.
        retry = true;
      }
    }
    const selected = await candidates(images, source.metadata.path);
    if (selected) return { value: selected, retry };
  }

  if (source.readme) {
    const text = observe(await readText(source.readme));
    const selected = await candidates(extractReadmeImages(text ?? ""), source.readme.path);
    if (selected) return { value: selected, retry };
  }

  // Prefer images chosen by the author; as a last resort, reuse an actual
  // checked-in image rather than fabricating a preview from a CAD file.
  const rank = (file: SourceFile) => /(?:^|[\/_. -])(?:thumbnail|preview|cover|hero|render)(?:[\/_. -]|$)/i.test(file.path) ? 0 : 1;
  const entries = [...source.images].filter(({ path }) =>
    !/(?:^|\/)(?:license|badge|logo|icon|banner)[._ -]/i.test(path)
  ).sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path, "en"));
  for (const entry of entries) {
    const url = rawUrl(entry.path);
    if (seen.has(url)) continue;
    const selected = observe(await selectImage(url));
    if (selected) return { value: selected, retry };
  }
  return { retry };
}
