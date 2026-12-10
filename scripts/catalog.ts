import type { Compatibility, CompatibilityFlag, Mod } from "../src/lib/types";

const printerColumns: Record<string, keyof Compatibility> = {
  "V0": "v0", "V0.1": "v0_1", "V0.2": "v0_2", "V1.6": "v1_6",
  "V1.8": "v1_8", "V2.1": "v2_1", "V2.2": "v2_2", "V2.4": "v2_4",
  "VSW": "switchwire", "Trident": "trident", "VT": "trident",
};
const blank = (): Compatibility => ({ v0: "?", v0_1: "?", v1_8: "?", v2_4: "?", trident: "?" });
function flag(cell: string): CompatibilityFlag {
  if (cell.includes("heavy_check_mark") || cell.includes("\u2713")) return "\u2713";
  if (cell.includes(":x:") || cell.includes("\u2717")) return "\u2717";
  return "?";
}

// Verified against upstream tree 8e5067f4. The README retains these old paths.
const pathCorrections: Record<string, string> = {
  "legacy_printers/printer_mods/nemgrea/5mm coroplast hardware": "legacy_printers/printer_mods/nemgrea/5mm_coroplast_hardware",
  "legacy_printers/printer_mods/nemgrea/toolhead indicator mounts": "legacy_printers/printer_mods/nemgrea/toolhead_indicator_mounts",
  "orphaned_mods/42bios/LED_mount": "orphaned_mods/LED_mount",
};

const UPSTREAM_TREE_URL =
  "https://api.github.com/repos/VoronDesign/VoronUsers/git/trees/main?recursive=1";
const README_FILE_PATTERN = /^readme(?:\.(?:md|markdown|txt))?$/i;

export interface UpstreamTreeEntry {
  path: string;
  type?: string;
}

export function encodeRepoPath(repoPath: string): string {
  return repoPath.split("/").map(encodeURIComponent).join("/");
}

function readmePriority(filename: string): number {
  if (filename === "README.md") return 0;
  const lower = filename.toLowerCase();
  if (lower === "readme.md") return 1;
  if (lower === "readme.markdown") return 2;
  if (lower === "readme.txt") return 3;
  return 4;
}

export function resolveCatalogSources(
  mods: readonly Mod[],
  tree: readonly UpstreamTreeEntry[],
): Mod[] {
  const directories = new Set<string>();
  const readmeByDir = new Map<string, string>();

  for (const entry of tree) {
    if (entry.type === "tree") {
      directories.add(entry.path);
      continue;
    }
    const slash = entry.path.lastIndexOf("/");
    if (slash === -1) continue;
    let dir = entry.path.slice(0, slash);
    const filename = entry.path.slice(slash + 1);
    if (README_FILE_PATTERN.test(filename)) {
      const current = readmeByDir.get(dir);
      if (
        !current ||
        readmePriority(filename) < readmePriority(current) ||
        (readmePriority(filename) === readmePriority(current) && filename < current)
      ) {
        readmeByDir.set(dir, filename);
      }
    }
    while (dir && !directories.has(dir)) {
      directories.add(dir);
      const parentSlash = dir.lastIndexOf("/");
      dir = parentSlash === -1 ? "" : dir.slice(0, parentSlash);
    }
  }

  return mods.map((mod) => {
    const rest = { ...mod };
    delete rest.readmePath;
    delete rest.readmeUrl;
    delete rest.sourceStatus;

    if (!mod.repoPath || !directories.has(mod.repoPath)) {
      return { ...rest, sourceStatus: "unavailable" };
    }

    const encodedDir = encodeRepoPath(mod.repoPath);
    const link = `https://github.com/VoronDesign/VoronUsers/tree/main/${encodedDir}`;
    const readmeFile = readmeByDir.get(mod.repoPath);
    if (!readmeFile) {
      return { ...rest, link, sourceStatus: "folder" };
    }

    const readmePath = `${mod.repoPath}/${readmeFile}`;
    return {
      ...rest,
      link,
      readmePath,
      readmeUrl: `https://github.com/VoronDesign/VoronUsers/blob/main/${encodeRepoPath(readmePath)}`,
      sourceStatus: "readme",
    };
  });
}

export function parseCatalog(markdown: string, folder: string, section: Mod["catalogSection"]): Mod[] {
  let headers: string[] = [];
  let creator = "";
  const mods: Mod[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
    if (cells[1] === "Mod title") { headers = cells; continue; }
    if (!headers.length || !cells[1]?.includes("](")) continue;
    const match = cells[1].match(/\[([^\]]+)\]\(([^)]+)\)/);
    if (!match) continue;
    creator = cells[0] || creator;
    const relative = decodeURIComponent(match[2]).replace(/^\.\//, "").replace(/\/$/, "");
    const sourcePath = `${folder}/${relative}`;
    const repoPath = pathCorrections[sourcePath] ?? sourcePath;
    const compatibility = blank();
    const printerLabels: string[] = [];
    if (headers.includes("Printer compatibility")) {
      printerLabels.push(...cells[3].split(/[,/]/).map((part) => part.trim()).filter(Boolean));
      for (const name of printerLabels.map((label) => label.replace(/r\d+$/, ""))) {
        const key = printerColumns[name];
        if (key) compatibility[key] = "\u2713";
        if (/^V0(?:\.|$)/.test(name)) compatibility.v0 = "\u2713";
      }
    } else {
      for (let i = 3; i < headers.length; i++) {
        const key = printerColumns[headers[i]];
        if (!key) continue;
        compatibility[key] = flag(cells[i] ?? "");
        if (compatibility[key] === "✓") printerLabels.push(headers[i]);
      }
    }
    mods.push({ creator, title: match[1], description: cells[2], compatibility, printerLabels,
      catalogSection: section, repoPath, authorSlug: relative.split("/")[0],
      link: `https://github.com/VoronDesign/VoronUsers/tree/main/${encodeRepoPath(repoPath)}`,
      lastChanged: headers.includes("Last Changed") ? cells[4] : undefined,
    });
  }
  if (!mods.length) throw new Error(`No catalog rows found in ${folder}`);
  return mods;
}

export async function fetchUpstreamTree(treeUrl = process.env.VORON_USERS_TREE_URL ?? UPSTREAM_TREE_URL): Promise<UpstreamTreeEntry[]> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "voron-mod-hub",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const response = await fetch(treeUrl, { headers });
  if (!response.ok) throw new Error(`Upstream tree returned ${response.status}`);
  const payload = await response.json() as { truncated?: boolean; tree?: UpstreamTreeEntry[] };
  if (payload.truncated) throw new Error("Upstream tree is truncated");
  if (!Array.isArray(payload.tree)) throw new Error("Upstream tree payload missing entries");
  return payload.tree;
}

export async function fetchCatalogs(options?: { currentReadmeUrl?: string; treeUrl?: string }) {
  const sources = [
    ["printer_mods", "current"], ["legacy_printers/printer_mods", "legacy"], ["orphaned_mods", "orphaned"],
  ] as const;
  const [sections, tree] = await Promise.all([
    Promise.all(sources.map(async ([folder, section]) => {
      const url = section === "current" && options?.currentReadmeUrl
        ? options.currentReadmeUrl
        : `https://raw.githubusercontent.com/VoronDesign/VoronUsers/main/${folder}/README.md`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Catalog ${folder} returned ${response.status}`);
      return parseCatalog(await response.text(), folder, section);
    })),
    fetchUpstreamTree(options?.treeUrl),
  ]);
  return sections.map((rows) => resolveCatalogSources(rows, tree));
}
