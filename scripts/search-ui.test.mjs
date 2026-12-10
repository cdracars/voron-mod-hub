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
      const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".jpg": "image/jpeg" };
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
    const openTab = async (query = "", { viewport, failImages = false, holdRouter = false, holdScripts = false } = {}) => {
      // Every journey runs away from the build host's locale and clock, where server and browser could disagree.
      const context = await browser.newContext({ locale: "de-DE", timezoneId: "Pacific/Auckland", ...(viewport && { viewport }) });
      // Remote preview images are not under test and can stall the load event.
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
      if (failImages) await context.route("**/mod-images/**", (route) => route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on("pageerror", (error) => errors.push(error.message));
      // The router reads a shared URL only after its build manifest arrives, so holding that file
      // leaves a mounted page that takes input while the router is still not ready.
      if (holdRouter) {
        const gate = new Promise((resolve) => { page.releaseRouter = resolve; });
        await context.route("**/_buildManifest.js", async (route) => { await gate; await route.continue(); });
      }
      // Without its scripts the static page is visible and typeable, but React has not attached to it.
      if (holdScripts) {
        const gate = new Promise((resolve) => { page.releaseScripts = resolve; });
        await context.route("**/_next/static/**/*.js", async (route) => { await gate; await route.continue(); });
      }
      // A query string opens the site root, and a full copied link is opened as it is.
      await page.goto(new URL(query, `http://127.0.0.1:${server.address().port}${basePath}/`).href,
        holdRouter || holdScripts ? { waitUntil: "commit" } : {});
      // The load event can beat React. Copy link is enabled once React is attached and the shared view is
      // restored; the tests that hold a file back are the ones covering what happens before that.
      if (!holdRouter && !holdScripts) await page.locator("button.copy-link:enabled").waitFor();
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
    await choosePrinters(page);
    await page.getByRole("checkbox", { name: "Voron Switchwire", exact: true }).check();
    await page.waitForURL(/printers=switchwire/);
    const shared = page.url();
    await page.reload();
    await page.getByRole("button", { name: "Remove Voron Switchwire filter" }).waitFor();
    await choosePrinters(page);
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
    await page.getByRole("button", { name: "Clear search", exact: true }).waitFor();
    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    await page.locator("article").first().waitFor();
    assert.equal(await page.getByRole("searchbox").inputValue(), "");
    await page.getByRole("button", { name: "Remove Voron Switchwire filter" }).waitFor();
  });
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "Jan 8, 2024", read straight off an ISO timestamp so it names the UTC day.
const utcDay = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;

test("catalog dates read the same in any visitor locale and timezone", async () => {
  await withExportedSite(async (openTab) => {
    const { mods, lastUpdated } = JSON.parse(await fs.readFile("public/mods.json", "utf8"));
    const page = await openTab("?q=CYD+screen+case");
    await page.waitForFunction(() => document.querySelector("article h3")?.textContent === "CYD Screen Case");
    const { lastChanged } = mods.find((mod) => mod.title === "CYD Screen Case");
    assert.equal(await page.getByRole("article").first().getByText(/^Updated /).textContent(), `Updated ${utcDay(lastChanged)}`);
    const refreshed = await page.getByText(/^Catalog refreshed /).textContent();
    assert.ok(refreshed.startsWith(`Catalog refreshed ${utcDay(lastUpdated)}, `), refreshed);
    assert.ok(refreshed.endsWith(" UTC"), refreshed);
  });
});

// Titles and source labels as a screen reader would reach them, one entry per result.
async function results(scope) {
  return Promise.all((await scope.getByRole("article").all()).map(async (card) => ({
    title: await card.getByRole("heading").textContent(),
    labels: await card.getByRole("list", { name: "Listed for" }).getByRole("listitem").allTextContents(),
  })));
}
const choosePrinters = (page) => page.getByRole("button", { name: "Choose printers" }).click();
const box = (page, name) => page.getByRole("checkbox", { name, exact: true });
const unspecified = (page) => page.getByRole("region", { name: "Revision unspecified" });
const byTitle = (entries) => entries.map(({ title }) => title).toSorted((a, b) => a.localeCompare(b));

test("a revision selection groups source evidence and restores in a fresh tab", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab();
    await choosePrinters(page);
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
    await choosePrinters(recipient);
    assert.equal(await box(recipient, "Voron V2.4r2").isChecked(), true);
    assert.equal(await box(recipient, "Voron V2.4").isChecked(), false);
    assert.deepEqual(await results(recipient), all);
  });
});

