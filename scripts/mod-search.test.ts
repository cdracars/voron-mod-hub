import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildModSearchIndex, searchMods } from "../src/lib/modSearch";
import type { Mod, ModsData } from "../src/lib/types";

const compatibility: Mod["compatibility"] = {
  v0: "?", v0_1: "?", v1_8: "?", v2_4: "✓", trident: "?",
};

function mod(title: string, creator = "Casey", description = "", lastChanged = "2024-01-01"): Mod {
  return { title, creator, description, lastChanged, compatibility, link: `https://example.com/${encodeURIComponent(title)}` };
}
const titles = (mods: Mod[]) => mods.map(({ title }) => title);

test("matches a compound and its case, punctuation and word-order variants without false positives", () => {
  const index = buildModSearchIndex([
    mod("Stealthburner"), mod("V2.4 Stealth-Burner"), mod("Burner Cap"), mod("StealthburnerX Cover"),
  ]);
  for (const query of ["stealthburner", "Stealth Burner", "STEALTH-BURNER", "burner stealth"]) {
    assert.deepEqual(titles(searchMods(index, query)), ["Stealthburner", "V2.4 Stealth-Burner"], query);
  }
  assert.deepEqual(searchMods(index, "stealth burner unknown"), []);
});

test("requires all whole or word-start tokens, allows reordered terms and partial typing", () => {
  const index = buildModSearchIndex([mod("Spool-holder"), mod("Holder cover", "Casey", "Fits a spool"), mod("Pool holder")]);
  assert.deepEqual(titles(searchMods(index, "holder spool")), ["Spool-holder", "Holder cover"]);
  assert.deepEqual(titles(searchMods(index, "spoo hol")), ["Spool-holder", "Holder cover"]);
  assert.deepEqual(titles(searchMods(index, "pool holder")), ["Pool holder"]);
});

test("puts exact title and title prefixes ahead of description or creator mentions", () => {
  const index = buildModSearchIndex([
    mod("Z Plate", "Holder Spool", "Spool Holder", "2026-01-01"),
    mod("Spool Holder XL", "Beta", "", "2024-01-01"),
    mod("A Spool Holder", "Alpha", "", "2025-01-01"),
    mod("Spool Holder", "Zulu", "", "2020-01-01"),
  ]);
  const q = "spool holder";
  assert.deepEqual(titles(searchMods(index, q)), ["Spool Holder", "Spool Holder XL", "A Spool Holder", "Z Plate"]);
  assert.deepEqual(titles(searchMods(index, q, "title")), ["A Spool Holder", "Spool Holder", "Spool Holder XL", "Z Plate"]);
  assert.deepEqual(titles(searchMods(index, q, "creator")), ["A Spool Holder", "Spool Holder XL", "Z Plate", "Spool Holder"]);
  assert.deepEqual(titles(searchMods(index, q, "recent")), ["Z Plate", "A Spool Holder", "Spool Holder XL", "Spool Holder"]);
  assert.deepEqual(titles(searchMods(index, " Holder spool ")), ["Spool Holder", "A Spool Holder", "Spool Holder XL", "Z Plate"]);
});

test("still finds creators and permits empty or punctuation-only browsing with recent fallback", () => {
  const index = buildModSearchIndex([mod("Top Hat", "JoséMaker", "", "2023-01-01"), mod("Mini Mount", "Other", "", "2025-01-01")]);
  assert.deepEqual(titles(searchMods(index, "JOSEMAKER")), ["Top Hat"]);
  assert.deepEqual(titles(searchMods(index, "tophat")), ["Top Hat"]);
  assert.deepEqual(titles(searchMods(index, " ")), ["Mini Mount", "Top Hat"]);
  assert.deepEqual(titles(searchMods(index, "--")), ["Mini Mount", "Top Hat"]);
});

test("excludes incompatible mods under existing multi-printer AND semantics", () => {
  const andCompatible = { ...mod("Mount Both"), compatibility: { ...compatibility, trident: "✓" as const } };
  const index = buildModSearchIndex([mod("Mount One"), andCompatible]);
  assert.deepEqual(titles(searchMods(index, "mount", "relevance", ["v2_4", "trident"])), ["Mount Both"]);
});

