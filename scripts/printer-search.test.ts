import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildModSearchIndex, searchModGroups, searchMods, type ModSort } from "../src/lib/modSearch";
import { suggestPrinters, type PrinterKey } from "../src/lib/printers";
import { parseCatalog } from "./catalog";

// Source-shaped rows, so the fixtures carry the same evidence a catalog refresh records.
function indexOf(rows: [title: string, labels: string, creator?: string, lastChanged?: string][]) {
  return buildModSearchIndex(parseCatalog([
    "| Creator | Mod title | Description | Printer compatibility | Last Changed |",
    ...rows.map(([title, labels, creator = "casey", lastChanged = "2024-01-01"]) =>
      `| ${creator} | [${title}](${creator}/${title.replace(/ /g, "_")}) | A fixture mount | ${labels} | ${lastChanged} |`),
  ].join("\n"), "printer_mods", "current"));
}

function groups(index: ReturnType<typeof indexOf>, printers: PrinterKey[], sort: ModSort = "title", query = "") {
  const { listed, revisionUnspecified } = searchModGroups(index, query, sort, printers);
  return { listed: listed.map((mod) => mod.title), unspecified: revisionUnspecified.map((mod) => mod.title) };
}

test("a revision selection lists explicit matches first, then family-only listings as unspecified", () => {
  const index = indexOf([["A family", "V2.4"], ["B exact", "V2.4r2, VT"], ["C other", "VT"]]);
  assert.deepEqual(groups(index, ["rev_v2_4r2"]), { listed: ["B exact"], unspecified: ["A family"] });
  assert.deepEqual(searchMods(index, "", "title", ["rev_v2_4r2"]).map((mod) => mod.title), ["B exact", "A family"]);
});

test("V0 revision selections add family-only V0 listings but not another named revision", () => {
  const index = indexOf([["A family", "V0"], ["B one", "V0.1"], ["C two", "V0.2"], ["D family and one", "V0, V0.1"]]);
  assert.deepEqual(groups(index, ["rev_v0_1"]), { listed: ["B one", "D family and one"], unspecified: ["A family"] });
  assert.deepEqual(groups(index, ["rev_v0_2"]), { listed: ["C two"], unspecified: ["A family"] });
});

test("each sort applies inside the listed and unspecified groups separately", () => {
  const index = indexOf([
    ["Alpha fan", "V2.4", "dana", "2026-01-01"],
    ["Bravo fan", "V2.4r2", "zed", "2023-01-01"],
    ["Fan", "V2.4", "bo", "2024-01-01"],
    ["Zulu fan", "V2.4r2", "amy", "2025-01-01"],
  ]);
  const sorted = (sort: ModSort, query = "") => groups(index, ["rev_v2_4r2"], sort, query);
  assert.deepEqual(sorted("title"), { listed: ["Bravo fan", "Zulu fan"], unspecified: ["Alpha fan", "Fan"] });
  assert.deepEqual(sorted("creator"), { listed: ["Zulu fan", "Bravo fan"], unspecified: ["Fan", "Alpha fan"] });
  assert.deepEqual(sorted("recent"), { listed: ["Zulu fan", "Bravo fan"], unspecified: ["Alpha fan", "Fan"] });
  // The exact title is the best match overall and still stays under Revision unspecified.
  assert.deepEqual(sorted("relevance", "fan"), { listed: ["Zulu fan", "Bravo fan"], unspecified: ["Fan", "Alpha fan"] });
});

test("multiple selections require all, and any family-only reliance makes a result unspecified", () => {
  const index = indexOf([
    ["A both", "V2.4r2, VT"], ["B family", "V2.4, VT"], ["C revision only", "V2.4r2"],
    ["D trident only", "VT"], ["E mixed", "V0.2, V2.4"],
  ]);
  assert.deepEqual(groups(index, ["rev_v2_4r2", "trident"]), { listed: ["A both"], unspecified: ["B family"] });
  assert.deepEqual(groups(index, ["trident", "rev_v2_4r2"]), { listed: ["A both"], unspecified: ["B family"] });
  assert.deepEqual(groups(index, ["rev_v0_2", "rev_v2_4r2"]), { listed: [], unspecified: ["E mixed"] });
});