test("an older shared revision key keeps its explicit-only scope and shows source aliases", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?printers=v0_2");
    await choosePrinters(page);
    const legacy = box(page, "Voron V0.2, explicit listings only");
    await legacy.waitFor();
    assert.equal(await legacy.isChecked(), true);
    assert.equal(await box(page, "Voron V0.2").isChecked(), false);
    assert.equal(await unspecified(page).count(), 0);
    for (const { title, labels } of await results(page)) assert.ok(labels.includes("V0.2"), title);
    await legacy.focus();
    await page.keyboard.press("Space");
    assert.equal(await page.getByRole("button", { name: "Choose printers", exact: true }).evaluate((button) => document.activeElement === button), true);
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

// Whether the whole element is on screen before any scrolling.
const onScreen = (locator) => locator.evaluate((element) => {
  const { top, bottom, height } = element.getBoundingClientRect();
  return height > 0 && top >= 0 && bottom <= window.innerHeight;
});

test("a phone shows three mod titles with search, printer choice and sort before scrolling", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("", { viewport: { width: 390, height: 844 } });
    const titles = await page.locator("article h3").all();
    assert.equal((await Promise.all(titles.slice(0, 3).map(onScreen))).filter(Boolean).length, 3);
    assert.ok(await onScreen(page.getByRole("searchbox")));
    assert.ok(await onScreen(page.getByRole("button", { name: "Choose printers" })));
    assert.ok(await onScreen(page.getByLabel("Sort by")));
    assert.equal(await box(page, "Voron Trident").isVisible(), false);
  });
});

test("the closed printer chooser keeps active printers as removable chips", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?printers=switchwire,rev_v2_4r2");
    const chip = page.getByRole("button", { name: "Remove Voron Switchwire filter" });
    await chip.waitFor();
    const chooser = page.getByRole("button", { name: "Choose printers" });
    assert.equal(await chooser.getAttribute("aria-expanded"), "false");

    await chooser.click();
    assert.equal(await box(page, "Voron Switchwire").isChecked(), true);
    await box(page, "Voron Switchwire").press("Escape");
    assert.equal(await chooser.getAttribute("aria-expanded"), "false");
    assert.equal(await chooser.evaluate((element) => element === document.activeElement), true);

    await chip.click();
    await page.waitForURL((url) => url.searchParams.get("printers") === "rev_v2_4r2");
    assert.equal(await chip.count(), 0);
    assert.equal(await chooser.evaluate((element) => element === document.activeElement), true);
  });
});

// "CYD Screen Case" ships a local preview; "Fan Covers" by 3D_Black has none.
test("previews show the whole part, and missing or failed previews leave a text-only row", async () => {
  await withExportedSite(async (openTab) => {
    const find = async (page, query, title) => {
      await page.getByRole("searchbox").fill(query);
      await page.waitForFunction((expected) => document.querySelector("article h3")?.textContent === expected, title);
      return page.getByRole("article").first();
    };

    const page = await openTab();
    const preview = (await find(page, "CYD screen case", "CYD Screen Case")).locator("img");
    await preview.evaluate((image) => image.decode());
    assert.equal(await preview.evaluate((image) => getComputedStyle(image).objectFit), "contain");
    const missing = await find(page, "3D_Black Fan Covers", "Fan Covers");
    assert.equal(await missing.locator("img").count(), 0);
    assert.equal(await missing.getByText(/preview/i).count(), 0);

    const offline = await openTab("?q=CYD+screen+case", { failImages: true });
    await offline.waitForFunction(() => document.querySelector("article h3")?.textContent === "CYD Screen Case");
    await offline.getByRole("article").first().locator("img").waitFor({ state: "detached" });
    assert.equal(await offline.getByRole("article").first().getByText(/preview/i).count(), 0);
  });
});

test("long unbroken names stay inside the page at phone, tablet and desktop widths", async () => {
  await withExportedSite(async (openTab) => {
    for (const width of [320, 390, 768, 1440]) {
      const page = await openTab("?printers=v2_4,trident", { viewport: { width, height: 844 } });
      await page.getByRole("button", { name: "Remove Voron Trident filter" }).waitFor();
      await choosePrinters(page);
      await page.getByRole("article").first().evaluate((card) => {
        const long = "Unbroken".repeat(40);
        for (const element of card.querySelectorAll("h3, p, li, p a")) element.textContent = long;
      });
      const overflow = await page.evaluate(() => {
        const limit = document.documentElement.clientWidth;
        return [...document.querySelectorAll("body *")]
          .filter((element) => !element.closest(".sr-only") && element.getBoundingClientRect().right > limit + 0.5)
          .map((element) => element.tagName + "." + element.className);
      });
      assert.deepEqual(overflow, [], `overflow at ${width}px`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
    }
  });
});

test("keyboard focus stays visible from the header to the first result", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("", { viewport: { width: 390, height: 844 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reached = [];
    // Header link, search, printer chooser, sort, creator and the first source action.
    for (let step = 0; step < 8 && !reached.some((name) => name.startsWith("Open ")); step += 1) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const element = document.activeElement;
        const style = getComputedStyle(element);
        return {
          name: element.getAttribute("aria-label") ?? element.labels?.[0]?.textContent ?? element.textContent,
          outlined: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2,
        };
      });
      assert.ok(focused.outlined, `no visible focus on ${focused.name}`);
      reached.push(focused.name.trim());
    }
    assert.ok(reached.some((name) => name.startsWith("Open ")), reached.join(" | "));
  });
});

