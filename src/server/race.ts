/** Calendrier de la lutte des classes : trois semaines de lutte, puis une de trêve. */
import { dayFromNumber, dayNumber, HOUR_MS, parisDay, parisInstant } from "./calendar.ts";

const PAUSE_DAYS = 7;
const RACE_DAYS = 21;
const CYCLE_DAYS = PAUSE_DAYS + RACE_DAYS;
/** Fin d'une lutte du jeu d'origine, d'après l'historique d'une classe : le rythme n'a pas changé depuis. */
const ORIGINAL_END = dayNumber("2022-01-22");
/** Tout bascule à minuit et demi, heure de Paris. */
const SWITCH_HOURS = 0.5;

/** Dernier jour à avoir atteint minuit et demi. */
const switchedDay = (date: Date) => dayNumber(parisDay(new Date(date.getTime() - SWITCH_HOURS * HOUR_MS)));
const switchOn = (day: number) => parisInstant(dayFromNumber(day), SWITCH_HOURS);

/** Début d'une lutte. */
export const raceStart = (season: number) => switchOn(ORIGINAL_END + (season - 1) * CYCLE_DAYS + PAUSE_DAYS);

/** Fin d'une lutte, au début de la trêve. */
export const raceEnd = (season: number) => switchOn(ORIGINAL_END + season * CYCLE_DAYS);

export type RaceTime = {
  /** Numéro de la lutte en cours, ou de celle qui vient de finir. */
  season: number;
  running: boolean;
  /** Jour de la prochaine bascule, à 0 h 30. */
  until: string;
};

export function raceAt(date = new Date()): RaceTime {
  const days = switchedDay(date) - ORIGINAL_END;
  const cycle = Math.floor(days / CYCLE_DAYS);
  const running = days - cycle * CYCLE_DAYS >= PAUSE_DAYS;
  const next = ORIGINAL_END + cycle * CYCLE_DAYS + (running ? CYCLE_DAYS : PAUSE_DAYS);
  return { season: running ? cycle + 1 : cycle, running, until: dayFromNumber(next) };
}
