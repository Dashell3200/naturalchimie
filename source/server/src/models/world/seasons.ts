import { SEASON_DATES } from "@naturalchimie/common/seasonDates.ts";
import { readData } from "./items.ts";
import { openPlaces, type Place, type PlayChanges } from "./places.ts";
import { forcedSeason } from "../../core/config.ts";
import { parisDay } from "../../core/calendar.ts";
import { seeded, pick } from "../../core/random.ts";

type Season = { id: string; mods: { school: string | null; place: string | null; play: PlayChanges }[] };
const seasons = readData<Season[]>("seasons");

/** Does this day, such as « 2026-12-22 », fall within the festival? Christmas runs from one year into the next. */
const isIn = ({ from, to }: { from: string; to: string }, day: string) => (from <= to ? day >= from && day <= to : day >= from || day <= to);
/** Festival currently on in Paris, or null. The SEASON variable can force one. */
export function currentSeason(now = new Date()): string | null {
  const forced = forcedSeason();
  if (forced) return forced;
  const day = parisDay(now).slice(5);
  return Object.entries(SEASON_DATES).find(([, dates]) => isIn(dates, day))?.[0] ?? null;
}

/** Place where the Poum imps hide their Christmas baubles: it changes every day. */
const DAILY_PLACE = "dayRand";
const hidingPlaces = openPlaces.filter((p) => p.event === 1 || p.event === 2);
export const christmasBallPlace = (day = parisDay()) => pick(hidingPlaces, seeded(`balls:${day}`)).id;

/** What the ongoing festival changes in plays in this place. */
export const seasonChanges = (place: Place): PlayChanges[] =>
  (seasons.find((s) => s.id === currentSeason())?.mods ?? [])
    .filter((m) => (m.place ? (m.place === DAILY_PLACE ? christmasBallPlace() : m.place) === place.id : m.school === place.school))
    .map((m) => m.play);
