/** Class race calendar: three weeks of race, then one of truce. */
import type { RaceTime } from "@naturalchimie/common/contract.ts";
import { dayFromNumber, dayNumber, HOUR_MS, parisDay, parisInstant } from "../../core/calendar.ts";

const PAUSE_DAYS = 7;
const RACE_DAYS = 21;
const CYCLE_DAYS = PAUSE_DAYS + RACE_DAYS;
/** End of a race of the original game, according to a class's history: the rhythm has not changed since. */
const ORIGINAL_END = dayNumber("2022-01-22");
/** Everything switches over at half past midnight, Paris time. */
const SWITCH_HOURS = 0.5;

/** Last day to have reached half past midnight. */
const switchedDay = (date: Date) => dayNumber(parisDay(new Date(date.getTime() - SWITCH_HOURS * HOUR_MS)));
const switchOn = (day: number) => parisInstant(dayFromNumber(day), SWITCH_HOURS);

/** Start of a race. */
export const raceStart = (season: number) => switchOn(ORIGINAL_END + (season - 1) * CYCLE_DAYS + PAUSE_DAYS);

/** End of a race, at the start of the truce. */
export const raceEnd = (season: number) => switchOn(ORIGINAL_END + season * CYCLE_DAYS);

export function raceAt(date = new Date()): RaceTime {
  const days = switchedDay(date) - ORIGINAL_END;
  const cycle = Math.floor(days / CYCLE_DAYS);
  const running = days - cycle * CYCLE_DAYS >= PAUSE_DAYS;
  const next = ORIGINAL_END + cycle * CYCLE_DAYS + (running ? CYCLE_DAYS : PAUSE_DAYS);
  return { season: running ? cycle + 1 : cycle, running, until: dayFromNumber(next) };
}