test("Copy link leaves the result count and sort readable on narrow phones", async () => {
  await withExportedSite(async (openTab) => {
    for (const width of [320, 390]) {
      const page = await openTab("", { viewport: { width, height: 844 } });
      const count = page.getByRole("status").filter({ hasText: / of \d+ mods/ });
      // Two lines of count text at most; a squeezed column breaks it into a stack of letters.
      assert.ok((await count.boundingBox()).height <= 48, `result count is squeezed at ${width}px`);
      assert.ok(await onScreen(page.getByLabel("Sort by")));
      assert.ok(await onScreen(copyLink(page)));
    }
  });
});

// The printer chooser only opens once the page is interactive.
async function waitUntilInteractive(page) {
  await page.waitForFunction(() => {
    const toggle = document.querySelector("[aria-controls=printer-chooser]");
    if (toggle?.getAttribute("aria-expanded") === "false") toggle.click();
    return toggle?.getAttribute("aria-expanded") === "true";
  });
}

test("a query typed before the router is ready survives, and the shared sort and printers restore", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?q=fan&sort=title&printers=trident", { holdRouter: true });
    await waitUntilInteractive(page);
    await page.getByRole("searchbox").fill("skirt");
    page.releaseRouter();

    await page.waitForURL((url) => url.searchParams.get("q") === "skirt" &&
      url.searchParams.get("sort") === "title" && url.searchParams.get("printers") === "trident");
    assert.equal(await page.getByRole("searchbox").inputValue(), "skirt");
    assert.equal(await page.getByLabel("Sort by").inputValue(), "title");
    await page.getByRole("button", { name: "Remove Voron Trident filter" }).waitFor();
  });
});

test("a sort and printer chosen before the router is ready survive, and the shared query restores", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?q=fan&sort=title&printers=trident", { holdRouter: true });
    await waitUntilInteractive(page);
    await page.getByLabel("Sort by").selectOption("creator");
    await box(page, "Voron Switchwire").check();
    page.releaseRouter();

    await page.waitForURL((url) => url.searchParams.get("q") === "fan" &&
      url.searchParams.get("sort") === "creator" && url.searchParams.get("printers") === "switchwire");
    assert.equal(await page.getByRole("searchbox").inputValue(), "fan");
    assert.equal(await page.getByLabel("Sort by").inputValue(), "creator");
    assert.equal(await box(page, "Voron Switchwire").isChecked(), true);
    assert.equal(await box(page, "Voron Trident").isChecked(), false);
  });
});

test("a query typed and erased before the router is ready stays erased, in the box and the URL", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?q=fan", { holdRouter: true });
    await waitUntilInteractive(page);
    await page.getByRole("searchbox").fill("skirt");
    await page.getByRole("searchbox").fill("");
    page.releaseRouter();

    await page.waitForURL((url) => !url.searchParams.has("q"));
    assert.equal(await page.getByRole("searchbox").inputValue(), "");
  });
});

test("a query and sort entered before React attaches still apply, and outrank the shared URL", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?q=fan&sort=title&printers=trident", { holdScripts: true });
    await page.getByRole("searchbox").fill("skirt");
    await page.getByLabel("Sort by").selectOption("creator");
    page.releaseScripts();

    await page.getByRole("button", { name: "Remove Voron Trident filter" }).waitFor();
    await page.waitForURL((url) => url.searchParams.get("q") === "skirt" &&
      url.searchParams.get("sort") === "creator" && url.searchParams.get("printers") === "trident");
    assert.equal(await page.getByRole("searchbox").inputValue(), "skirt");
    assert.equal(await page.getByLabel("Sort by").inputValue(), "creator");
    for (const { title, labels } of await results(page)) assert.ok(labels.some((label) => label.includes("Trident")), title);
    const creators = await page.locator("article .mod-byline > :first-child").allTextContents();
    assert.deepEqual(creators, creators.toSorted((a, b) => a.localeCompare(b)));
    assert.match(await page.locator("article").first().textContent(), /skirt/i);
  });
});

