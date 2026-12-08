import type { Mod } from "@/lib/types";
import { ModCard } from "./ModCard";

interface ModGridProps {
  mods: Mod[];
  onClearFilters: () => void;
}

export function ModGrid({ mods, onClearFilters }: ModGridProps) {
  if (mods.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900 p-8 text-center text-zinc-300">
        <p>No mods match the current filters.</p>
        <button
          type="button"
          onClick={onClearFilters}
          className="mt-4 min-h-11 rounded-full bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
        >
          Clear filters and show all mods
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {mods.map((mod) => (
        <ModCard key={`${mod.creator}-${mod.title}`} mod={mod} />
      ))}
    </div>
  );
}
