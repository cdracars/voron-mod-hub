export type CompatibilityFlag = "✓" | "✗" | "?";

export interface Compatibility {
  v0: CompatibilityFlag;
  v0_2?: CompatibilityFlag;
  switchwire?: CompatibilityFlag;
  v1_6?: CompatibilityFlag;
  v2_1?: CompatibilityFlag;
  v2_2?: CompatibilityFlag;
  v1_8: CompatibilityFlag;
  v2_4: CompatibilityFlag;
  trident: CompatibilityFlag;
  v0_1: CompatibilityFlag;
}

export interface Mod {
  catalogSection?: "current" | "legacy" | "orphaned";
  creator: string;
  title: string;
  description: string;
  link: string;
  compatibility: Compatibility;
  /** Printer names exactly as the upstream catalog wrote them for this listing. */
  printerLabels?: string[];
  lastChanged?: string;
  image?: string;
  authorSlug?: string;
  repoPath?: string;
  readmeUrl?: string;
}

export interface ModsData {
  mods: Mod[];
  lastUpdated: string;
}