test("a printer name in the query becomes a filter only when its suggestion is accepted", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab();
    const search = page.getByRole("searchbox");
    const suggestion = page.getByRole("button", { name: "Filter to V2.4r2" });
    const chip = page.getByRole("button", { name: "Remove Voron V2.4r2 filter" });
    const count = () => page.getByRole("status").filter({ hasText: / of \d+ mods/ }).textContent();

    await search.fill("V2.4r2 fan");
    await suggestion.waitFor();
    await page.waitForURL((url) => url.searchParams.get("q") === "V2.4r2 fan");
    assert.equal(new URL(page.url()).searchParams.has("printers"), false);
    assert.equal(await chip.count(), 0);

    await search.press("Tab");
    assert.equal(await suggestion.evaluate((element) => element === document.activeElement), true);
    await page.keyboard.press("Enter");
    await page.waitForURL((url) => url.searchParams.get("q") === "fan" && url.searchParams.get("printers") === "rev_v2_4r2");
    assert.equal(await search.inputValue(), "fan");
    assert.equal(await search.evaluate((element) => element === document.activeElement), true);
    await chip.waitFor();
    assert.equal(await suggestion.count(), 0);

    // No real V2.4r2 listing mentions a fan, so these are all family-level evidence.
    await unspecified(page).waitFor();
    for (const { title, labels } of await results(unspecified(page))) assert.ok(labels.includes("V2.4"), title);
    const filtered = await count();

    await chip.click();
    await page.waitForURL((url) => url.searchParams.get("q") === "fan" && !url.searchParams.has("printers"));
    assert.equal(await search.inputValue(), "fan");
    assert.ok(parseInt(await count(), 10) > parseInt(filtered, 10));

    // A real listing with an explicit V2.4r2 label stays in the main group with its source link.
    await search.fill("V2.4r2 cable port skirt");
    await suggestion.click();
    await page.waitForFunction(() => document.querySelector("article h3")?.textContent === "Cable Port Flush Mount Skirt");
    assert.equal(await search.inputValue(), "cable port skirt");
    assert.equal(await unspecified(page).getByRole("heading", { name: "Cable Port Flush Mount Skirt" }).count(), 0);
    const listing = page.getByRole("article").first();
    assert.match(await listing.getByRole("link", { name: /Open README/ }).getAttribute("href"),
      /VoronUsers\/blob\/main\/printer_mods\/ppak10\/Cable_Port_Flush_Mount_Skirt\//);

    await search.fill("ppak10");
    await page.getByRole("heading", { name: "Enclosed Z-Chain Guide" }).waitFor();
  });
});

// Active element details for keyboard focus checks.
const activeFocus = (page) => page.evaluate(() => {
  const element = document.activeElement;
  if (!element || element === document.body) return { lost: true };
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return {
    lost: false,
    tag: element.tagName,
    text: (element.getAttribute("aria-label") ?? element.labels?.[0]?.textContent ?? element.textContent ?? "").trim(),
    visible: rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight,
    outlined: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2,
  };
});

