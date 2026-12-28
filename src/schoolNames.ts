/** Les quatre écoles et la Guilde, qui tient lieu d'école à ceux qui n'en ont pas. */
export const SCHOOLS = { gu: "Guilde", ap: "Audepint", jz: "Jeezara", gm: "Gemini", sk: "Shang-Kah" };
export type School = keyof typeof SCHOOLS;

/** « de la Guilde », « d'Audepint », « de Jeezara »… */
export const ofSchool = (id: School) => (id === "gu" ? "de la Guilde" : id === "ap" ? "d'Audepint" : `de ${SCHOOLS[id]}`);

/** Rangs de réputation, du pire (-3) au meilleur (5). */
export const LOWEST_RANK = -3;
export const RANK_NAMES = ["Paria", "Ignoré", "Condescendant", "Neutre", "Bien disposé", "On se rappelle", "A bras ouverts", "Chouchou", "Pistonné"];

/** Part de réputation perdue en quittant son école, d'après l'aide du jeu. */
export const LEAVING_LOSS = 0.15;
