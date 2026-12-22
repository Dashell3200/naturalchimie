/** Calendrier de la lutte des classes : trois semaines de lutte, puis une de trêve. */

const PAUSE_DAYS = 7;
const RACE_DAYS = 21;
const CYCLE_DAYS = PAUSE_DAYS + RACE_DAYS;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Fin d'une lutte du jeu d'origine, d'après l'historique d'une classe : le rythme n'a pas changé depuis. */
const ORIGINAL_END = Date.UTC(2022, 0, 22) / DAY_MS;
/** Tout bascule à minuit et demi, heure de Paris. */
const SWITCH_MS = 30 * 60 * 1000;

export const parisDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" });
/** Jour de Paris, comme « 2026-12-22 ». */
export const parisToday = () => parisDate.format(new Date());
/** Numéro du jour de Paris, compté depuis 1970. */
export const dayNumber = (date: Date) => Date.parse(parisDate.format(date)) / DAY_MS;
const parisDay = (date: Date) => dayNumber(new Date(date.getTime() - SWITCH_MS));

/** Instant où un jour de Paris atteint minuit et demi. */
function switchOn(day: number): Date {
  // Paris a une ou deux heures d'avance sur l'heure universelle : on garde celle qui tombe juste.
  const [first, second] = [2, 1].map((hours) => new Date(day * DAY_MS + SWITCH_MS - hours * 60 * 60 * 1000));
  return parisDay(first) === day ? first : second;
}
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
  const days = parisDay(date) - ORIGINAL_END;
  const cycle = Math.floor(days / CYCLE_DAYS);
  const running = days - cycle * CYCLE_DAYS >= PAUSE_DAYS;
  const next = ORIGINAL_END + cycle * CYCLE_DAYS + (running ? CYCLE_DAYS : PAUSE_DAYS);
  return { season: running ? cycle + 1 : cycle, running, until: new Date(next * DAY_MS).toISOString().slice(0, 10) };
}
