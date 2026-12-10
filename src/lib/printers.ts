import type { Compatibility, Mod } from "./types";

// Revision keys are distinct from the family keys that older shared links already carry.
export type RevisionKey = "rev_v0_1" | "rev_v0_2" | "rev_v2_4r2";
export type PrinterKey = keyof Compatibility | RevisionKey;
export type PrinterMatch = "listed" | "revisionUnspecified";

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
