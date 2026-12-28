/**
 * The kingdom's clock. Everything is stored and computed in UTC; the game lives on Paris time, so its offset,
 * in minutes, is applied last. The offset depends on the date: 60 in winter, 120 in summer.
 * A day is written like "2026-12-22". Days come from here, never from SQL, so that a request sees a single clock.
 */
const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

const offsetFormat = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Paris", timeZoneName: "longOffset" });
/** Minutes that Paris is ahead of UTC at this instant. */
export function parisOffset(instant: Date): number {
  const name = offsetFormat.formatToParts(instant).find((part) => part.type === "timeZoneName")!.value; // like "GMT+02:00"
  const [, hours, minutes] = /^GMT\+(\d\d):(\d\d)$/.exec(name)!;
  return Number(hours) * 60 + Number(minutes);
}
/** A date whose UTC fields read as Paris clocks do. Only good for display. */
const onParisClocks = (instant: Date) => new Date(instant.getTime() + parisOffset(instant) * MINUTE_MS);

const momentFormat = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", dateStyle: "long", timeStyle: "short" });
export const parisDay = (instant = new Date()): string => onParisClocks(instant).toISOString().slice(0, 10);
export const parisHour = (instant = new Date()): number => onParisClocks(instant).getUTCHours();
/** A moment as players read it, like "22 décembre 2026 à 14:05". */
export const formatMoment = (instant: Date): string => momentFormat.format(onParisClocks(instant));

/** Days since 1970, to count between two of them. */
export const dayNumber = (day: string): number => Date.parse(day) / DAY_MS;
export const dayFromNumber = (number: number): string => new Date(number * DAY_MS).toISOString().slice(0, 10);
export const addDays = (day: string, days: number): string => dayFromNumber(dayNumber(day) + days);

/** The instant when Paris clocks show `hours` on this day. Past 24, it falls on the next one. */
export function parisInstant(day: string, hours = 0): Date {
  const clocks = Date.parse(day) + hours * HOUR_MS;
  const guess = new Date(clocks - parisOffset(new Date(clocks)) * MINUTE_MS);
  // Close to a clock change, the offset at the guess is the right one.
  return new Date(clocks - parisOffset(guess) * MINUTE_MS);
}
