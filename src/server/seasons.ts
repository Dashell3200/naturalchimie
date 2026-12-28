import { readData } from "./items.ts";
import { openPlaces, type Place, type PlayChanges } from "./places.ts";
import { forcedSeason } from "./config.ts";
import { parisDay } from "./calendar.ts";
import { seeded } from "./seeded.ts";

type Season = { id: string; name: string; mods: { school: string | null; place: string | null; play: PlayChanges }[] };
const seasons = readData<Season[]>("seasons");

/** Dates choisies pour ce remake. L'archive donne seulement la fin de Noël, le 4 janvier. */
const DATES: Record<string, { from: string; to: string }> = { halow: { from: "10-25", to: "11-07" }, xmas: { from: "12-01", to: "01-04" } };

/** Ce jour, comme « 2026-12-22 », tombe-t-il dans la fête ? Noël passe d'une année à l'autre. */
const isIn = ({ from, to }: { from: string; to: string }, day: string) => (from <= to ? day >= from && day <= to : day >= from || day <= to);
/** Fête en cours à Paris, ou null. La variable SEASON permet d'en forcer une. */
export function currentSeason(now = new Date()): string | null {
  const forced = forcedSeason();
  if (forced) return forced;
  const day = parisDay(now).slice(5);
  return Object.keys(DATES).find((id) => isIn(DATES[id], day)) ?? null;
}

/** Lieu où les Poum lutins cachent leurs boules de Noël : il change chaque jour. */
const DAILY_PLACE = "dayRand";
const hidingPlaces = openPlaces.filter((p) => p.event === 1 || p.event === 2);
export const christmasBallPlace = (day = parisDay()) => hidingPlaces[seeded(`balls:${day}`).next(hidingPlaces.length)].id;

/** Ce que la fête en cours change aux parties jouées dans ce lieu. */
export const seasonChanges = (place: Place): PlayChanges[] =>
  (seasons.find((s) => s.id === currentSeason())?.mods ?? [])
    .filter((m) => (m.place ? (m.place === DAILY_PLACE ? christmasBallPlace() : m.place) === place.id : m.school === place.school))
    .map((m) => m.play);