test("zero results show context and recover independently by clearing search or removing printers", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?q=top+hat&printers=switchwire&sort=title");
    const status = page.getByRole("status").filter({ hasText: / of \d+ mods/ });
    const clearSearch = page.getByRole("button", { name: "Clear search", exact: true });
    const removePrinters = page.getByRole("button", { name: "Remove printer filters", exact: true });

    await clearSearch.waitFor();
    await removePrinters.waitFor();
    assert.equal(await status.getAttribute("aria-live"), "polite");
    assert.equal(await status.getAttribute("aria-atomic"), "true");
    assert.match(await status.textContent(), /^0 of \d+ mods$/);
    const context = await page.locator(".empty-state").textContent();
    assert.match(context, /top hat/i);
    assert.match(context, /Switchwire/);

    // Clear search by keyboard: keeps Switchwire and title sort, announces updated count, focuses searchbox.
    await clearSearch.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL((url) => !url.searchParams.has("q") && url.searchParams.get("printers") === "switchwire" && url.searchParams.get("sort") === "title");
    assert.equal(await page.getByRole("searchbox").inputValue(), "");
    assert.equal(await page.getByLabel("Sort by").inputValue(), "title");
    await page.getByRole("button", { name: "Remove Voron Switchwire filter" }).waitFor();
    assert.match(await status.textContent(), /^[1-9]\d* of \d+ mods$/);
    const afterClear = await results(page);
    assert.ok(afterClear.length > 1);
    assert.deepEqual(afterClear.map(({ title }) => title), byTitle(afterClear));
    const searchFocus = await activeFocus(page);
    assert.equal(searchFocus.lost, false);
    assert.equal(searchFocus.tag, "INPUT");
    assert.equal(searchFocus.visible, true);
    assert.equal(searchFocus.outlined, true);

    // Remove printer filters by keyboard: keeps query and creator sort, announces updated count, focuses Choose printers.
    const page2 = await openTab("?q=top+hat&printers=switchwire&sort=creator");
    const status2 = page2.getByRole("status").filter({ hasText: / of \d+ mods/ });
    const removeBtn = page2.getByRole("button", { name: "Remove printer filters", exact: true });
    await removeBtn.waitFor();
    await removeBtn.focus();
    await page2.keyboard.press("Enter");
    await page2.waitForURL((url) => url.searchParams.get("q") === "top hat" && !url.searchParams.has("printers") && url.searchParams.get("sort") === "creator");
    assert.equal(await page2.getByRole("searchbox").inputValue(), "top hat");
    assert.equal(await page2.getByLabel("Sort by").inputValue(), "creator");
    assert.equal(await page2.getByRole("button", { name: /Remove .* filter/ }).count(), 0);
    assert.match(await status2.textContent(), /^[1-9]\d* of \d+ mods$/);
    const creators = await page2.locator("article .mod-byline > :first-child").allTextContents();
    assert.ok(creators.length > 1);
    assert.deepEqual(creators, creators.toSorted((a, b) => a.localeCompare(b)));
    const chooserFocus = await activeFocus(page2);
    assert.equal(chooserFocus.lost, false);
    assert.equal(chooserFocus.text, "Choose printers");
    assert.equal(chooserFocus.visible, true);
    assert.equal(chooserFocus.outlined, true);

    // Query-only zero results offer only Clear search.
    const queryOnly = await openTab("?q=zzzzunfindablepart");
    await queryOnly.getByRole("button", { name: "Clear search", exact: true }).waitFor();
    assert.equal(await queryOnly.getByRole("button", { name: "Remove printer filters", exact: true }).count(), 0);
    assert.match(await queryOnly.locator(".empty-state").textContent(), /zzzzunfindablepart/);

    // Printer-only zero results offer only Remove printer filters.
    const printersOnly = await openTab("?printers=v1_6,trident");
    await printersOnly.getByRole("button", { name: "Remove printer filters", exact: true }).waitFor();
    assert.equal(await printersOnly.getByRole("button", { name: "Clear search", exact: true }).count(), 0);
    const printerContext = await printersOnly.locator(".empty-state").textContent();
    assert.match(printerContext, /V1\.6/);
    assert.match(printerContext, /Trident/);
  });
});

test("results section is keyboard-reachable and Load more keeps predictable focus through the final batch", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?printers=switchwire&sort=title");
    const region = page.getByRole("region", { name: "Results" });
    await region.waitFor();

    // Reach results directly from the top of the page via the skip link.
    await page.keyboard.press("Tab");
    const skipFocus = await activeFocus(page);
    assert.equal(skipFocus.text, "Skip to results");
    assert.equal(skipFocus.visible, true);
    assert.equal(skipFocus.outlined, true);
    await page.keyboard.press("Enter");
    assert.equal(await region.evaluate((element) => element === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest("article"))), true);

    const pagingStatus = region.getByRole("status").filter({ hasText: /Showing \d+ of \d+ matching mods/ });
    const loadMore = region.getByRole("button", { name: "Load more", exact: true });
    assert.equal(await pagingStatus.getAttribute("aria-live"), "polite");
    assert.equal(await pagingStatus.getAttribute("aria-atomic"), "true");
    assert.equal(await pagingStatus.textContent(), "Showing 24 of 68 matching mods");
    assert.equal(await region.getByRole("article").count(), 24);

    // Scrolling to the bottom does not auto-load more results; Load more is explicit.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await region.getByRole("article").count(), 24);
    assert.equal(await pagingStatus.textContent(), "Showing 24 of 68 matching mods");

    // Batch 2 (24 -> 48): focus moves to the first newly loaded mod heading.
    await loadMore.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelectorAll("article").length === 48);
    assert.equal(await pagingStatus.textContent(), "Showing 48 of 68 matching mods");
    await loadMore.waitFor();
    const expectedBatch2Title = await region.locator("article h3").nth(24).textContent();
    const batch2Focus = await activeFocus(page);
    assert.equal(batch2Focus.lost, false);
    assert.equal(batch2Focus.tag, "H3");
    assert.equal(batch2Focus.text, expectedBatch2Title);
    assert.equal(batch2Focus.visible, true);
    assert.equal(batch2Focus.outlined, true);

    // Final batch (48 -> 68): Load more disappears and focus moves to the first mod of the final batch.
    await loadMore.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelectorAll("article").length === 68);
    assert.equal(await loadMore.count(), 0);
    assert.equal(await pagingStatus.textContent(), "Showing 68 of 68 matching mods");
    const expectedFinalTitle = await region.locator("article h3").nth(48).textContent();
    const finalFocus = await activeFocus(page);
    assert.equal(finalFocus.lost, false);
    assert.equal(finalFocus.tag, "H3");
    assert.equal(finalFocus.text, expectedFinalTitle);
    assert.equal(finalFocus.visible, true);
    assert.equal(finalFocus.outlined, true);
    await page.keyboard.press("Tab");
    const nextInFinalCard = await page.evaluate(() => {
      const card = document.activeElement?.closest("article");
      return card?.querySelector("h3")?.textContent ?? null;
    });
    assert.equal(nextInFinalCard, expectedFinalTitle);

    // Zero results omit redundant paging text and Load more.
    await page.getByRole("searchbox").fill("zzzzunfindablepart");
    await page.getByRole("button", { name: "Clear search", exact: true }).waitFor();
    assert.equal(await pagingStatus.count(), 0);
    assert.equal(await loadMore.count(), 0);
  });
});

