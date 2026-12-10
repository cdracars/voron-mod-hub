import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";

const require = createRequire(import.meta.url);
const tsx = pathToFileURL(require.resolve("tsx")).href;
const importer = fileURLToPath(new URL("../scripts/parseReadme.ts", import.meta.url));
const catalog = "https://example.test/catalog";
const dir = "Author/Test-Mod";
const repoPath = "printer_mods/" + dir;
const raw = "https://raw.githubusercontent.com/VoronDesign/VoronUsers/";
const files = (entries) => Object.keys(entries).map((name) => ({path: repoPath + "/" + name, type: "blob", sha: name}));
const image = { image: true };
const oldPreview = "/mod-images/known-good.jpg";
const markdown = [
  "| Creator | Mod title | Description | Printer compatibility | Last Changed |",
  "| --- | --- | --- | --- | --- |",
  "| [Author](https://github.com/Author) | [Test Mod](./" + dir + ") | A fixture for the importer | V2.4 | 2024-01-08T16:38:25+00:00 |",
].join("\n");

async function runFixture(entries, cache, {treeStatus = 200, expectedStatus = 0} = {}) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "voron-preview-test-"));
  try {
    await mkdir(path.join(cwd, "data"), { recursive: true });
    if (cache) await writeFile(path.join(cwd, "data/imageCache.json"), JSON.stringify(cache));
    const oldBytes = cache?.[dir]?.image === oldPreview
      ? await sharp({create: {width: 2, height: 2, channels: 3, background: "#23a999"}}).jpeg().toBuffer()
      : undefined;
    const oldPath = path.join(cwd, "public", oldPreview.slice(1));
    if (oldBytes) {
      await mkdir(path.dirname(oldPath), {recursive: true});
      await writeFile(oldPath, oldBytes);
    }
    if (expectedStatus) {
      await mkdir(path.join(cwd, "public"), {recursive: true});
      await writeFile(path.join(cwd, "public/mods.json"), JSON.stringify({mods: [{title: "Existing", image: oldPreview}]}));
    }
    const mockPath = path.join(cwd, "mock.mjs");
    await writeFile(mockPath, `
const entries = ${JSON.stringify(entries)};
const tree = ${JSON.stringify(files(entries))};
const treeStatus = ${treeStatus};
const calls = [];
process.on("exit", () => console.log("MOCK_CALLS " + JSON.stringify(calls)));
globalThis.fetch = async (value) => {
  const u = new URL(value);
  calls.push(u.href);
  if (u.href === ${JSON.stringify(catalog)}) return new Response(${JSON.stringify(markdown)});
  if (u.hostname === "api.github.com") {
    return treeStatus === 200 ? Response.json({tree, truncated: false})
      : new Response("temporary tree error", {status: treeStatus});
  }
  if (u.hostname === "github.com" && u.pathname.startsWith("/user-attachments/assets/")) {
    return new Response("pixel", {headers: {"content-type": "image/png"}});
  }
  const key = decodeURIComponent(u.pathname).split("/Test-Mod/")[1];
  const v = entries[key];
  if (v?.timeout) throw new DOMException("fixture upstream timeout", "TimeoutError");
  if (v?.status) return new Response("fixture upstream response", {status: v.status});
  if (v?.image) return new Response("pixel", {headers: {"content-type": "image/png"}});
  if (typeof v === "string") return new Response(v);
  return new Response("missing", {status: 404});
};
`);
    const child = spawnSync(process.execPath, ["--import", tsx, "--import", pathToFileURL(mockPath).href, importer], {
      cwd,
      env: { ...process.env, VORON_USERS_README_URL: catalog, VORON_USERS_REVISION: "main" },
      encoding: "utf8",
      timeout: 15000,
    });
    assert.equal(child.status, expectedStatus, child.stdout + child.stderr);
    const data = JSON.parse(await readFile(path.join(cwd, "public/mods.json"), "utf8"));
    assert.equal(data.mods.length, 1);
    const outputCache = JSON.parse(await readFile(path.join(cwd, "data/imageCache.json"), "utf8"));
    const keptBytes = await readFile(oldPath).catch(error => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    return { ...data.mods[0], calls: JSON.parse(child.stdout.split("MOCK_CALLS ").at(-1)),
      cache: outputCache, retainedLocal: !!oldBytes && !!keptBytes?.equals(oldBytes) };
  } finally {
    await rm(cwd, {recursive: true, force: true});
  }
}

test("recovers a lowercase README and links its exact filename", async () => {
  const mod = await runFixture({"readme.md": "![Corner panel](photos/corner.png)", "photos/corner.png": image});
  assert.equal(mod.image, raw + "main/" + repoPath + "/photos/corner.png");
  assert.match(mod.readmeUrl, /\/readme\.md$/);
});

test("recovers a mixed-case README and links its exact filename", async () => {
  const mod = await runFixture({"Readme.md": "![ESP32 mount](esp32.png)", "esp32.png": image});
  assert.equal(mod.image, raw + "main/" + repoPath + "/esp32.png");
  assert.match(mod.readmeUrl, /\/Readme\.md$/);
});

test("prefers an explicit metadata preview and preserves spaces in filenames", async () => {
  const mod = await runFixture({
    ".metadata.yml": "images:\n- 'photos/hero render.png'\n",
    "README.md": "![Old diagram](old.png)",
    "photos/hero render.png": image,
    "old.png": image,
  });
  assert.match(mod.image, /\/photos\/hero%20render\.png$/);
});

