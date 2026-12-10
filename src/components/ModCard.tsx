import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/router";
import { useId } from "react";

import type { Mod } from "@/lib/types";

// The source's own spelling stays visible; the alias only explains it.
const LABEL_ALIASES: Record<string, string> = { VSW: "Switchwire", VT: "Trident" };

interface ModCardProps {
  mod: Mod;
}

export function ModCard({ mod }: ModCardProps) {
  const { basePath } = useRouter();
  const listedForId = useId();
  const lastChanged = mod.lastChanged
    ? new Date(mod.lastChanged).toLocaleDateString(undefined, { dateStyle: "medium" })
    : undefined;
  const resolvedImage =
    mod.image && !mod.image.startsWith("http") ? `${basePath}${mod.image}` : mod.image;

  return (
    <article className="group flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-sm transition hover:-translate-y-1 hover:border-emerald-700 hover:shadow-lg">
        <div className="flex flex-col gap-3 p-5">
          <Link
            href={mod.link}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${mod.title} on GitHub`}
            className="relative -mx-1 -mt-1 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            {resolvedImage ? (
              <Image
                src={resolvedImage}
                alt={`${mod.title} preview`}
                width={640}
                height={320}
                className="h-40 w-full object-cover transition duration-200 group-hover:scale-[1.02]"
                unoptimized
                loading="lazy"
              />
            ) : (
              <div className="flex h-40 w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-800 via-zinc-700 to-zinc-900 text-zinc-400">
                <svg
                  aria-hidden
                  viewBox="0 0 24 24"
                  className="h-8 w-8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 7h3l2-3h8l2 3h3v12H3z" />
                  <circle cx="12" cy="13" r="3" />
                </svg>
                <span className="text-xs font-medium uppercase tracking-wide">No preview</span>
              </div>
            )}
          </Link>
          <div>
            {mod.catalogSection && mod.catalogSection !== "current" ? (
              <p className="mb-2 text-xs text-amber-300">{mod.catalogSection === "legacy" ? "Legacy printer mod" : "Orphaned mod"}</p>
            ) : null}
            {mod.authorSlug ? (
              <a
                href={`https://github.com/${mod.authorSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs uppercase tracking-wide text-emerald-300 underline-offset-2 hover:text-emerald-200 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
              >
                {mod.creator}
              </a>
            ) : (
              <p className="text-xs uppercase tracking-wide text-zinc-400">
                {mod.creator}
              </p>
            )}
            <h3 className="mt-1 text-xl font-semibold text-white">
              <Link
                href={mod.link}
                target="_blank"
                rel="noopener noreferrer"
                className="transition hover:text-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
              >
                {mod.title}
              </Link>
            </h3>
            {lastChanged ? (
              <p className="text-xs text-zinc-400">Updated {lastChanged}</p>
            ) : null}
          </div>
          <p className="text-sm leading-relaxed text-zinc-300">
            {mod.description}
          </p>
          {mod.readmeUrl ? (
            <div>
              <a
                href={mod.readmeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-full border border-zinc-600 min-h-11 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-emerald-300 transition hover:border-emerald-400 hover:text-emerald-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
              >
                Read README
                <span aria-hidden>↗</span>
              </a>
            </div>
          ) : null}
        </div>

        <div className="mt-2 flex flex-col gap-4 border-t border-zinc-800 p-5 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span id={listedForId} className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Listed for
            </span>
            {mod.printerLabels?.length ? (
              <ul role="list" aria-labelledby={listedForId} className="flex flex-wrap gap-2">
                {mod.printerLabels.map((label) => (
                  <li key={label} className="rounded-full bg-zinc-800 px-3 py-1 text-xs font-semibold text-zinc-100">
                    {LABEL_ALIASES[label] ? `${label} (${LABEL_ALIASES[label]})` : label}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-xs text-zinc-300">No printer named in the source catalog</span>
            )}
          </div>

          <Link
            href={mod.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 min-h-11 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
          >
            Open repository
            <span aria-hidden>↗</span>
          </Link>
        </div>
    </article>
  );
}
