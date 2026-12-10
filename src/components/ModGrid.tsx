import type { Mod } from "@/lib/types";
import { ModCard } from "./ModCard";

interface ModGridProps {
  mods: Mod[];
  revisionUnspecified: Mod[];
  onClearFilters: () => void;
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

export function ModGrid({ mods, revisionUnspecified, onClearFilters }: ModGridProps) {
  if (mods.length === 0 && revisionUnspecified.length === 0) {
    return (
      <div className="empty-state">
        <p>No mods match the current filters.</p>
        <button
          type="button"
          onClick={onClearFilters}
          className="button"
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