test("family selections include revisions while broad V2 stays broad", () => {
  const index = indexOf([
    ["A zero", "V0"], ["B zero one", "V0.1"], ["C zero two", "V0.2"], ["D revision", "V2.4r2"], ["E broad", "V2"],
  ]);
  assert.deepEqual(groups(index, ["v0"]), { listed: ["A zero", "B zero one", "C zero two"], unspecified: [] });
  assert.deepEqual(groups(index, ["v2_4"]), { listed: ["D revision"], unspecified: [] });
  for (const printer of ["v2_1", "v2_2", "rev_v2_4r2"] as const) {
    assert.ok(!groups(index, [printer]).listed.includes("E broad"), printer);
    assert.ok(!groups(index, [printer]).unspecified.includes("E broad"), printer);
  }
});

test("keys from older shared links keep matching only what they matched before", () => {
  const index = indexOf([["A family", "V0"], ["B one", "V0.1"], ["C two", "V0.2"], ["D family", "V2.4"], ["E revision", "V2.4r2"]]);
  assert.deepEqual(groups(index, ["v0_1"]), { listed: ["B one"], unspecified: [] });
  assert.deepEqual(groups(index, ["v0_2"]), { listed: ["C two"], unspecified: [] });
  assert.deepEqual(groups(index, ["v2_4"]), { listed: ["D family", "E revision"], unspecified: [] });
});

test("the VSW and VT source aliases satisfy Switchwire and Trident while keeping their labels", () => {
  const index = indexOf([["A aliases", "VSW, VT"], ["B long", "Trident"]]);
  assert.deepEqual(groups(index, ["switchwire"]).listed, ["A aliases"]);
  assert.deepEqual(groups(index, ["trident"]).listed, ["A aliases", "B long"]);
  assert.deepEqual(searchModGroups(index, "", "title", ["switchwire"]).listed[0].printerLabels, ["VSW", "VT"]);
});

test("Switchwire finds CYD Screen Case in the pinned source catalog", () => {
  const mods = parseCatalog(readFileSync("data/search/current-catalog.md", "utf8"), "printer_mods", "current");
  const found = searchModGroups(buildModSearchIndex(mods), "", "title", ["switchwire"]).listed;
  assert.deepEqual(found.find((mod) => mod.title === "CYD Screen Case")?.printerLabels, ["VSW"]);
  assert.ok(mods.every((mod) => Array.isArray(mod.printerLabels)), "every listing records its source labels");
});

const suggested = (query: string) => suggestPrinters(query).map(({ key, remaining }) => [key, remaining]);

test("a recognized printer name offers its filter and the rest of the query", () => {
  const cases: [string, PrinterKey, string][] = [
    ["V2.4r2 fan", "rev_v2_4r2", "fan"], ["fan voron 2.4 r2 duct", "rev_v2_4r2", "fan duct"],
    ["v24 fan", "v2_4", "fan"], ["Voron 2.4 fan", "v2_4", "fan"], ["fan, 2.4", "v2_4", "fan"],
    ["v2.1 fan", "v2_1", "fan"], ["v2_2 fan", "v2_2", "fan"], ["V1.8 fan", "v1_8", "fan"], ["voron 1.6 fan", "v1_6", "fan"],
    ["V0.1 fan", "rev_v0_1", "fan"], ["voron 0.2 fan", "rev_v0_2", "fan"], ["voron v0 fan", "v0", "fan"],
    ["VSW skirt", "switchwire", "skirt"], ["voron switchwire", "switchwire", ""],
    ["VT skirt", "trident", "skirt"], ["Voron Trident skirt", "trident", "skirt"],
  ];
  for (const [query, key, remaining] of cases) assert.deepEqual(suggested(query), [[key, remaining]], query);
});

test("several printer names are offered one at a time, in query order", () => {
  assert.deepEqual(suggested("trident V2.4r2 fan"), [["trident", "V2.4r2 fan"], ["rev_v2_4r2", "trident fan"]]);
});

