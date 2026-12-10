import type { Mod } from "@/lib/types";
import { ModCard } from "./ModCard";

interface ModGridProps {
  mods: Mod[];
  revisionUnspecified: Mod[];
  onClearFilters: () => void;
}

function Results({ mods }: { mods: Mod[] }) {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {mods.map((mod) => (
        <ModCard key={mod.repoPath ?? mod.link} mod={mod} />
      ))}
    </div>
  );
}

export function ModGrid({ mods, revisionUnspecified, onClearFilters }: ModGridProps) {
  if (mods.length === 0 && revisionUnspecified.length === 0) {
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
    <>
      {mods.length > 0 ? <Results mods={mods} /> : null}
      {revisionUnspecified.length > 0 ? (
        <section aria-labelledby="revision-unspecified-heading" className="flex flex-col gap-4">
          <div>
            <h2 id="revision-unspecified-heading" className="text-lg font-semibold text-amber-300">
              Revision unspecified
            </h2>
            <p className="text-sm text-zinc-400">
              The source lists these for the printer family without naming an exact revision.
            </p>
          </div>
          <Results mods={revisionUnspecified} />
        </section>
      ) : null}
    </>
  );
}
