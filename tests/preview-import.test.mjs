import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const tsx = require.resolve("tsx");
const importer = fileURLToPath(new URL("../scripts/parseReadme.ts", import.meta.url));
const catalog = "https://example.test/catalog";
const dir = "Author/Test-Mod";
const repoPath = "printer_mods/" + dir;
const raw = "https://raw.githubusercontent.com/VoronDesign/VoronUsers/";
const files = (entries) => Object.keys(entries).map((name) => ({path: repoPath + "/" + name, type: "blob", sha: name}));
const image = { image: true };
const markdown = [
  "| Creator | Mod title | Description | Printer compatibility | Last Changed |",
  "| --- | --- | --- | --- | --- |",
  "| [Author](https://github.com/Author) | [Test Mod](./" + dir + ") | A fixture for the importer | V2.4 | 2024-01-08T16:38:25+00:00 |",
].join("\n");

async function runFixture(entries, cache) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "voron-preview-test-"));
  try {
    await mkdir(path.join(cwd, "data"), { recursive: true });
    if (cache) await writeFile(path.join(cwd, "data/imageCache.json"), JSON.stringify(cache));
    const mockPath = path.join(cwd, "mock.mjs");
    await writeFile(mockPath, `
const entries = ${JSON.stringify(entries)};
const tree = ${JSON.stringify(files(entries))};
const calls = [];
process.on("exit", () => console.log("MOCK_CALLS " + JSON.stringify(calls)));
globalThis.fetch = async (value) => {
  const u = new URL(value);
  calls.push(u.href);
  if (u.href === ${JSON.stringify(catalog)}) return new Response(${JSON.stringify(markdown)});
  if (u.hostname === "api.github.com") return Response.json(u.pathname.includes("/trees/") ? {tree, truncated: false} : {sha: "main", commit: {tree: {sha: "main"}}});
  if (u.hostname === "github.com" && u.pathname.startsWith("/user-attachments/assets/")) {
    return new Response("pixel", {headers: {"content-type": "image/png"}});
  }
  const key = decodeURIComponent(u.pathname).split("/Test-Mod/")[1];
  const v = entries[key];
  if (v?.image) return new Response("pixel", {headers: {"content-type": "image/png"}});
  if (typeof v === "string") return new Response(v);
  return new Response("missing", {status: 404});
};
`);
    const child = spawnSync(process.execPath, ["--import", tsx, "--import", mockPath, importer], {
      cwd,
      env: { ...process.env, VORON_USERS_README_URL: catalog, VORON_USERS_REVISION: "main" },
      encoding: "utf8",
      timeout: 15000,
    });
    assert.equal(child.status, 0, child.stdout + child.stderr);
    const data = JSON.parse(await readFile(path.join(cwd, "public/mods.json"), "utf8"));
    assert.equal(data.mods.length, 1);
    return { ...data.mods[0], calls: JSON.parse(child.stdout.split("MOCK_CALLS ").at(-1)) };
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
