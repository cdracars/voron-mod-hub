import { matchPrinter, type PrinterKey, type PrinterMode } from "./printers";
import type { Mod } from "./types";

export type ModSort = "relevance" | "title" | "creator" | "recent";

// Expand known joined spellings on both sides, without fuzzy matching unrelated words.
const compoundSpellings = new Map<string, string>([
  ["afterburner", "after burner"],
  ["canbus", "can bus"],
  ["dragonburner", "dragon burner"],
  ["hotend", "hot end"],
  ["stealthburner", "stealth burner"],
  ["toolhead", "tool head"],
  ["tophat", "top hat"],
]);
const nonWord = new RegExp("[^\\p{L}\\p{N}]+", "gu");
const combiningMark = new RegExp("\\p{M}", "gu");
// Every listing sits under one of these, so searching them would match the whole catalog.
const sourceFolder = /^(?:legacy_printers[/])?printer_mods[/]|^orphaned_mods[/]/;

// A normalized printer version, such as v24 or v24r2. It is one indivisible name.
const modelVersion = /^v\d+(?:r\d+)?$/;

function normalize(value: string) {
  return value.normalize("NFKD").replace(/([a-z])([A-Z][a-z])/g, "$1 $2").toLowerCase().replace(combiningMark, "")
    .replace(/_/g, " ")
    .replace(/\bvoron\s*([012])\b/g, "v$1")
    .replace(/\b(?:voron\s*)?(?:v([012])[. -]?|([012])\.)([012468]) ?r(\d+)\b/g,
      (_, named, bare, minor, revision) => `v${named ?? bare}${minor}r${revision}`)
    .replace(/\b(?:voron\s*)?v([012])[. -]([012468])\b/g, "v$1$2")
    .replace(/\b(?:0[._][12]|1[._][68]|2[._][124])\b/g, (match) => `v${match.replace(/[._]/, "")}`)
    .replace(/\bvsw\b/g, "switchwire").replace(/\bvt\b/g, "trident")
    .replace(/\bvoron\s+(?=v?\d|trident|switchwire)/g, "")
    .replace(nonWord, " ").trim().split(" ")
    .map((word) => compoundSpellings.get(word) ?? word).join(" ");
}

function words(value: string) {
  return value ? value.split(" ") : [];
}

function phraseStartsAtWord(text: string, phrase: string) {
  return ` ${text} `.includes(` ${phrase} `);
}

function matchesToken(tokens: readonly string[], query: string) {
  const singular = query.length > 3 && query.endsWith("s") ? query.slice(0, -1) : query;
  return tokens.some((token) => token === query || (singular.length >= 2 && !modelVersion.test(query) && token.startsWith(singular)));
}

// One edit or adjacent transposition, restricted to longer words to protect short part names.
function isTypo(word: string, query: string): boolean {
  if (query.length < 5 || modelVersion.test(query) || Math.abs(word.length - query.length) > 1) return false;
  let offset = 0;
  while (offset < word.length && word[offset] === query[offset]) offset++;
  if (word.length === query.length) {
    return word.slice(offset + 1) === query.slice(offset + 1) ||
      (word[offset] === query[offset + 1] && word[offset + 1] === query[offset] &&
        word.slice(offset + 2) === query.slice(offset + 2));
  }
  const [longer, shorter] = word.length > query.length ? [word, query] : [query, word];
  return longer.slice(offset + 1) === shorter.slice(offset);
}

type IndexedMod = {
  mod: Mod;
  title: string;
  creator: string;
  titleWords: string[];
  allWords: string[];
  date: number;
  order: number;
};