test("recovers verified Stealthburner and toolhead mods from the checked-in catalog", () => {
  const { mods } = JSON.parse(readFileSync(new URL("../public/mods.json", import.meta.url), "utf8")) as ModsData;
  const index = buildModSearchIndex(mods);
  const stealth = searchMods(index, "stealth burner");
  assert.ok(stealth.some(({ title }) => title === "Creality toolhead for stealthburner"));
  assert.ok(searchMods(index, "tool-head").some(({ title }) => title.includes("Crazy Mozzie")));
  assert.deepEqual(titles(searchMods(index, "burner stealth")).sort(), titles(stealth).sort());
  assert.deepEqual(titles(searchMods(index, "stealthburner")), titles(stealth));
});


test("matches printer aliases and plurals across catalog fields", () => {
  const index = buildModSearchIndex([mod("Fan Mount")]);
  for (const query of ["v2.4 fan", "Voron 2.4 fans", "v2_4 mount", "v24 fan", "2.4 fan"]) {
    assert.equal(searchMods(index, query).length, 1, query);
  }
  assert.equal(searchMods(index, "v0.1 fan").length, 0);
});

test("recovers a single typo only when strict matching has no results", () => {
  const index = buildModSearchIndex([mod("Spool Holder"), mod("Spool Holster")]);
  assert.deepEqual(titles(searchMods(index, "spool hodler")), ["Spool Holder"]);
  assert.deepEqual(titles(searchMods(index, "spool holder")), ["Spool Holder"]);
  assert.deepEqual(searchMods(index, "spool unrelated"), []);
});


test("keeps literal exact names first when camel-case aliases collide", () => {
  const index = buildModSearchIndex([mod("WagoMounts"), mod("Wago Mounts")]);
  assert.equal(searchMods(index, "Wago Mounts")[0].title, "Wago Mounts");
  assert.equal(searchMods(index, "WagoMounts")[0].title, "WagoMounts");
});

test("finds arbitrarily separated exact names and exposes strict typo control", () => {
  const index = buildModSearchIndex([mod("HorseshoeSpoolHolder"), mod("Spool Holder")]);
  assert.equal(searchMods(index, "horse shoe spool holder")[0].title, "HorseshoeSpoolHolder");
  assert.deepEqual(searchMods(index, "spool hodler", "relevance", [], false), []);
});


test("keeps printer versions indivisible across title, description, and compatibility", () => {
  const index = buildModSearchIndex([
    mod("Fan bracket", "Casey", "V1.1 fan controller"),
    { ...mod("Legacy fan", "Other"), compatibility: { ...compatibility, v2_4: "?", v2_1: "\u2713" as const } },
  ]);
  for (const query of ["v2.1 fan", "V2_1 fan", "v2-1 fan", "2.1 fan", "v21 fan"]) {
    assert.deepEqual(titles(searchMods(index, query, "relevance", [], false)), ["Legacy fan"], query);
  }
  const { mods } = JSON.parse(readFileSync(new URL("../public/mods.json", import.meta.url), "utf8")) as ModsData;
  assert.ok(!searchMods(buildModSearchIndex(mods), "v2.1 fan", "relevance", [], false)
    .some(({ title }) => title === "C17-EXT Filter HEPA Carbon"));
});

test("ignores the source folders every listing shares, but still searches the rest of the path", () => {
  const index = buildModSearchIndex([
    { ...mod("Cable Clip"), repoPath: "printer_mods/maker/zchain_part" },
    { ...mod("Door Hinge"), repoPath: "legacy_printers/printer_mods/maker/hinge" },
    { ...mod("Printer Stand"), repoPath: "orphaned_mods/stand" },
  ]);
  assert.deepEqual(titles(searchMods(index, "printer")), ["Printer Stand"]);
  for (const query of ["mods", "legacy", "orphaned", "legacy printer mods"]) {
    assert.deepEqual(searchMods(index, query), [], query);
  }
  assert.deepEqual(titles(searchMods(index, "zchain")), ["Cable Clip"]);
});

test("printer aliases find the same listings, and whole words outrank longer words", () => {
  const listed = (title: string, flags: Partial<Mod["compatibility"]>) =>
    ({ ...mod(title), compatibility: { ...compatibility, v2_4: "?" as const, ...flags } });
  const index = buildModSearchIndex([
    listed("Fanduct", { switchwire: "\u2713" }), listed("Rear Fan", { switchwire: "\u2713" }),
    listed("Skirt", { trident: "\u2713" }),
  ]);
  for (const query of ["switchwire fan", "VSW fan", "Voron Switchwire fan"]) {
    assert.deepEqual(titles(searchMods(index, query)), ["Rear Fan", "Fanduct"], query);
  }
  for (const query of ["trident", "VT", "Voron Trident"]) {
    assert.deepEqual(titles(searchMods(index, query)), ["Skirt"], query);
  }
});
