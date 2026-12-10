import Head from "next/head";
import Image from "next/image";
import type { GetStaticProps } from "next";
import path from "path";
import { promises as fs } from "fs";
import { useMemo, useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";

import type { Mod, ModsData } from "@/lib/types";
import { buildModSearchIndex, searchModGroups } from "@/lib/modSearch";
import { printerKeys, type PrinterKey, type PrinterMode } from "@/lib/printers";
import { FilterPanel, printerDisplayName, type SortOption } from "@/components/FilterPanel";
import { ModGrid } from "@/components/ModGrid";
import { CopyLink } from "@/components/CopyLink";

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
  // Only meaningful for two or more printers, so it returns to All whenever fewer remain.
  const [matchMode, setMatchMode] = useState<PrinterMode>("all");
  const [sortBy, setSortBy] = useState<SortOption>("relevance");
  const [queryLoaded, setQueryLoaded] = useState(false);
  // The page takes input before the router is ready, and those edits outrank the shared URL.
  const editedRef = useRef({ search: false, printers: false, sort: false });
  const lastQueryStringRef = useRef("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sortRef = useRef<HTMLSelectElement | null>(null);
  // The static page also takes input before React attaches, with no change event to hear it by,
  // so adopt what the controls already hold. This must run before the shared URL is read.
  useEffect(() => {
    const typed = searchInputRef.current?.value;
    if (typed) {
      editedRef.current.search = true;
      // One mount pass synchronizes state with what the visitor entered into static HTML.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSearch(typed);
    }
    const chosen = sortRef.current?.value as SortOption | undefined;
    if (chosen && chosen !== "relevance") {
      editedRef.current.sort = true;
      setSortBy(chosen);
    }
  }, []);
  useEffect(() => {
    if (!isReady) return;
    // Read the URL after hydration so the first client render matches the static HTML.
    const params = new URLSearchParams(window.location.search);
    const sort = params.get("sort");
    // One hydration pass synchronizes static HTML with external URL state.
    const edited = editedRef.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!edited.search) setSearch(params.get("q") ?? "");
    if (!edited.sort) setSortBy(sort === "title" || sort === "creator" || sort === "recent" ? sort : "relevance");
    // The mode belongs to the printers: once a visitor has chosen their own, the link's mode no longer applies.
    if (!edited.printers) {
      const shared = [...new Set((params.get("printers") ?? "").split(","))]
        .filter((value): value is PrinterKey => printerKeys.includes(value as PrinterKey));
      setSelectedPrinters(shared);
      setMatchMode(shared.length > 1 && params.get("match") === "any" ? "any" : "all");
    }
    // Compare later changes with the real URL, so an early edit that empties it still updates it.
    lastQueryStringRef.current = params.toString();
    setQueryLoaded(true);
  }, [isReady]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const resultsRef = useRef<HTMLElement | null>(null);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const printerChooserRef = useRef<HTMLButtonElement | null>(null);
  const searchIndex = useMemo(() => buildModSearchIndex(mods), [mods]);
  const searchResult = useMemo(
    () => {
      const count = (groups: ReturnType<typeof searchModGroups>) => groups.listed.length + groups.revisionUnspecified.length;
      const strict = searchModGroups(searchIndex, search, sortBy, selectedPrinters, false, matchMode);
      const groups = count(strict) ? strict
        : searchModGroups(searchIndex, search, sortBy, selectedPrinters, true, matchMode);
      return { ...groups, total: count(groups), approximate: !count(strict) && count(groups) > 0 };
    },
    [searchIndex, search, sortBy, selectedPrinters, matchMode],
  );
  const { listed, revisionUnspecified, total } = searchResult;
  // The one description of the current view, for both the address bar and Copy link. Defaults are left out.
  const viewQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (selectedPrinters.length) params.set("printers", selectedPrinters.join(","));
    if (matchMode === "any") params.set("match", matchMode);
    if (sortBy !== "relevance") params.set("sort", sortBy);
    return params.toString();
  }, [search, selectedPrinters, matchMode, sortBy]);
  // Paging fills the listed group first, then the unspecified group.
  const visibleListed = listed.slice(0, visibleCount);
  const visibleUnspecified = revisionUnspecified.slice(0, Math.max(0, visibleCount - listed.length));
  const shownCount = visibleListed.length + visibleUnspecified.length;
  const hasMore = visibleCount < total;
  const loadMore = () => {
    pendingFocusIndexRef.current = shownCount;
    setVisibleCount((count) => Math.min(count + PAGE_SIZE, total));
  };

  useEffect(() => {
    const targetIndex = pendingFocusIndexRef.current;
    if (targetIndex === null || shownCount <= targetIndex) return;
    pendingFocusIndexRef.current = null;
    resultsRef.current?.querySelectorAll<HTMLElement>("article h3")[targetIndex]?.focus();
  }, [shownCount]);

  const handleSearchChange = (value: string) => {
    editedRef.current.search = true;
    pendingFocusIndexRef.current = null;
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
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };

  const handleSortChange = (value: SortOption) => {
    editedRef.current.sort = true;
    pendingFocusIndexRef.current = null;
    setSortBy(value);
    setVisibleCount(PAGE_SIZE);
  };

  const clearFilters = () => {
    editedRef.current = { search: true, printers: true, sort: true };
    pendingFocusIndexRef.current = null;
    setSearch("");
    setSelectedPrinters([]);
    setMatchMode("all");
    setSortBy("relevance");
    setVisibleCount(PAGE_SIZE);
    searchInputRef.current?.focus();
  };

  const handleClearSearch = () => {
    editedRef.current.search = true;
    pendingFocusIndexRef.current = null;
    setSearch("");
    setVisibleCount(PAGE_SIZE);
    searchInputRef.current?.focus();
  };

  const handleRemovePrinters = () => {
    editedRef.current.printers = true;
    pendingFocusIndexRef.current = null;
    setSelectedPrinters([]);
    setMatchMode("all");
    setVisibleCount(PAGE_SIZE);
    printerChooserRef.current?.focus();
  };

  const handleTogglePrinter = (printer: PrinterKey) => {
    editedRef.current.printers = true;
    pendingFocusIndexRef.current = null;
    const next = selectedPrinters.includes(printer)
      ? selectedPrinters.filter((item) => item !== printer)
      : [...selectedPrinters, printer];
    setSelectedPrinters(next);
    if (next.length < 2) setMatchMode("all");
    setVisibleCount(PAGE_SIZE);
  };

  const handleMatchModeChange = (mode: PrinterMode) => {
    pendingFocusIndexRef.current = null;
    setMatchMode(mode);
    setVisibleCount(PAGE_SIZE);
  };

  const handleAcceptPrinter = (printer: PrinterKey, remainingSearch: string) => {
    handleSearchChange(remainingSearch);
    if (!selectedPrinters.includes(printer)) handleTogglePrinter(printer);
  };

  useEffect(() => {
    if (!isReady || !queryLoaded) return;
    if (viewQuery === lastQueryStringRef.current) return;
    lastQueryStringRef.current = viewQuery;

    const queryObject = Object.fromEntries(new URLSearchParams(viewQuery));
    replace(
      {
        pathname,
        query: queryObject,
      },
      undefined,
      { shallow: true, scroll: false },
    );
  }, [isReady, queryLoaded, pathname, replace, viewQuery]);

  const formattedUpdate = lastUpdated
    ? new Date(lastUpdated).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : undefined;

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
      <a href="#results" className="skip-link" onClick={() => resultsRef.current?.focus()}>
        Skip to results
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <Image src="favicon.svg" alt="" width={40} height={40} priority />
          <div>
            <h1>Voron Mod Hub</h1>
            <p>Unofficial index of the VoronUsers catalog</p>
          </div>
          <a
            href="https://github.com/cdracars/voron-mod-hub"
            target="_blank"
            rel="noreferrer"
            aria-label="View Voron Mod Hub source on GitHub"
          >
            <svg viewBox="0 0 16 16" width="24" height="24" fill="currentColor" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
          </a>
        </div>
      </header>
      <main className="page">
        <FilterPanel
          search={search}
          onSearchChange={handleSearchChange}
          activePrinters={selectedPrinters}
          onTogglePrinter={handleTogglePrinter}
          onAcceptPrinter={handleAcceptPrinter}
          matchMode={matchMode}
          onMatchModeChange={handleMatchModeChange}
          onClearFilters={clearFilters}
          sortBy={sortBy}
          onSortChange={handleSortChange}
          totalMods={mods.length}
          filteredMods={total}
          searchInputRef={searchInputRef}
          sortRef={sortRef}
          printerChooserRef={printerChooserRef}
          // Until a shared URL has been restored, the view is only part of what the visitor asked for.
          copyLink={<CopyLink key={viewQuery} query={viewQuery} disabled={!queryLoaded} />}
        />

        <section id="results" ref={resultsRef} tabIndex={-1} aria-labelledby="results-heading" className="results-section">
          <h2 id="results-heading" className="sr-only">Results</h2>
          {searchResult.approximate ? (
            <p role="status" className="close-matches">Showing close spelling matches for “{search}”.</p>
          ) : null}
          <ModGrid
            mods={visibleListed}
            revisionUnspecified={visibleUnspecified}
            search={search}
            activePrinterNames={selectedPrinters.map(printerDisplayName)}
            matchMode={matchMode}
            onClearSearch={handleClearSearch}
            onRemovePrinters={handleRemovePrinters}
          />

          {total > 0 ? (
            <div className="paging">
              <p role="status" aria-live="polite" aria-atomic="true">
                Showing {shownCount} of {total} matching mods
              </p>
              {hasMore ? (
                <button type="button" onClick={loadMore} className="button">
                  Load more
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
        <section aria-labelledby="catalog-notes-heading" className="catalog-notes">
          <h2 id="catalog-notes-heading">About the catalog and compatibility</h2>
          <p>
            Mod listings come from the community-maintained VoronUsers catalog and are refreshed automatically. Use the
            printer filters to narrow the list, then open a mod’s original page for its requirements, revisions, and
            installation notes.
          </p>
          <p>
            “Listed for” repeats the printer names in the source catalog. It is a browsing aid, not a fit guarantee for your exact printer build. Check the creator’s
            notes and current source listing before printing or installing a mod. Voron Mod Hub is an independent project,
            not an official Voron Design product.
          </p>
          {formattedUpdate ? <p>Catalog refreshed {formattedUpdate}</p> : null}
        </section>
      </main>
      {showScrollTop ? (
        <button type="button" onClick={scrollToTop} aria-label="Scroll back to top" className="button scroll-top">
          <span aria-hidden="true">↑</span> Top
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