export function buildModSearchIndex(mods: readonly Mod[]): IndexedMod[] {
  return mods.map((mod, order) => {
    const title = normalize(mod.title);
    const creator = normalize(mod.creator);
    const titleWords = words(title);
    return {
      mod, title, creator, titleWords, order,
      allWords: [...new Set([...titleWords, ...words(creator), ...words(normalize(mod.description)),
        ...words(normalize((mod.repoPath ?? "").replace(sourceFolder, ""))),
        ...(mod.title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
          .map((word) => word.replace(/^voron([012])$/, "v$1")),
        ...Object.entries(mod.compatibility).filter(([, flag]) => flag === "\u2713")
          .flatMap(([printer]) => words(normalize(printer))),
        ...(mod.printerLabels ?? []).flatMap((label) => words(normalize(label))),
      ])],
      date: Date.parse(mod.lastChanged ?? "") || 0,
    };
  });
}

function score(entry: IndexedMod, phrase: string, terms: readonly string[], fuzzy: boolean) {
  if (!terms.length) return 0;
  const exact = terms.every((term) => matchesToken(entry.allWords, term));
  if (entry.title.replace(/ /g, "") === phrase.replace(/ /g, "")) return 68;
  if (entry.creator.replace(/ /g, "") === phrase.replace(/ /g, "")) return 35;
  if (!exact) {
    return fuzzy && terms.every((term) => matchesToken(entry.allWords, term) ||
      entry.allWords.some((word) => isTypo(word, term))) ? 0 : -1;
  }

  const exactTitleWords = terms.every((term) => entry.titleWords.includes(term));
  if (entry.title === phrase) return 70;
  if (exactTitleWords && new Set(entry.titleWords).size === terms.length) return 65;
  if (entry.title.startsWith(`${phrase} `)) return 60;
  if (phraseStartsAtWord(entry.title, phrase)) return 55;
  if (exactTitleWords) return 50;
  if (terms.every((term) => matchesToken(entry.titleWords, term))) return 40;
  if (entry.creator === phrase) return 35;
  if (entry.creator.startsWith(`${phrase} `)) return 30;
  // A whole title word counts for more than the start of a longer one.
  return Math.min(29, terms.filter((term) => matchesToken(entry.titleWords, term)).length +
    terms.filter((term) => entry.titleWords.includes(term)).length);
}

export function searchMods(...args: Parameters<typeof searchModGroups>): Mod[] {
  const { listed, revisionUnspecified } = searchModGroups(...args);
  return [...listed, ...revisionUnspecified];
}

export function searchModGroups(
  index: readonly IndexedMod[],
  query: string,
  sort: ModSort = "relevance",
  printers: readonly PrinterKey[] = [],
  allowTypos = true,
  mode: PrinterMode = "all",
): { listed: Mod[]; revisionUnspecified: Mod[] } {
  const phrase = normalize(query);
  const terms = [...new Set(words(phrase))];
  const ranked = index
    .filter(({ mod }) => !printers.length ||
      printers[mode === "any" ? "some" : "every"]((printer) => matchPrinter(mod, printer)))
    .map((entry) => ({ entry, score: score(entry, phrase, terms, allowTypos) +
      (entry.mod.title.trim().toLowerCase() === query.trim().toLowerCase() ? 100 : 0) }))
    .filter((result) => result.score >= 0);
  // Keep strict matches when available. Typo recovery only broadens an empty search.
  const strict = ranked.filter(({ entry }) => score(entry, phrase, terms, false) >= 0);
  const sorted = (strict.length ? strict : ranked)
    .sort((a, b) => {
      if (sort === "title") return a.entry.mod.title.localeCompare(b.entry.mod.title) || a.entry.order - b.entry.order;
      if (sort === "creator") return a.entry.mod.creator.localeCompare(b.entry.mod.creator) || a.entry.order - b.entry.order;
      if (sort === "relevance" && a.score !== b.score) return b.score - a.score;
      return b.entry.date - a.entry.date || a.entry.order - b.entry.order;
    })
    .map(({ entry }) => entry.mod);
  // In All, one selection resting on a family-only listing leaves the whole result unspecified.
  // In Any, one explicit match is enough to place it in the listed group.
  const unspecified = (mod: Mod) => mode === "any"
    ? printers.length > 0 && !printers.some((printer) => matchPrinter(mod, printer) === "listed")
    : printers.some((printer) => matchPrinter(mod, printer) === "revisionUnspecified");
  return { listed: sorted.filter((mod) => !unspecified(mod)), revisionUnspecified: sorted.filter(unspecified) };
}