test("part words, other revisions and ordinary numbers offer no filter", () => {
  for (const query of [
    "", "fan", "vtail", "tridents", "v2.4r1 fan", "v2.4 r1 fan", "v0.3 fan", "v2.4.1", "0.2 nozzle", "1.8 degree",
    "v2 fan", "24v fan", "mini-vt",
  ]) assert.deepEqual(suggested(query), [], query);
});

// One listing for each kind of evidence a V2.4r2 and Trident selection can meet.
const mixedFleet: [title: string, labels: string][] = [
  ["A both explicit", "V2.4r2, VT"], ["B Trident and V2.4 family", "V2.4, VT"], ["C V2.4 family", "V2.4"],
  ["D Trident", "VT"], ["E revision", "V2.4r2"], ["F neither", "V0.2"], ["G sibling revision", "V2.4r1"],
];

test("All and Any follow the match matrix for a mixed Trident and V2.4r2 selection", () => {
  const index = indexOf(mixedFleet);
  const match = (mode?: "all" | "any") => {
    const found = searchModGroups(index, "", "title", ["rev_v2_4r2", "trident"], false, mode);
    return { listed: found.listed.map((mod) => mod.title), unspecified: found.revisionUnspecified.map((mod) => mod.title) };
  };
  const all = { listed: ["A both explicit"], unspecified: ["B Trident and V2.4 family"] };
  assert.deepEqual(match(), all);
  assert.deepEqual(match("all"), all);
  // Each listing appears once, and an exact match to either selection is enough for the main group.
  assert.deepEqual(match("any"), {
    listed: ["A both explicit", "B Trident and V2.4 family", "D Trident", "E revision"],
    unspecified: ["C V2.4 family"],
  });
});

test("Any keeps family-only support for every selected revision unspecified, sorted within each group", () => {
  const index = indexOf([
    ["Alpha", "V0", "zed"], ["Bravo", "V2.4", "amy"], ["Charlie", "V0.2", "dana"], ["Delta", "V2.4r2", "bo"], ["Echo", "VT"],
  ]);
  const any = (sort: ModSort) => {
    const found = searchModGroups(index, "", sort, ["rev_v0_2", "rev_v2_4r2"], true, "any");
    return { listed: found.listed.map((mod) => mod.title), unspecified: found.revisionUnspecified.map((mod) => mod.title) };
  };
  assert.deepEqual(any("title"), { listed: ["Charlie", "Delta"], unspecified: ["Alpha", "Bravo"] });
  assert.deepEqual(any("creator"), { listed: ["Delta", "Charlie"], unspecified: ["Bravo", "Alpha"] });
});

test("Any with no printer selected still lists the whole catalog", () => {
  const index = indexOf(mixedFleet);
  assert.equal(searchModGroups(index, "", "title", [], true, "any").listed.length, mixedFleet.length);
});

test("typing a revision finds the listings labelled with exactly that revision", () => {
  const index = indexOf([["A family", "V2.4"], ["B two", "V2.4r2"], ["C one", "V2.4r1"], ["D zero", "V0.2"]]);
  const found = (query: string) => searchMods(index, query, "title").map((mod) => mod.title);
  for (const query of ["V2.4r2", "v2.4 r2", "v2_4r2", "v2-4r2", "v24r2", "2.4r2", "Voron 2.4 R2", "v2.4r2 mount"]) {
    assert.deepEqual(found(query), ["B two"], query);
  }
  assert.deepEqual(found("V2.4r1"), ["C one"]);
  // One version is never a spelling mistake for another.
  assert.deepEqual(found("V2.4r3"), []);
  assert.deepEqual(found("V2.4"), ["A family", "B two", "C one"]);
});

test("V2.4r2 finds every pinned catalog listing that names it", () => {
  const mods = parseCatalog(readFileSync("data/search/current-catalog.md", "utf8"), "printer_mods", "current");
  const labelled = mods.filter((mod) => mod.printerLabels?.includes("V2.4r2"));
  assert.equal(labelled.length, 12);
  const found = new Set(searchMods(buildModSearchIndex(mods), "V2.4r2"));
  assert.deepEqual(labelled.filter((mod) => !found.has(mod)).map((mod) => mod.title), []);
});
