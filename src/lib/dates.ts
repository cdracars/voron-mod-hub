// Pages are pre-rendered on the build host and re-rendered in the visitor's browser, so both
// must format a date the same way: a fixed locale and UTC, never the runtime's defaults.
const day = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const moment = new Intl.DateTimeFormat("en-US", {
  year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  timeZone: "UTC", timeZoneName: "short",
});

function formatDate(iso: string, formatter: Intl.DateTimeFormat): string | undefined {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? undefined : formatter.format(date);
}

export const formatDay = (iso: string) => formatDate(iso, day);
export const formatMoment = (iso: string) => formatDate(iso, moment);
