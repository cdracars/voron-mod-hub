import type { Compatibility, Mod } from "./types";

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

function normalize(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(combiningMark, "")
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
  return tokens.some((token) => token === query || (query.length >= 2 && token.startsWith(query)));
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
      allWords: [...new Set([...titleWords, ...words(creator), ...words(normalize(mod.description))])],
      date: Date.parse(mod.lastChanged ?? "") || 0,
    };
  });
}

function score(entry: IndexedMod, phrase: string, terms: readonly string[]) {
  if (!terms.length) return 0;
  if (!terms.every((term) => matchesToken(entry.allWords, term))) return -1;

  const exactTitleWords = terms.every((term) => entry.titleWords.includes(term));
  if (entry.title === phrase) return 70;
  if (exactTitleWords && new Set(entry.titleWords).size === terms.length) return 65;
  if (entry.title.startsWith(`${phrase} `)) return 60;
  if (phraseStartsAtWord(entry.title, phrase)) return 55;
  if (exactTitleWords) return 50;
  if (terms.every((term) => matchesToken(entry.titleWords, term))) return 40;
  if (entry.creator === phrase) return 35;
  if (entry.creator.startsWith(`${phrase} `)) return 30;
  return Math.min(29, terms.filter((term) => matchesToken(entry.titleWords, term)).length);
}

export function searchMods(
  index: readonly IndexedMod[],
  query: string,
  sort: ModSort = "relevance",
  printers: readonly (keyof Compatibility)[] = [],
): Mod[] {
  const phrase = normalize(query);
  const terms = [...new Set(words(phrase))];
  return index
    .filter(({ mod }) => printers.every((printer) => mod.compatibility[printer] === "✓"))
    .map((entry) => ({ entry, score: score(entry, phrase, terms) }))
    .filter((result) => result.score >= 0)
    .sort((a, b) => {
      if (sort === "title") return a.entry.mod.title.localeCompare(b.entry.mod.title) || a.entry.order - b.entry.order;
      if (sort === "creator") return a.entry.mod.creator.localeCompare(b.entry.mod.creator) || a.entry.order - b.entry.order;
      if (sort === "relevance" && a.score !== b.score) return b.score - a.score;
      return b.entry.date - a.entry.date || a.entry.order - b.entry.order;
    })
    .map(({ entry }) => entry.mod);
}
