/** Les quatre écoles et la Guilde, qui tient lieu d'école à ceux qui n'en ont pas. */
export const SCHOOLS = { gu: "Guilde", ap: "Audepint", jz: "Jeezara", gm: "Gemini", sk: "Shang-Kah" };
export type School = keyof typeof SCHOOLS;

/** « de la Guilde », « d'Audepint », « de Jeezara »… */
export const ofSchool = (id: School) => (id === "gu" ? "de la Guilde" : id === "ap" ? "d'Audepint" : `de ${SCHOOLS[id]}`);
