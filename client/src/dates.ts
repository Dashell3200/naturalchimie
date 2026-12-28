import { language } from "./language.ts";

/** Dates as the player reads them. An instant is shown in the browser's own time zone. */
const inLanguage = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat(language.locale, options);
  return (instant: string) => format.format(new Date(instant));
};
export const longTime = inLanguage({ dateStyle: "medium", timeStyle: "short" });
export const shortTime = inLanguage({ dateStyle: "short", timeStyle: "short" });
export const hourOf = inLanguage({ hour: "2-digit", minute: "2-digit" });
export const dateOf = inLanguage({});

/** A day of the game, like "2026-12-22", is the same for everyone: it is read in UTC, whatever the browser's time zone. */
export const formatDay = inLanguage({ timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
export const formatFullDay = inLanguage({ timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const formatDate = inLanguage({ timeZone: "UTC", dateStyle: "long" });

const dayAndMonth = inLanguage({ timeZone: "UTC", day: "numeric", month: "long" });
/** A date without its year, like "12-01". French writes the first of the month as « 1er ». */
export const formatYearly = (date: string) => {
  const text = dayAndMonth(`2000-${date}`);
  return language.code === "fr" ? text.replace(/^1 /, "1er ") : text;
};

const weekday = inLanguage({ timeZone: "UTC", weekday: "long" });
/** The name of a day of the week, 0 for Monday. */
export const weekdayName = (index: number) => weekday(`2024-01-0${index + 1}`); // 1 January 2024 was a Monday
