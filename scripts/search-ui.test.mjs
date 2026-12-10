import assert from "node:assert/strict";
import { test } from "node:test";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

test("exported search supports typing, filters, shared URLs, typo feedback and reset", { timeout: 60000 }, async () => {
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
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.goto(`${origin}${basePath}/`);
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
    for (const href of await page.locator("article a").filter({ hasText: "Open repository" }).evaluateAll((links) => links.map((link) => link.href))) {
      assert.equal(mods.find((mod) => mod.link === href).compatibility.switchwire, "\u2713");
    }
    assert.equal(page.url(), shared);
    await page.getByRole("searchbox").fill("zzzzunfindablepart");
    await page.getByRole("button", { name: "Clear filters and show all mods" }).waitFor();
    await page.getByRole("button", { name: "Clear filters and show all mods" }).click();
    await page.locator("article").first().waitFor();
    assert.equal(await page.getByRole("searchbox").inputValue(), "");
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