const copyLink = (page) => page.getByRole("button", { name: "Copy link", exact: true });
const copyStatus = (page) => page.getByRole("status").filter({ hasText: /link/i });

// Reads the real system clipboard, which a headless tab may only do once permitted.
async function copiedLink(page) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => navigator.clipboard.writeText("nothing copied yet"));
  await copyLink(page).click();
  await page.getByText("Link copied", { exact: true }).waitFor();
  return new URL(await page.evaluate(() => navigator.clipboard.readText()));
}

test("Copy link shares the current view, and the link restores it in a fresh tab", async () => {
  await withExportedSite(async (openTab) => {
    // Tracking parameters and a fragment are not part of the view.
    const page = await openTab("?utm_source=forum&sort=relevance#results");
    const bare = await copiedLink(page);
    assert.equal(bare.pathname, new URL(page.url()).pathname);
    assert.equal(bare.search, "");
    assert.equal(bare.hash, "");
    assert.equal(await copyStatus(page).textContent(), "Link copied");
    assert.equal(await copyStatus(page).getAttribute("aria-live"), "polite");

    await page.getByRole("searchbox").fill("  skirt ");
    // The earlier confirmation belongs to the earlier view.
    await page.getByText("Link copied", { exact: true }).waitFor({ state: "detached" });
    await choosePrinters(page);
    await box(page, "Voron V2.4r2").check();
    await box(page, "Voron Trident").check();
    await page.getByLabel("Sort by").selectOption("title");
    const link = await copiedLink(page);
    assert.equal(link.pathname, bare.pathname);
    assert.deepEqual([...link.searchParams], [["q", "skirt"], ["printers", "rev_v2_4r2,trident"], ["sort", "title"]]);
    const shown = await results(page);
    assert.ok(shown.length > 0);

    const recipient = await openTab(link.href);
    await recipient.getByRole("button", { name: "Remove Voron Trident filter" }).waitFor();
    await recipient.getByRole("button", { name: "Remove Voron V2.4r2 filter" }).waitFor();
    assert.equal(await recipient.getByRole("searchbox").inputValue(), "skirt");
    assert.equal(await recipient.getByLabel("Sort by").inputValue(), "title");
    assert.deepEqual(await results(recipient), shown);
  });
});

test("a copied link keeps an older explicit-only revision key", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?printers=v0_2");
    await page.getByRole("button", { name: "Remove Voron V0.2, explicit listings only filter" }).waitFor();
    const link = await copiedLink(page);
    assert.deepEqual([...link.searchParams], [["printers", "v0_2"]]);
    const recipient = await openTab(link.href);
    await recipient.getByRole("button", { name: "Remove Voron V0.2, explicit listings only filter" }).waitFor();
  });
});

test("Copy link waits for a shared view to restore rather than copying a partial one", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?q=fan&sort=title&printers=trident", { holdRouter: true });
    await waitUntilInteractive(page);
    await page.getByRole("searchbox").fill("skirt");
    assert.equal(await copyLink(page).isDisabled(), true);
    page.releaseRouter();
    const link = await copiedLink(page);
    assert.deepEqual([...link.searchParams], [["q", "skirt"], ["printers", "trident"], ["sort", "title"]]);
  });
});

