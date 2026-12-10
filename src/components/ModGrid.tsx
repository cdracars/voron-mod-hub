import type { PrinterMode } from "@/lib/printers";
import type { Mod } from "@/lib/types";
import { ModCard } from "./ModCard";

interface ModGridProps {
  mods: Mod[];
  revisionUnspecified: Mod[];
  search: string;
  activePrinterNames: string[];
  matchMode: PrinterMode;
  onClearSearch: () => void;
  onRemovePrinters: () => void;
}

function formatList(items: string[], mode: PrinterMode): string {
  const joiner = mode === "any" ? "or" : "and";
  if (items.length <= 2) return items.join(` ${joiner} `);
  return `${items.slice(0, -1).join(", ")}, ${joiner} ${items[items.length - 1]}`;
}

function emptyStateMessage(query: string, printers: string[], mode: PrinterMode): string {
  if (query && printers.length > 0) {
    return `No mods match “${query}” listed for ${formatList(printers, mode)}.`;
  }
  if (query) {
    return `No mods match “${query}”.`;
  }
  if (printers.length > 0) {
    return `No mods are listed for ${formatList(printers, mode)}.`;
  }
  return "No mods match the current filters.";
}

function Results({ mods }: { mods: Mod[] }) {
  return (
    <div className="mod-list">
      {mods.map((mod) => (
        <ModCard key={mod.repoPath ?? mod.link} mod={mod} />
      ))}
    </div>
  );
}

export function ModGrid({
  mods,
  revisionUnspecified,
  search,
  activePrinterNames,
  matchMode,
  onClearSearch,
  onRemovePrinters,
}: ModGridProps) {
  if (mods.length === 0 && revisionUnspecified.length === 0) {
    const trimmedSearch = search.trim();
    const hasSearch = trimmedSearch.length > 0;
    const hasPrinters = activePrinterNames.length > 0;

    return (
      <div className="empty-state">
        <p>{emptyStateMessage(trimmedSearch, activePrinterNames, matchMode)}</p>
        {hasSearch || hasPrinters ? (
          <div className="empty-state-actions">
            {hasSearch ? (
              <button type="button" onClick={onClearSearch} className="button">
                Clear search
              </button>
            ) : null}
            {hasPrinters ? (
              <button type="button" onClick={onRemovePrinters} className="button">
                Remove printer filters
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      {mods.length > 0 ? <Results mods={mods} /> : null}
      {revisionUnspecified.length > 0 ? (
        <section aria-labelledby="revision-unspecified-heading" className="unspecified">
          <div>
            <h2 id="revision-unspecified-heading">Revision unspecified</h2>
            <p>
              The source lists these for the printer family without naming an exact revision.
            </p>
          </div>
          <Results mods={revisionUnspecified} />
        </section>
      ) : null}
    </>
  );
}
