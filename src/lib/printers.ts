import type { Compatibility, Mod } from "./types";

// Revision keys are distinct from the family keys that older shared links already carry.
export type RevisionKey = "rev_v0_1" | "rev_v0_2" | "rev_v2_4r2";
export type PrinterKey = keyof Compatibility | RevisionKey;
export type PrinterMatch = "listed" | "revisionUnspecified";
/** Whether a result must be listed for all selected printers, or for any of them. */
export type PrinterMode = "all" | "any";

// A listing that names a sibling revision is exact evidence, so its family label no longer counts.
const revisions: Record<RevisionKey, { label: string; family: string; anyRevision: RegExp }> = {
  rev_v0_1: { label: "V0.1", family: "V0", anyRevision: /^V0\.\d+$/ },
  rev_v0_2: { label: "V0.2", family: "V0", anyRevision: /^V0\.\d+$/ },
  rev_v2_4r2: { label: "V2.4r2", family: "V2.4", anyRevision: /^V2\.4r\d+$/ },
};

export const printerKeys: PrinterKey[] = [
  "v0", "v0_1", "v0_2", "switchwire", "v1_6", "v2_1", "v2_2", "v1_8", "v2_4", "trident",
  "rev_v0_1", "rev_v0_2", "rev_v2_4r2",
];

const isRevision = (key: PrinterKey): key is RevisionKey => key in revisions;

export function matchPrinter(mod: Mod, key: PrinterKey): PrinterMatch | null {
  if (!isRevision(key)) return mod.compatibility[key] === "✓" ? "listed" : null;
  const { label, family, anyRevision } = revisions[key];
  const labels = mod.printerLabels ?? [];
  if (labels.includes(label)) return "listed";
  return labels.includes(family) && !labels.some((name) => anyRevision.test(name)) ? "revisionUnspecified" : null;
}

// A numbered name needs "v" or "Voron". Bare decimals are accepted only where given, since "0.2" is usually a size.
const numbered = (major: number, minor: number) => String.raw`(?:voron ?v?|v)${major}[._-]?${minor}`;
const v2 = (minor: number) => String.raw`(?:${numbered(2, minor)}|2[._]${minor})`;
const spokenNames: [PrinterKey, string][] = [
  ["v0", String.raw`(?:voron ?v?|v)0`],
  ["rev_v0_1", numbered(0, 1)],
  ["rev_v0_2", numbered(0, 2)],
  ["v1_6", numbered(1, 6)],
  ["v1_8", numbered(1, 8)],
  ["v2_1", v2(1)],
  ["v2_2", v2(2)],
  // "V2.4 r1" names another revision, so it must not read as the family.
  ["v2_4", String.raw`${v2(4)}(?! ?r\d)`],
  ["rev_v2_4r2", `${v2(4)} ?r2`],
  ["switchwire", "(?:voron )?(?:switchwire|vsw)"],
  ["trident", "(?:voron )?(?:trident|vt)"],
];

export interface PrinterSuggestion {
  key: PrinterKey;
  /** The query with this printer name removed. */
  remaining: string;
}

/** Printer names typed into a search, in query order. Each is only an offer to filter. */
export function suggestPrinters(query: string): PrinterSuggestion[] {
  const text = query.replace(/\s+/g, " ");
  return spokenNames
    .map(([key, name]) => {
      // Only whole words count, so a name inside a longer part word is left alone.
      const pattern = new RegExp(String.raw`(?<![^ ,;])(?:${name})(?![^ ,;])`, "gi");
      const at = text.search(pattern);
      const remaining = text.replace(pattern, "").replace(/ +/g, " ").replace(/^[ ,;]+|[ ,;]+$/g, "");
      return { key, at, remaining };
    })
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at)
    .map(({ key, remaining }) => ({ key, remaining }));
}
