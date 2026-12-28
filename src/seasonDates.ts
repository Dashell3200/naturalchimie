/** When each feast takes place, for the calendar and for the texts that announce it. */

/** Dates choisies pour ce remake. L'archive donne seulement la fin de Noël, le 4 janvier. */
export const SEASON_DATES = { halow: { from: "10-25", to: "11-07" }, xmas: { from: "12-01", to: "01-04" } };

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** "12-01" gives « 1er décembre ». */
const inWords = (date: string) => {
  const [month, day] = date.split("-").map(Number);
  return `${day === 1 ? "1er" : day} ${MONTHS[month - 1]}`;
};
export const lastDayOf = (id: keyof typeof SEASON_DATES) => inWords(SEASON_DATES[id].to);
export const periodOf = (id: keyof typeof SEASON_DATES) => `du ${inWords(SEASON_DATES[id].from)} au ${lastDayOf(id)}`;
