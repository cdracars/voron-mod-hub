import assert from "node:assert/strict";
import { test } from "node:test";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

async function withExportedSite(journey) {
  const root = path.resolve("out");
  const html = await fs.readFile(path.join(root, "index.html"), "utf8");
  const buildData = JSON.parse(html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)[1]);
  const basePath = (buildData.assetPrefix ?? "").replace(/\/$/, "");
  const server = http.createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (basePath && !pathname.startsWith(`${basePath}/`)) { response.writeHead(404).end(); return; }
    const relativePath = pathname.slice(basePath.length);
    const file = path.resolve(root, `.${relativePath === "/" ? "/index.html" : relativePath}`);
    if (!file.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
    try {
      const body = await fs.readFile(file);
      const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
      response.setHeader("Content-Type", types[path.extname(file)] ?? "application/octet-stream");
      response.end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const errors = [];
    // A new context per tab, so a shared link restores from its URL alone.
    const openTab = async (query = "") => {
      const context = await browser.newContext();
      // Remote preview images are not under test and can stall the load event.
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}${basePath}/${query}`);
      return page;
    };
    await journey(openTab);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("exported search supports typing, filters, shared URLs, typo feedback and reset", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab();
    const faviconPath = await page.locator('link[rel="icon"]').getAttribute("href");
    const favicon = await page.request.get(new URL(faviconPath, page.url()).href);
    assert.equal(favicon.status(), 200);
    assert.match(favicon.headers()["content-type"], /image\/svg\+xml/);
    await page.waitForFunction(() => {
      const mark = document.querySelector("header img");
      return mark?.complete && mark.naturalWidth > 0;
    });

    await page.getByRole("searchbox").fill("horseshoe spool holder");
    await page.waitForFunction(() => document.querySelector("article h3")?.textContent === "HorseshoeSpoolHolder");
    await page.getByRole("searchbox").fill("spool hodler");
    await page.getByText(/Showing close spelling matches/).waitFor();
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await page.getByRole("checkbox", { name: "Voron Switchwire", exact: true }).check();
    await page.waitForURL(/printers=switchwire/);
    const shared = page.url();
    await page.reload();
    await page.getByRole("checkbox", { name: "Voron Switchwire", exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('input[aria-label="Voron Switchwire"]').checked);
    const { mods } = JSON.parse(await fs.readFile("public/mods.json", "utf8"));
    const primaryLinks = await page.locator("article a").filter({ hasText: /^Open (?:README|mod folder)/ }).evaluateAll((links) => links.map((link) => link.href));
    assert.ok(primaryLinks.length > 0);
    for (const href of primaryLinks) {
      assert.equal(mods.find((mod) => mod.readmeUrl === href || mod.link === href).compatibility.switchwire, "\u2713");
    }
    assert.equal(page.url(), shared);
    await page.getByRole("searchbox").fill("zzzzunfindablepart");
    await page.getByRole("button", { name: "Clear filters and show all mods" }).waitFor();
    await page.getByRole("button", { name: "Clear filters and show all mods" }).click();
    await page.locator("article").first().waitFor();
    assert.equal(await page.getByRole("searchbox").inputValue(), "");
  });
});

// Titles and source labels as a screen reader would reach them, one entry per result.
async function results(scope) {
  return Promise.all((await scope.getByRole("article").all()).map(async (card) => ({
    title: await card.getByRole("heading").textContent(),
    labels: await card.getByRole("list", { name: "Listed for" }).getByRole("listitem").allTextContents(),
  })));
}
const box = (page, name) => page.getByRole("checkbox", { name, exact: true });
const unspecified = (page) => page.getByRole("region", { name: "Revision unspecified" });
const byTitle = (entries) => entries.map(({ title }) => title).toSorted((a, b) => a.localeCompare(b));

test("a revision selection groups source evidence and restores in a fresh tab", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab();
    await page.getByText(/All selected printers/).waitFor();
    await box(page, "Voron V2.4r2").check();
    await page.getByLabel("Sort by").selectOption("title");
    await page.waitForURL((url) => url.searchParams.get("printers") === "rev_v2_4r2" && url.searchParams.get("sort") === "title");
    await unspecified(page).waitFor();

    const all = await results(page);
    const family = await results(unspecified(page));
    const explicit = all.slice(0, all.length - family.length);
    assert.ok(explicit.length > 0 && family.length > 0);
    assert.deepEqual(all.slice(explicit.length), family);
    for (const { title, labels } of explicit) assert.ok(labels.includes("V2.4r2"), title);
    for (const { title, labels } of family) assert.ok(labels.includes("V2.4") && !labels.includes("V2.4r2"), title);
    assert.deepEqual(explicit.map(({ title }) => title), byTitle(explicit));
    assert.deepEqual(family.map(({ title }) => title), byTitle(family));

    const recipient = await openTab(new URL(page.url()).search);
    await unspecified(recipient).waitFor();
    assert.equal(await box(recipient, "Voron V2.4r2").isChecked(), true);
    assert.equal(await box(recipient, "Voron V2.4").isChecked(), false);
    assert.deepEqual(await results(recipient), all);
  });
});

test("an older shared revision key keeps its explicit-only scope and shows source aliases", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?printers=v0_2");
    const legacy = box(page, "Voron V0.2, explicit listings only");
    await legacy.waitFor();
    assert.equal(await legacy.isChecked(), true);
    assert.equal(await box(page, "Voron V0.2").isChecked(), false);
    assert.equal(await unspecified(page).count(), 0);
    for (const { title, labels } of await results(page)) assert.ok(labels.includes("V0.2"), title);
    await legacy.click();
    await page.waitForURL((url) => !url.searchParams.has("printers"));
    assert.equal(await legacy.count(), 0);

    await box(page, "Voron Switchwire").check();
    await page.getByRole("searchbox").fill("CYD screen case");
    await page.waitForFunction(() => document.querySelector("article h3")?.textContent === "CYD Screen Case");
    assert.deepEqual((await results(page))[0].labels, ["VSW (Switchwire)"]);
  });
});

test("shows one primary source action for verified READMEs, folder fallbacks, and unavailable sources", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab();
    const sourceLinks = (card) =>
      card.locator('a[href*="github.com/VoronDesign/VoronUsers"]').evaluateAll((links) =>
        links.map((link) => ({ text: link.textContent?.trim(), href: link.href })),
      );

    await page.getByRole("searchbox").fill("3mm Top Hat Panels Clips");
    await page.waitForFunction(() => document.querySelector("article h3")?.textContent === "3mm Top Hat Panels Clips");
    const clipsCard = page.getByRole("article").first();
    const clipsPrimary = clipsCard.getByRole("link", { name: /Open README/ });
    assert.equal(
      await clipsPrimary.getAttribute("href"),
      "https://github.com/VoronDesign/VoronUsers/blob/main/printer_mods/LoCoCNC/3mm_tophat_panel_parts/Readme.md",
    );
    assert.equal((await sourceLinks(clipsCard)).length, 1);
    assert.equal(await clipsCard.getByRole("link", { name: "LoCoCNC", exact: true }).getAttribute("href"), "https://github.com/LoCoCNC");

    await page.getByRole("searchbox").fill("3D_Black Fan Covers");
    await page.waitForFunction(() => document.querySelector("article h3")?.textContent === "Fan Covers");
    const folderCard = page.getByRole("article").first();
    const folderPrimary = folderCard.getByRole("link", { name: /Open mod folder/ });
    assert.equal(
      await folderPrimary.getAttribute("href"),
      "https://github.com/VoronDesign/VoronUsers/tree/main/legacy_printers/printer_mods/3D_Black/Fan_Covers",
    );
    assert.equal(await folderCard.getByRole("link", { name: /Open README/ }).count(), 0);
    assert.equal((await sourceLinks(folderCard)).length, 1);
    assert.equal(await folderCard.getByRole("link", { name: "3D_Black", exact: true }).getAttribute("href"), "https://github.com/3D_Black");
    assert.deepEqual(await folderCard.getByRole("list", { name: "Listed for" }).getByRole("listitem").allTextContents(), ["V1.6", "V2.1", "V2.2"]);

    await page.getByRole("searchbox").fill("edwardyeeks V2.4 Z Drive Motor Tensioner Mod");
    await page.waitForFunction(() => document.querySelector("article h3")?.textContent === "V2.4 Z Drive Motor Tensioner Mod");
    const absentCard = page.getByRole("article").first();
    assert.equal(await absentCard.getByRole("link", { name: "edwardyeeks", exact: true }).getAttribute("href"), "https://github.com/edwardyeeks");
    assert.deepEqual(await absentCard.getByRole("list", { name: "Listed for" }).getByRole("listitem").allTextContents(), ["V2.4"]);
    assert.equal((await sourceLinks(absentCard)).length, 0);
    await absentCard.getByText("Source unavailable").waitFor();
  });
});