test("a refused clipboard reports the failure and offers the link to copy by hand", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab();
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new DOMException("Denied", "NotAllowedError"));
    });
    await page.getByRole("searchbox").fill("skirt");
    await copyLink(page).click();

    const fallback = page.getByRole("textbox", { name: "Link to this view" });
    await fallback.waitFor();
    assert.match(await copyStatus(page).textContent(), /Couldn’t copy the link/);
    assert.equal(await page.getByText("Link copied").count(), 0);
    const link = new URL(await fallback.inputValue());
    assert.equal(link.pathname, new URL(page.url()).pathname);
    assert.deepEqual([...link.searchParams], [["q", "skirt"]]);
    // Focused and selected, so the system copy shortcut works at once.
    assert.deepEqual(
      await fallback.evaluate((input) => [input === document.activeElement, input.selectionStart, input.selectionEnd]),
      [true, 0, link.href.length],
    );

    await page.getByRole("searchbox").fill("fan");
    await fallback.waitFor({ state: "detached" });
    assert.equal(await copyStatus(page).count(), 0);
  });
});

const matchControl = (page) => page.getByRole("radiogroup", { name: "Match selected printers" });
const matchRadio = (page, name) => matchControl(page).getByRole("radio", { name, exact: true });
const titles = (entries) => entries.map(({ title }) => title);
const viewParams = (page) => [...new URL(page.url()).searchParams];

test("All and Any are offered for two printers, and a copied Any link restores the union", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?q=fan&sort=title", { viewport: { width: 390, height: 844 } });
    await choosePrinters(page);
    await box(page, "Voron V2.4r2").check();
    assert.equal(await matchControl(page).count(), 0);
    await box(page, "Voron Trident").check();
    assert.equal(await matchRadio(page, "All").isChecked(), true);
    await page.waitForURL((url) => url.searchParams.get("printers") === "rev_v2_4r2,trident");
    assert.equal(new URL(page.url()).searchParams.has("match"), false);
    await choosePrinters(page);
    assert.ok(await onScreen(matchControl(page)));
    assert.ok(await onScreen(page.locator("article h3").first()));
    const all = await results(page);
    const allFamily = await results(unspecified(page));

    // What each printer lists alone is the independent source for the union.
    const alone = await Promise.all(["rev_v2_4r2", "trident"].map(async (key) => {
      const tab = await openTab(`?q=fan&sort=title&printers=${key}`);
      const family = await results(unspecified(tab));
      return { family, explicit: (await results(tab)).filter(({ title }) => !titles(family).includes(title)) };
    }));
    const explicit = new Set(alone.flatMap((view) => titles(view.explicit)));
    const familyOnly = new Set(alone.flatMap((view) => titles(view.family)).filter((title) => !explicit.has(title)));

    // The keyboard reaches Any from All, and focus stays on the control.
    await matchRadio(page, "All").focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await matchRadio(page, "Any").isChecked(), true);
    await page.waitForURL((url) => url.searchParams.get("match") === "any");
    const focus = await activeFocus(page);
    assert.deepEqual([focus.text, focus.visible, focus.outlined], ["Any", true, true]);

    const any = await results(page);
    const anyFamily = await results(unspecified(page));
    const anyListed = any.slice(0, any.length - anyFamily.length);
    assert.deepEqual(any.slice(anyListed.length), anyFamily);
    assert.equal(new Set(titles(any)).size, any.length);
    assert.deepEqual(titles(anyListed), titles(anyListed).toSorted((a, b) => a.localeCompare(b)));
    assert.deepEqual(titles(anyFamily), titles(anyFamily).toSorted((a, b) => a.localeCompare(b)));
    assert.deepEqual(new Set(titles(anyListed)), explicit);
    assert.deepEqual(new Set(titles(anyFamily)), familyOnly);
    // A Trident listing that names only the V2.4 family moves to the main group, with its labels unchanged.
    const mixed = allFamily.find(({ labels }) => labels.some((label) => label.includes("Trident")));
    assert.ok(mixed.labels.includes("V2.4") && !mixed.labels.includes("V2.4r2"), mixed.title);
    assert.deepEqual(anyListed.find(({ title }) => title === mixed.title), mixed);
    assert.ok(any.length > all.length);

    const link = await copiedLink(page);
    assert.deepEqual([...link.searchParams], [["q", "fan"], ["printers", "rev_v2_4r2,trident"], ["match", "any"], ["sort", "title"]]);
    const recipient = await openTab(link.href);
    assert.equal(await matchRadio(recipient, "Any").isChecked(), true);
    assert.deepEqual(await results(recipient), any);
    assert.deepEqual(viewParams(recipient), [...link.searchParams]);

    await matchRadio(page, "All").check();
    await page.waitForURL((url) => !url.searchParams.has("match"));
    assert.deepEqual(await results(page), all);
  });
});

