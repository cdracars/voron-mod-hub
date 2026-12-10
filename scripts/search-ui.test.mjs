import assert from "node:assert/strict";
import { test } from "node:test";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

async function withExportedSite(journey) {
  const root = path.resolve("out");
  const server = http.createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const file = path.resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
    if (!file.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
    try {
      const body = await fs.readFile(file);
      const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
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
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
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
    for (const href of await page.locator("article a").filter({ hasText: "Open repository" }).evaluateAll((links) => links.map((link) => link.href))) {
      assert.equal(mods.find((mod) => mod.link === href).compatibility.switchwire, "\u2713");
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
