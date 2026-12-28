/** The four schools and the Guild, which serves as a school for those who have none. */
export const SCHOOLS = { gu: "Guilde", ap: "Audepint", jz: "Jeezara", gm: "Gemini", sk: "Shang-Kah" };
export type School = keyof typeof SCHOOLS;

/** « de la Guilde », « d'Audepint », « de Jeezara »… */
export const ofSchool = (id: School) => (id === "gu" ? "de la Guilde" : id === "ap" ? "d'Audepint" : `de ${SCHOOLS[id]}`);

/** Reputation ranks, from the worst (-3) to the best (5). */
export const LOWEST_RANK = -3;
export const RANK_NAMES = ["Paria", "Ignoré", "Condescendant", "Neutre", "Bien disposé", "On se rappelle", "A bras ouverts", "Chouchou", "Pistonné"];

/** Share of reputation lost when leaving one's school, according to the game's help. */
export const LEAVING_LOSS = 0.15;