test("accepts an extensionless GitHub image attachment ahead of a later diagram", async () => {
  const attachment = "https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789abc";
  const mod = await runFixture({"README.md": "<img alt='Photo' src='" + attachment + "'>\n![Old diagram](old.png)", "old.png": image});
  assert.equal(mod.image, attachment);
  assert.ok(mod.calls.includes(attachment));
});

test("retries a legacy cached miss even when the table date did not move", async () => {
  const mod = await runFixture({"README.md": "![Photo](new.png)", "new.png": image},
    { [dir]: {image: null, lastChanged: "2024-01-08T16:38:25+00:00"} });
  assert.match(mod.image, /\/new\.png$/);
});

test("keeps a standard README image and falls past a dead metadata image", async () => {
  const mod = await runFixture({".metadata.yml": "images: [dead.png]", "README.md": "![Photo](real.png)", "real.png": image});
  assert.match(mod.image, /\/real\.png$/);
});

test("falls back to a checked-in preview when neither metadata nor README links it", async () => {
  const mod = await runFixture({
    ".metadata.yml": "images: []",
    "README.md": "An ordinary plain-text README",
    "photos/side.png": image,
    "photos/preview.png": image,
  });
  assert.match(mod.image, /\/photos\/preview\.png$/);
});

test("does not use or fetch an arbitrary extensionless external image reference", async () => {
  const external = "https://example.test/extensionless";
  const mod = await runFixture({"README.md": "![External](" + external + ")"});
  assert.equal(mod.image, undefined);
  assert.equal(mod.calls.includes(external), false);
});

test("keeps a legacy cached JPEG byte-for-byte across an upstream asset timeout", async () => {
  const seed = {[dir]: {image: oldPreview, lastChanged: "2024-01-08T16:38:25+00:00"}};
  const failed = await runFixture({"README.md": "![Preview](new.png)", "new.png": {timeout: true}}, seed);
  assert.equal(failed.image, oldPreview);
  assert.equal(failed.retainedLocal, true);
  assert.deepEqual(failed.cache[dir], seed[dir]);
  const recovered = await runFixture({"README.md": "![Preview](new.png)", "new.png": image}, failed.cache);
  assert.match(recovered.image, /\/new\.png$/);
  assert.equal(recovered.retainedLocal, false);
  assert.equal(recovered.cache[dir].image, recovered.image);
});

test("keeps changed v2 source's previous JPEG on a metadata 503", async () => {
  const seed = {[dir]: {image: oldPreview, sourceKey: "prior", version: 2}};
  const mod = await runFixture({".metadata.yml": {status: 503}, "README.md": "Text only"}, seed);
  assert.equal(mod.image, oldPreview);
  assert.equal(mod.retainedLocal, true);
  assert.deepEqual(mod.cache[dir], seed[dir]);
});

test("keeps changed v2 source's previous JPEG on README timeout", async () => {
  const seed = {[dir]: {image: oldPreview, sourceKey: "prior", version: 2}};
  const mod = await runFixture({".metadata.yml": "images: []", "README.md": {timeout: true}}, seed);
  assert.equal(mod.image, oldPreview);
  assert.equal(mod.retainedLocal, true);
  assert.deepEqual(mod.cache[dir], seed[dir]);
});

test("does not cache a lower-priority fallback as verified when metadata was unavailable", async () => {
  const failed = await runFixture({".metadata.yml": {status: 503}, "README.md": "![Fallback](fallback.png)", "fallback.png": image});
  assert.match(failed.image, /\/fallback\.png$/);
  assert.equal(failed.cache[dir].retry, true);
  const recovered = await runFixture({".metadata.yml": "images: [hero.png]", "README.md": "![Fallback](fallback.png)", "fallback.png": image, "hero.png": image}, failed.cache);
  assert.match(recovered.image, /\/hero\.png$/);
  assert.notEqual(recovered.cache[dir].retry, true);
});

test("allows cleanup after confirmed absent assets rather than pinning stale JPEGs indefinitely", async () => {
  const seed = {[dir]: {image: oldPreview, sourceKey: "prior", version: 2}};
  const mod = await runFixture({".metadata.yml": "images: [retired.png]", "README.md": "Text only"}, seed);
  assert.equal(mod.image, undefined);
  assert.equal(mod.retainedLocal, false);
  assert.equal(mod.cache[dir], undefined);
});

test("a whole-tree 503 changes neither the current catalog nor its JPEG", async () => {
  const seed = {[dir]: {image: oldPreview, sourceKey: "prior", version: 2}};
  const mod = await runFixture({}, seed, {treeStatus: 503, expectedStatus: 1});
  assert.equal(mod.title, "Existing");
  assert.equal(mod.image, oldPreview);
  assert.equal(mod.retainedLocal, true);
  assert.deepEqual(mod.cache, seed);
});

test("an exact successful v2 cache hit keeps its JPEG without probing again", async () => {
  const entries = {"README.md": "![Current](current.png)", "current.png": image};
  const first = await runFixture(entries);
  const seed = {[dir]: {...first.cache[dir], image: oldPreview}};
  const cached = await runFixture(entries, seed);
  assert.equal(cached.image, oldPreview);
  assert.equal(cached.retainedLocal, true);
  assert.deepEqual(cached.cache, seed);
  assert.equal(cached.calls.some(url => url.endsWith("/current.png")), false);
});

test("does not replace a prior JPEG with a lower-priority fallback on 503", async () => {
  const seed = {[dir]: {image: oldPreview, sourceKey: "prior", version: 2}};
  const mod = await runFixture({".metadata.yml": {status: 503}, "README.md": "![Fallback](fallback.png)", "fallback.png": image}, seed);
  assert.equal(mod.image, oldPreview);
  assert.equal(mod.retainedLocal, true);
  assert.deepEqual(mod.cache, seed);
});
