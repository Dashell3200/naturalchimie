/** Dates as the player reads them. An instant is shown in the browser's own time zone. */
const inFrench = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("fr-FR", options);
  return (instant: string) => format.format(new Date(instant));
};
export const longTime = inFrench({ dateStyle: "medium", timeStyle: "short" });
export const shortTime = inFrench({ dateStyle: "short", timeStyle: "short" });
export const hourOf = inFrench({ hour: "2-digit", minute: "2-digit" });
export const dateOf = inFrench({});

/** A day of the game, like "2026-12-22", is the same for everyone: it is read in UTC, whatever the browser's time zone. */
export const formatDay = inFrench({ timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
export const formatFullDay = inFrench({ timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const formatDate = inFrench({ timeZone: "UTC", dateStyle: "long" });
