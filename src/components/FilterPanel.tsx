import { useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";

import type { ModSort } from "@/lib/modSearch";
import { suggestPrinters, type PrinterKey, type PrinterMode } from "@/lib/printers";

export type SortOption = ModSort;

const PRINTER_OPTIONS: [PrinterKey, string][] = [
  ["v0", "Voron V0 family"],
  ["rev_v0_1", "Voron V0.1"],
  ["rev_v0_2", "Voron V0.2"],
  ["switchwire", "Voron Switchwire"],
  ["v1_6", "Voron V1.6 (legacy)"],
  ["v2_1", "Voron V2.1 (legacy)"],
  ["v2_2", "Voron V2.2 (legacy)"],
  ["v1_8", "Voron V1.8"],
  ["v2_4", "Voron V2.4"],
  ["rev_v2_4r2", "Voron V2.4r2"],
  ["trident", "Voron Trident"],
];

// Only older shared links carry these keys, so they appear while selected and keep their narrower scope.
const SHARED_LINK_OPTIONS: [PrinterKey, string][] = [
  ["v0_1", "Voron V0.1, explicit listings only"],
  ["v0_2", "Voron V0.2, explicit listings only"],
];

const PRINTER_LABELS = new Map<PrinterKey, string>([...PRINTER_OPTIONS, ...SHARED_LINK_OPTIONS]);

export function printerDisplayName(key: PrinterKey): string {
  return (PRINTER_LABELS.get(key) ?? key).replace("Voron ", "");
}

interface FilterPanelProps {
  search: string;
  onSearchChange: (value: string) => void;
  activePrinters: PrinterKey[];
  onTogglePrinter: (printer: PrinterKey) => void;
  onAcceptPrinter: (printer: PrinterKey, remainingSearch: string) => void;
  matchMode: PrinterMode;
  onMatchModeChange: (mode: PrinterMode) => void;
  onClearFilters: () => void;
  sortBy: SortOption;
  onSortChange: (value: SortOption) => void;
  totalMods: number;
  filteredMods: number;
  searchInputRef: RefObject<HTMLInputElement | null>;
  sortRef: RefObject<HTMLSelectElement | null>;
  printerChooserRef: RefObject<HTMLButtonElement | null>;
  copyLink: ReactNode;
}

const matchOptions: { value: PrinterMode; label: string; help: string }[] = [
  { value: "all", label: "All", help: "All selected printers: each result is listed for every printer you choose." },
  { value: "any", label: "Any", help: "Any selected printer: each result is listed for at least one printer you choose." },
];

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
    onAcceptPrinter,
    matchMode,
    onMatchModeChange,
    onClearFilters,
    sortBy,
    onSortChange,
    totalMods,
    filteredMods,
    searchInputRef,
    sortRef,
    printerChooserRef,
    copyLink,
  } = props;

  const [chooserOpen, setChooserOpen] = useState(false);
  const options = [...PRINTER_OPTIONS, ...SHARED_LINK_OPTIONS.filter(([key]) => activePrinters.includes(key))];
  const suggestions = suggestPrinters(search);
  const hasActiveFilters = search.trim().length > 0 || activePrinters.length > 0 || sortBy !== "relevance";

  const acceptSuggestion = (printer: PrinterKey, remainingSearch: string) => {
    onAcceptPrinter(printer, remainingSearch);
    // The suggestion is about to disappear, and the remaining terms are what is left to edit.
    searchInputRef.current?.focus();
  };

  const removePrinter = (printer: PrinterKey) => {
    onTogglePrinter(printer);
    // The chip is about to disappear, so hand focus to the control that can add it back.
    printerChooserRef.current?.focus();
  };

  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !chooserOpen) return;
    setChooserOpen(false);
    printerChooserRef.current?.focus();
  };

  return (
    <section className="filter-panel" aria-label="Search and filters">
      <label className="search-field">
        <span className="sr-only">Search mods</span>
        <input
          ref={searchInputRef}
          type="search"
          placeholder="Search mods, creators, parts"
          aria-describedby="search-help"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </label>
      <p id="search-help" className="sr-only">
        Search names, creators, descriptions, and compatible printers. Words can be in any order.
      </p>
      {suggestions.length > 0 ? (
        <div className="suggestions">
          {suggestions.map(({ key, remaining }) => (
            <button key={key} type="button" className="chip" onClick={() => acceptSuggestion(key, remaining)}>
              Filter to {printerDisplayName(key)}
            </button>
          ))}
        </div>
      ) : null}

      <div onKeyDown={closeOnEscape}>
        <div className="printer-bar">
          <button
            ref={printerChooserRef}
            type="button"
            className="button chooser-toggle"
            aria-expanded={chooserOpen}
            aria-controls="printer-chooser"
            onClick={() => setChooserOpen((open) => !open)}
          >
            Choose printers
          </button>
          {options.filter(([key]) => activePrinters.includes(key)).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="chip"
              aria-label={`Remove ${label} filter`}
              onClick={() => removePrinter(key)}
            >
              <span>{label.replace("Voron ", "")}</span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
          {activePrinters.length > 1 ? (
            <div role="radiogroup" aria-label="Match selected printers" className="match-mode">
              <span aria-hidden="true">Match</span>
              {matchOptions.map(({ value, label }) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="match"
                    value={value}
                    checked={matchMode === value}
                    onChange={() => onMatchModeChange(value)}
                  />
                  {label}
                </label>
              ))}
            </div>
          ) : null}
          {hasActiveFilters ? (
            <button type="button" className="text-button" onClick={onClearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>

        <fieldset id="printer-chooser" className="printer-chooser" hidden={!chooserOpen}>
          <legend className="sr-only">Printer compatibility</legend>
          <p>{matchOptions.find(({ value }) => value === matchMode)?.help} A family includes its revisions.</p>
          <div className="printer-options">
            {options.map(([printerKey, label]) => (
              <label key={printerKey}>
                <input
                  type="checkbox"
                  aria-label={label}
                  checked={activePrinters.includes(printerKey)}
                  onChange={() => {
                    onTogglePrinter(printerKey);
                    if (SHARED_LINK_OPTIONS.some(([key]) => key === printerKey)) {
                      printerChooserRef.current?.focus();
                    }
                  }}
                />
                {label.replace("Voron ", "")}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="results-bar">
        <p role="status" aria-live="polite" aria-atomic="true">
          {filteredMods} of {totalMods} mods
        </p>
        <label>
          Sort by
          <select ref={sortRef} value={sortBy} onChange={(event) => onSortChange(event.target.value as SortOption)}>
            {sortOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {copyLink}
      </div>
    </section>
  );
}
