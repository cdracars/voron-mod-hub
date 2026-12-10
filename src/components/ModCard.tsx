import Image from "next/image";
import { useRouter } from "next/router";
import { useId, useState } from "react";

import type { Mod } from "@/lib/types";

// The source's own spelling stays visible; the alias only explains it.
const LABEL_ALIASES: Record<string, string> = { VSW: "Switchwire", VT: "Trident" };

type PrimarySource =
  | { status: "readme"; href: string; label: "Open README" }
  | { status: "folder"; href: string; label: "Open mod folder" }
  | { status: "unavailable" };

function resolvePrimarySource(mod: Mod): PrimarySource {
  if (mod.sourceStatus === "unavailable") {
    return { status: "unavailable" };
  }
  if ((mod.sourceStatus === "readme" || !mod.sourceStatus) && mod.readmeUrl) {
    return { status: "readme", href: mod.readmeUrl, label: "Open README" };
  }
  if (mod.link) {
    return { status: "folder", href: mod.link, label: "Open mod folder" };
  }
  return { status: "unavailable" };
}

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
  const primarySource = resolvePrimarySource(mod);
  const [previewFailed, setPreviewFailed] = useState(false);

  return (
    <article className="mod-row">
      <div className="mod-copy">
        <h3 tabIndex={-1}>{mod.title}</h3>
        <p className="mod-byline">
          {mod.authorSlug ? (
            <a href={`https://github.com/${mod.authorSlug}`} target="_blank" rel="noopener noreferrer">
              {mod.creator}
            </a>
          ) : (
            <span>{mod.creator}</span>
          )}
          {lastChanged ? <span className="mod-meta">Updated {lastChanged}</span> : null}
          {mod.catalogSection && mod.catalogSection !== "current" ? (
            <span className="mod-section">
              {mod.catalogSection === "legacy" ? "Legacy printer mod" : "Orphaned mod"}
            </span>
          ) : null}
        </p>
        <p className="mod-description">{mod.description}</p>
      </div>

      {resolvedImage && !previewFailed ? (
        <div className="mod-thumb">
          <Image
            src={resolvedImage}
            alt={`${mod.title} preview`}
            width={224}
            height={224}
            unoptimized
            loading="lazy"
            onError={() => setPreviewFailed(true)}
          />
        </div>
      ) : null}

      <div className="mod-foot">
        <div className="mod-listed">
          <span id={listedForId}>Listed for</span>
          {mod.printerLabels?.length ? (
            <ul role="list" aria-labelledby={listedForId}>
              {mod.printerLabels.map((label) => (
                <li key={label}>{LABEL_ALIASES[label] ? `${label} (${LABEL_ALIASES[label]})` : label}</li>
              ))}
            </ul>
          ) : (
            <span>No printer named in the source catalog</span>
          )}
        </div>

        {primarySource.status === "unavailable" ? (
          <p className="mod-unavailable">
            <strong>Source unavailable</strong>
            <span>Original files are no longer in VoronUsers.</span>
          </p>
        ) : (
          <a className="button source-action" href={primarySource.href} target="_blank" rel="noopener noreferrer">
            {primarySource.label}
            <span className="sr-only"> for {mod.title}</span>
            <span aria-hidden="true">↗</span>
          </a>
        )}
      </div>
    </article>
  );
}
