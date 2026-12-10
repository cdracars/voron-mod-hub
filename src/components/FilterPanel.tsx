import type { Compatibility } from "@/lib/types";
import type { ModSort } from "@/lib/modSearch";

export type PrinterKey = keyof Compatibility;
export type SortOption = ModSort;

const PRINTER_LABELS: Record<PrinterKey, string> = {
  v0: "Voron V0 family",
  v0_2: "Voron V0.2",
  switchwire: "Voron Switchwire",
  v1_6: "Voron V1.6 (legacy)",
  v2_1: "Voron V2.1 (legacy)",
  v2_2: "Voron V2.2 (legacy)",
  v1_8: "Voron V1.8",
  v2_4: "Voron V2.4",
  trident: "Voron Trident",
  v0_1: "Voron V0.1",
};

interface FilterPanelProps {
  search: string;
  onSearchChange: (value: string) => void;
  activePrinters: PrinterKey[];
  onTogglePrinter: (printer: PrinterKey) => void;
  onClearFilters: () => void;
  sortBy: SortOption;
  onSortChange: (value: SortOption) => void;
  totalMods: number;
  filteredMods: number;
  lastUpdated?: string;
}

const sortOptions: { value: SortOption; label: string }[] = [
  { value: "relevance", label: "Best Match" },
  { value: "title", label: "Title (A-Z)" },
  { value: "creator", label: "Creator (A-Z)" },
  { value: "recent", label: "Recently Updated" },
];

export function FilterPanel(props: FilterPanelProps) {
  const {
    search,
    onSearchChange,
    activePrinters,
    onTogglePrinter,
    onClearFilters,
    sortBy,
    onSortChange,
    totalMods,
    filteredMods,
    lastUpdated,
  } = props;

  const formattedUpdate = lastUpdated
    ? new Date(lastUpdated).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : undefined;
  const hasActiveFilters = search.trim().length > 0 || activePrinters.length > 0 || sortBy !== "relevance";

  return (
    <section className="filter-panel w-full rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-center">
        <label className="flex w-full flex-col text-sm font-semibold text-zinc-200">
          Search mods
          <input
            type="search"
            placeholder="Try spool holder, stealth burner, or V2.4 fan"
            aria-describedby="search-help"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            className="mt-2 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2 text-base font-normal text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          />
        </label>
        <label className="flex w-full md:max-w-xs flex-col text-sm font-semibold text-zinc-200">
          Sort by
          <select
            value={sortBy}
            onChange={(event) => onSortChange(event.target.value as SortOption)}
            className="mt-2 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2 text-base font-normal text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
            {sortOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p id="search-help" className="mt-2 text-xs text-zinc-400">
        Search names, creators, descriptions, and compatible printers. Words can be in any order.
      </p>
      <div className="mt-4 border-t border-zinc-800 pt-4">
        <p className="text-sm font-semibold text-zinc-200">
          Printer compatibility
        </p>
        <p className="mt-1 max-w-3xl text-sm text-zinc-400">
          Matches every selected printer. Compatibility is based on the source catalog.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(PRINTER_LABELS).map(([key, label]) => {
            const printerKey = key as PrinterKey;
            const isActive = activePrinters.includes(printerKey);

            return (
              <label
                key={printerKey}
                className={`flex cursor-pointer items-center gap-2 min-h-11 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? "border-emerald-400 bg-emerald-950/70 text-emerald-100"
                    : "border-zinc-700 text-zinc-200 hover:border-emerald-400 hover:text-emerald-200"
                }`}
              >
                <input
                  type="checkbox"
                  aria-label={label}
                  className="h-4 w-4 rounded border-zinc-600 bg-zinc-950 text-emerald-500 focus:ring-emerald-500"
                  checked={isActive}
                  onChange={() => onTogglePrinter(printerKey)}
                />
                {label.replace("Voron ", "")}
              </label>
            );
          })}
        </div>
        <details className="compatibility-legend text-xs text-zinc-400"><summary>How compatibility is marked</summary><div className="flex flex-col gap-2 pb-3">
          <span><strong className="font-semibold text-emerald-300">✓ Compatible</strong> — confirmed in the source catalog</span>
          <span><strong className="font-semibold text-amber-300">? Unconfirmed</strong> — no compatibility claim listed</span>
          <span><strong className="font-semibold text-zinc-300">✗ Not listed</strong> — not marked compatible</span>
        </div></details>
      </div>
      <div className="filter-summary flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-1">
          <p role="status" aria-live="polite" className="text-sm font-semibold text-zinc-100">
          Showing {filteredMods} of {totalMods} mods
          </p>
          {formattedUpdate ? (
            <p className="text-xs text-zinc-400">
              Catalog refreshed {formattedUpdate}
            </p>
          ) : null}
        </div>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="min-h-11 rounded-lg border border-zinc-600 px-3 py-1.5 text-sm font-semibold text-zinc-200 transition hover:border-emerald-400 hover:text-emerald-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            Clear filters
          </button>
        ) : null}
      </div>

    </section>
  );
}