test("Any ends when fewer than two printers remain, and the next pair starts at All", async () => {
  await withExportedSite(async (openTab) => {
    const page = await openTab("?printers=switchwire,trident&match=any");
    const expectAll = async () => {
      assert.equal(await matchRadio(page, "All").isChecked(), true);
      await page.waitForURL((url) => !url.searchParams.has("match"));
    };
    const paging = page.getByRole("status").filter({ hasText: /matching mods/ });
    assert.equal(await matchRadio(page, "Any").isChecked(), true);
    await page.getByRole("button", { name: "Load more" }).click();
    await page.waitForFunction(() => document.querySelectorAll("article").length > 24);
    // A mode change starts the new result list from its first batch.
    await matchRadio(page, "All").check();
    assert.match(await paging.textContent(), /^Showing (\d|1\d|2[0-4]) of/);
    await matchRadio(page, "Any").check();
    assert.match(await paging.textContent(), /^Showing 24 of/);

    // Removing a chip.
    await page.getByRole("button", { name: "Remove Voron Trident filter" }).click();
    await page.waitForURL((url) => url.searchParams.get("printers") === "switchwire" && !url.searchParams.has("match"));
    assert.equal(await matchControl(page).count(), 0);
    await choosePrinters(page);
    await box(page, "Voron Trident").check();
    await expectAll();

    // Unchecking in the chooser.
    await matchRadio(page, "Any").check();
    await box(page, "Voron Trident").uncheck();
    await box(page, "Voron Trident").check();
    await expectAll();

    // Resetting every filter.
    await matchRadio(page, "Any").check();
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await page.waitForURL((url) => url.search === "");
    await box(page, "Voron Switchwire").check();
    await box(page, "Voron Trident").check();
    await expectAll();

    // Clearing a search keeps Any, and removing printers from a zero result ends it.
    await matchRadio(page, "Any").check();
    await page.getByRole("searchbox").fill("zzzzunfindablepart");
    assert.match(await page.locator(".empty-state").textContent(), /Switchwire or Trident/);
    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    assert.equal(await matchRadio(page, "Any").isChecked(), true);
    await page.getByRole("searchbox").fill("zzzzunfindablepart");
    await page.getByRole("button", { name: "Remove printer filters", exact: true }).click();
    await box(page, "Voron Switchwire").check();
    await box(page, "Voron Trident").check();
    await page.getByRole("searchbox").fill("");
    await expectAll();
  });
});

test("links without a mode keep All, and a mode without two printers is dropped", async () => {
  await withExportedSite(async (openTab) => {
    const older = await openTab("?printers=rev_v2_4r2,trident");
    assert.equal(await matchRadio(older, "All").isChecked(), true);
    assert.equal(new URL(older.url()).searchParams.has("match"), false);

    for (const query of ["?printers=trident&match=any", "?printers=trident,trident&match=any", "?match=any"]) {
      const page = await openTab(query);
      await page.waitForURL((url) => !url.searchParams.has("match"));
      assert.equal(await matchControl(page).count(), 0, query);
    }
  });
});

test("a mode chosen before the router is ready survives, and an untouched shared mode restores", async () => {
  await withExportedSite(async (openTab) => {
    const pickTwo = async (page) => {
      await waitUntilInteractive(page);
      await box(page, "Voron Switchwire").check();
      await box(page, "Voron Trident").check();
    };

    const chosen = await openTab("?q=fan", { holdRouter: true });
    await pickTwo(chosen);
    await matchRadio(chosen, "Any").check();
    chosen.releaseRouter();
    await chosen.waitForURL((url) => url.searchParams.get("match") === "any" && url.searchParams.get("q") === "fan");
    assert.equal(await matchRadio(chosen, "Any").isChecked(), true);

    // The visitor saw All selected beside their own printers, so the link's mode must not replace it.
    const own = await openTab("?printers=v2_4,trident&match=any", { holdRouter: true });
    await pickTwo(own);
    own.releaseRouter();
    await own.waitForURL((url) => url.searchParams.get("printers") === "switchwire,trident" && !url.searchParams.has("match"));
    assert.equal(await matchRadio(own, "All").isChecked(), true);

    const typed = await openTab("?printers=v2_4,trident&match=any", { holdScripts: true });
    await typed.getByRole("searchbox").fill("skirt");
    typed.releaseScripts();
    await typed.waitForURL((url) => url.searchParams.get("q") === "skirt" && url.searchParams.get("match") === "any");
    assert.equal(await matchRadio(typed, "Any").isChecked(), true);
  });
});
