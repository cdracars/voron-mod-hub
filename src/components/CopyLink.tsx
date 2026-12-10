import { useState } from "react";

interface CopyLinkProps {
  /** The view's query string, with defaults already left out. */
  query: string;
  disabled: boolean;
}

// Key this by the query, so a confirmation never outlives the view it copied.
export function CopyLink({ query, disabled }: CopyLinkProps) {
  const [copy, setCopy] = useState<{ link: string; copied: boolean } | null>(null);

  const copyLink = async () => {
    // Built from the address bar's path, which carries the deployment subpath, but not from its query,
    // which can still be waiting on the router.
    const { origin, pathname } = window.location;
    const link = `${origin}${pathname}${query ? `?${query}` : ""}`;
    // Emptying the live region first lets a repeat copy be announced again.
    setCopy(null);
    try {
      await navigator.clipboard.writeText(link);
      setCopy({ link, copied: true });
    } catch {
      setCopy({ link, copied: false });
    }
  };

  return (
    <>
      <button type="button" className="button copy-link" disabled={disabled} onClick={copyLink}>
        Copy link
      </button>
      <div className="copy-result">
        <p role="status" aria-live="polite" aria-atomic="true">
          {copy ? (copy.copied ? "Link copied" : "Couldn’t copy the link. Copy it from the box below.") : null}
        </p>
        {copy && !copy.copied ? (
          <input
            type="text"
            readOnly
            aria-label="Link to this view"
            value={copy.link}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
          />
        ) : null}
      </div>
    </>
  );
}
