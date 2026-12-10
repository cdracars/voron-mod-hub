import Head from "next/head";
import Image from "next/image";
import type { GetStaticProps } from "next";
import path from "path";
import { promises as fs } from "fs";
import { useMemo, useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/router";

import type { Mod, ModsData } from "@/lib/types";
import { buildModSearchIndex, searchModGroups } from "@/lib/modSearch";
import { printerKeys, type PrinterKey } from "@/lib/printers";
import { FilterPanel, type SortOption } from "@/components/FilterPanel";
import { ModGrid } from "@/components/ModGrid";

interface HomeProps {
  mods: Mod[];
  lastUpdated: string;
}

const PAGE_SIZE = 24;

export default function Home({ mods, lastUpdated }: HomeProps) {
  const router = useRouter();
  const { isReady, pathname, replace } = router;
  const [search, setSearch] = useState("");
  const [selectedPrinters, setSelectedPrinters] = useState<PrinterKey[]>([]);
  const [sortBy, setSortBy] = useState<SortOption>("relevance");
  const [queryLoaded, setQueryLoaded] = useState(false);
  useEffect(() => {
    if (!isReady) return;
    // Read the URL after hydration so the first client render matches the static HTML.
    const params = new URLSearchParams(window.location.search);
    const sort = params.get("sort");
    // One hydration pass synchronizes static HTML with external URL state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSearch(params.get("q") ?? "");
    setSortBy(sort === "title" || sort === "creator" || sort === "recent" ? sort : "relevance");
    setSelectedPrinters((params.get("printers") ?? "").split(",")
      .filter((value): value is PrinterKey => printerKeys.includes(value as PrinterKey)));
    setQueryLoaded(true);
  }, [isReady]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const lastQueryStringRef = useRef("");
  const searchIndex = useMemo(() => buildModSearchIndex(mods), [mods]);
  const searchResult = useMemo(
    () => {
      const count = (groups: ReturnType<typeof searchModGroups>) => groups.listed.length + groups.revisionUnspecified.length;
      const strict = searchModGroups(searchIndex, search, sortBy, selectedPrinters, false);
      const groups = count(strict) ? strict : searchModGroups(searchIndex, search, sortBy, selectedPrinters);
      return { ...groups, total: count(groups), approximate: !count(strict) && count(groups) > 0 };
    },
    [searchIndex, search, sortBy, selectedPrinters],
  );
  const { listed, revisionUnspecified, total } = searchResult;
  // Paging fills the listed group first, then the unspecified group.
  const visibleListed = listed.slice(0, visibleCount);
  const visibleUnspecified = revisionUnspecified.slice(0, Math.max(0, visibleCount - listed.length));
  const shownCount = visibleListed.length + visibleUnspecified.length;
  const hasMore = visibleCount < total;
  const loadMore = useCallback(() => {
    setVisibleCount((count) => Math.min(count + PAGE_SIZE, total));
  }, [total]);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setVisibleCount(PAGE_SIZE);
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 600);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const scrollToTop = () => {
    if (typeof window === "undefined") return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSortChange = (value: SortOption) => {
    setSortBy(value);
    setVisibleCount(PAGE_SIZE);
  };

  const clearFilters = () => {
    setSearch("");
    setSelectedPrinters([]);
    setSortBy("relevance");
    setVisibleCount(PAGE_SIZE);
  };

  useEffect(() => {
    if (!hasMore) return;
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry.isIntersecting) {
          loadMore();
        }
      },
      { rootMargin: "320px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadMore, shownCount]);

  const handleTogglePrinter = (printer: PrinterKey) => {
    setSelectedPrinters((prev) =>
      prev.includes(printer) ? prev.filter((item) => item !== printer) : [...prev, printer],
    );
    setVisibleCount(PAGE_SIZE);
  };

  useEffect(() => {
    if (!isReady || !queryLoaded) return;
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (selectedPrinters.length) params.set("printers", selectedPrinters.join(","));
    if (sortBy !== "relevance") params.set("sort", sortBy);
    const queryString = params.toString();
    if (queryString === lastQueryStringRef.current) return;
    lastQueryStringRef.current = queryString;

    const queryObject = Object.fromEntries(params.entries());
    replace(
      {
        pathname,
        query: queryObject,
      },
      undefined,
      { shallow: true, scroll: false },
    );
  }, [isReady, queryLoaded, pathname, replace, search, selectedPrinters, sortBy]);

  return (
    <>
      <Head>
        <title>Voron Mod Hub — Search the VoronUsers Catalog</title>
        <meta
          name="description"
          content="Browse the community-maintained VoronUsers catalog. Search mods by name, creator, or description, filter by printer family, and share your results."
        />
        <link rel="canonical" href="https://cdracars.github.io/voron-mod-hub/" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Voron Mod Hub" />
        <meta property="og:title" content="Voron Mod Hub — Search the VoronUsers Catalog" />
        <meta
          property="og:description"
          content="Browse the community-maintained VoronUsers catalog. Search mods by name, creator, or description, filter by printer family, and share your results."
        />
        <meta property="og:url" content="https://cdracars.github.io/voron-mod-hub/" />
        <meta property="og:image" content="https://cdracars.github.io/voron-mod-hub/social-preview.png" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:type" content="image/png" />
        <meta property="og:image:alt" content="Voron Mod Hub: search the community VoronUsers catalog and filter by printer family." />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Voron Mod Hub — Search the VoronUsers Catalog" />
        <meta
          name="twitter:description"
          content="Browse the community-maintained VoronUsers catalog by name, creator, description, or printer family."
        />
        <meta name="twitter:image" content="https://cdracars.github.io/voron-mod-hub/social-preview.png" />
        <meta name="twitter:image:alt" content="Voron Mod Hub: search the community VoronUsers catalog and filter by printer family." />
      </Head>
      <a
        className="github-corner"
        href="https://github.com/cdracars/voron-mod-hub"
        target="_blank"
        rel="noreferrer"
        aria-label="View Voron Mod Hub source on GitHub"
      >
        <svg viewBox="0 0 250 250" aria-hidden="true">
          <path d="M0,0 L115,115 L130,115 L142,142 L250,250 L250,0 Z" />
          <path className="octo-arm" d="M128.3,109.0 C113.8,99.7 119.0,89.6 119.0,89.6 C122.0,82.7 120.5,78.6 120.5,78.6 C119.2,72.0 123.4,76.3 123.4,76.3 C127.3,80.9 125.5,87.3 125.5,87.3 C122.9,97.6 130.6,101.9 134.4,103.2" />
          <path className="octo-body" d="M115.0,115.0 C114.9,115.1 118.7,116.5 119.8,115.4 L133.7,101.6 C136.9,99.2 139.9,98.4 142.2,98.6 C133.8,88.0 127.5,74.4 143.8,58.0 C148.5,53.4 154.0,51.2 159.7,51.0 C160.3,49.4 163.2,43.6 171.4,40.6 C171.4,40.6 176.1,42.5 178.8,56.2 C183.8,58.6 187.2,61.8 189.8,65.4 C203.1,64.1 206.7,69.9 206.7,69.9 C203.7,78.2 197.8,81.0 196.1,81.4 C196.4,87.8 194.4,93.4 189.8,98.1 C173.7,114.2 159.5,107.5 149.9,99.4 C150.1,101.8 149.3,104.9 146.9,108.1 L133.0,121.9 C131.9,123.0 133.3,126.8 133.4,126.8 Z" />
        </svg>
      </a>
      <main className="min-h-screen bg-zinc-950 px-4 py-6 text-zinc-100 sm:px-8 sm:py-8">
        <div className="mx-auto flex w-full max-w-screen-2xl flex-col gap-6">
          <header className="catalog-header">
            <Image src="favicon.svg" alt="" width={48} height={48} priority className="size-12 shrink-0" />
            <div>
              <p className="catalog-eyebrow">VORON MOD HUB</p>
              <h1>Find a mod that fits your Voron.</h1>
              <p className="catalog-intro">An unofficial, community-built index of the VoronUsers catalog.</p>
            </div>
          </header>

          <FilterPanel
            search={search}
            onSearchChange={handleSearchChange}
            activePrinters={selectedPrinters}
            onTogglePrinter={handleTogglePrinter}
            onClearFilters={clearFilters}
            sortBy={sortBy}
            onSortChange={handleSortChange}
            totalMods={mods.length}
            filteredMods={total}
            lastUpdated={lastUpdated}
          />

          {searchResult.approximate ? (
            <p role="status" className="text-sm text-amber-300">Showing close spelling matches for ?{search}?.</p>
          ) : null}
          <ModGrid mods={visibleListed} revisionUnspecified={visibleUnspecified} onClearFilters={clearFilters} />

          <div className="flex flex-col items-center gap-4">
            <p className="text-sm text-zinc-400">
              Showing {shownCount} of {total} matching mods
            </p>
            {hasMore ? (
              <>
                <button
                  type="button"
                  onClick={loadMore}
                  className="rounded-full bg-emerald-500 px-6 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
                >
                  Load more
                </button>
                <div ref={sentinelRef} className="h-1 w-full" aria-hidden />
              </>
            ) : (
              <div className="h-1 w-full" aria-hidden />
            )}
          </div>
          <section
            aria-labelledby="catalog-notes-heading"
            className="mx-auto w-full max-w-3xl border-t border-zinc-800 py-8 text-sm leading-6 text-zinc-400"
          >
            <h2
              id="catalog-notes-heading"
              className="mb-2 text-lg font-semibold text-zinc-100"
            >
              About the catalog and compatibility
            </h2>
            <p>
              Mod listings come from the community-maintained VoronUsers catalog and are refreshed automatically. Use the
              printer filters to narrow the list, then open a mod’s original page for its requirements, revisions, and
              installation notes.
            </p>
            <p className="mt-3">
              “Listed for” repeats the printer names in the source catalog. It is a browsing aid, not a fit guarantee for your exact printer build. Check the creator’s
              notes and current source listing before printing or installing a mod. Voron Mod Hub is an independent project,
              not an official Voron Design product.
            </p>
          </section>
        </div>
      </main>
      {showScrollTop ? (
        <button
          type="button"
          onClick={scrollToTop}
          aria-label="Scroll back to top"
          className="fixed bottom-6 right-6 flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12l7-7 7 7" />
            <path d="M12 5v14" />
          </svg>
          Top
        </button>
      ) : null}
    </>
  );
}

export const getStaticProps: GetStaticProps<HomeProps> = async () => {
  const dataPath = path.join(process.cwd(), "public", "mods.json");

  let modsPayload: ModsData = { mods: [], lastUpdated: new Date().toISOString() };

  try {
    const raw = await fs.readFile(dataPath, "utf-8");
    modsPayload = JSON.parse(raw) as ModsData;
  } catch (error) {
    console.warn("Unable to read mods.json. Did you run npm run parse?", error);
  }

  return {
    props: {
      mods: modsPayload.mods,
      lastUpdated: modsPayload.lastUpdated,
    },
  };
};
