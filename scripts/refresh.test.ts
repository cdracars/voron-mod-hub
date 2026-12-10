import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ModsData } from "../src/lib/types";

// Both entrypoints run as they do in CI, in a scratch checkout with the network replaced.
const scripts = path.dirname(fileURLToPath(import.meta.url));
const entrypoints = ["parseReadme.ts", "refresh-catalog.ts"];
const tsx = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
// Only what Node needs to start, so a token or override in the caller's shell cannot steer a run.
const baseEnv = Object.fromEntries(["PATH", "SystemRoot", "TEMP", "TMP"].map((name) => [name, process.env[name]]));
const RAW = "https://raw.githubusercontent.com/VoronDesign/VoronUsers/main";
const TREE = "https://api.github.com/repos/VoronDesign/VoronUsers/git/trees/main?recursive=1";
const FAN_README = `${RAW}/printer_mods/casey/fan/README.md`;
const FAN_GIF = `${RAW}/printer_mods/casey/fan/fan.gif`;
const GIF_BASE64 = "R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=";
const localName = `${createHash("md5").update(FAN_GIF).digest("hex")}.jpg`;

type Routes = Record<string, { text: string } | { base64: string }>;
const table = (folder: string) => ({ text: [
  "| Creator | Mod title | Description | Printer compatibility | Last Changed |",
  `| casey | [${folder === "printer_mods" ? "Fan" : "Clip"}](casey/${folder === "printer_mods" ? "fan" : "clip"}) | Part | V2.4 | 2025-01-01 |`,
].join("\n") });
const network = (): Routes => ({
  [`${RAW}/printer_mods/README.md`]: table("printer_mods"),
  [`${RAW}/legacy_printers/printer_mods/README.md`]: table("legacy_printers/printer_mods"),
  [`${RAW}/orphaned_mods/README.md`]: table("orphaned_mods"),
  [TREE]: { text: JSON.stringify({ tree: [{ path: "printer_mods/casey/fan/README.md", type: "blob" }] }) },
  [FAN_README]: { text: "![fan](fan.gif)" },
  [FAN_GIF]: { base64: GIF_BASE64 },
});
const earlierCache = {
  "casey/fan": { image: "/mod-images/earlier.jpg", lastChanged: "2024-01-01", readmePath: "printer_mods/casey/fan/README.md" },
};

async function checkout(context: TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "voron-refresh-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = (name: string) => path.join(root, name);
  await fs.mkdir(file("public/mod-images"), { recursive: true });
  await fs.mkdir(file("data"));
  await fs.writeFile(file("public/mods.json"), "previous catalog\n");
  await fs.writeFile(file("public/mod-images/earlier.jpg"), "earlier");
  await fs.writeFile(file("data/imageCache.json"), JSON.stringify(earlierCache));
  await fs.writeFile(file("network.mjs"), `
    import { readFileSync } from "node:fs";
    globalThis.fetch = async (url) => {
      const route = JSON.parse(readFileSync("routes.json", "utf8"))[String(url)];
      if (!route) return new Response("", { status: 503 });
      return new Response(route.text ?? Buffer.from(route.base64, "base64"));
    };
  `);

  return {
    async refresh(script: string, routes: Routes, env: Record<string, string> = {}) {
      await fs.writeFile(file("routes.json"), JSON.stringify(routes));
      const child = spawn(process.execPath, [
        "--import", tsx, "--import", pathToFileURL(file("network.mjs")).href,
        path.join(scripts, script),
      ], { cwd: root, env: { ...baseEnv, NODE_ENV: "test", ...env }, stdio: "ignore", timeout: 60_000 });
      return new Promise<number | null>((resolve) => child.on("close", resolve));
    },
    images: async () => (await fs.readdir(file("public/mod-images"))).sort(),
    catalog: async () => (JSON.parse(await fs.readFile(file("public/mods.json"), "utf8")) as ModsData).mods,
    read: (name: string) => fs.readFile(file(name), "utf8"),
  };
}

for (const script of entrypoints) {
  test(`${script} keeps the earlier preview through network failures, then replaces and cleans it up`, async (context) => {
    const site = await checkout(context);
    for (const unreachable of [FAN_README, FAN_GIF]) {
      const routes = network();
      delete routes[unreachable];
      assert.equal(await site.refresh(script, routes), 0);
      assert.equal((await site.catalog()).find((mod) => mod.title === "Fan")!.image, "/mod-images/earlier.jpg");
      assert.deepEqual(await site.images(), ["earlier.jpg"]);
      assert.deepEqual(JSON.parse(await site.read("data/imageCache.json")), earlierCache);
    }

    assert.equal(await site.refresh(script, network()), 0);
    assert.equal((await site.catalog()).find((mod) => mod.title === "Fan")!.image, `/mod-images/${localName}`);
    assert.deepEqual(await site.images(), [localName]);
  });

  test(`${script} changes nothing when a catalog source cannot be reached`, async (context) => {
    const site = await checkout(context);
    const routes = network();
    delete routes[`${RAW}/orphaned_mods/README.md`];
    assert.equal(await site.refresh(script, routes), 1);
    assert.equal(await site.read("public/mods.json"), "previous catalog\n");
    assert.deepEqual(JSON.parse(await site.read("data/imageCache.json")), earlierCache);
    assert.deepEqual(await site.images(), ["earlier.jpg"]);
  });

  test(`${script} reads an overridden current catalog without discarding other previews`, async (context) => {
    const site = await checkout(context);
    const override = "https://example.com/README.md";
    const routes = { ...network(), [override]: { text: table("printer_mods").text.replace("[Fan](casey/fan)", "[Draft](casey/draft)") } };
    assert.equal(await site.refresh(script, routes, { VORON_USERS_README_URL: override }), 0);
    assert.deepEqual((await site.catalog()).map((mod) => mod.title), ["Draft", "Clip", "Clip"]);
    assert.deepEqual(await site.images(), ["earlier.jpg"]);
  });
}
