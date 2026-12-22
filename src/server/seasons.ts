import { readData } from "./items.ts";
import type { Place, PlayChanges } from "./places.ts";

type Season = { id: string; name: string; mods: { school: string | null; place: string | null; play: PlayChanges }[] };
const seasons = readData<Season[]>("seasons");

/** Dates choisies pour ce remake : l'archive ne dit pas quand commençait la fête des Courgesprits. Noël attend une autre étape. */
const DATES: Record<string, { from: string; to: string }> = { halow: { from: "10-25", to: "11-07" } };

/** Fête en cours à Paris, ou null. La variable SEASON permet d'en forcer une. */
export function currentSeason(now = new Date()): string | null {
  if (process.env.SEASON) return process.env.SEASON;
  const day = now.toLocaleDateString("en-CA", { timeZone: "Europe/Paris" }).slice(5);
  return Object.keys(DATES).find((id) => day >= DATES[id].from && day <= DATES[id].to) ?? null;
}

/** Ce que la fête en cours change aux parties jouées dans ce lieu. */
export const seasonChanges = (place: Place): PlayChanges[] =>
  (seasons.find((s) => s.id === currentSeason())?.mods ?? [])
    .filter((m) => (m.place ? m.place === place.id : m.school === place.school))
    .map((m) => m.play);
