/** Règles des forums et du journal, partagées par le navigateur et le serveur. */

// Valeurs de Data.hx et de texts.xml dans l'archive.
export const ARTICLE_RUBRICS = ["Infos alchimiques", "Technique de jeu", "People et ragots", "Un peu d'histoire", "Article de fond", "Faits divers", "Le saviez-vous ?", "Sciences et vie"];
export const REFUSALS = ["Autre...", "Orthographe / Grammaire", "Mise en page illisible", "Hors charte", "Incompréhensible", "Abus de smileys"];
export const MAX_SUBMITTED = 3;
export const MAX_ARTICLE = 2000;
export const MAX_ARTICLE_TITLE = 40;
export const MAX_AD = 140;
export const AD_PRICES: { days: number; gold: number }[] = [{ days: 1, gold: 700 }, { days: 2, gold: 1400 }, { days: 3, gold: 1800 }, { days: 6, gold: 2700 }];
export const adPrice = (days: number) => AD_PRICES.find((p) => p.days === days)?.gold;

export const MAX_POST = 4000;
export const MAX_TOPIC_TITLE = 80;
export const MAX_MESSAGE = 4000;
export const MAX_SUBJECT = 80;
export const MAX_REASON = 300;
export const MAX_DEDICATION = 140;

/** Couleurs d'écriture données par les recettes, dans l'ordre de l'archive. */
export const INKS = [
  { name: "bleu", color: "#7fc4ee" }, { name: "rouge", color: "#ff8370" }, { name: "orange", color: "#ffa94d" }, { name: "vert", color: "#a5d65a" },
  { name: "violet", color: "#cda2f2" }, { name: "gris", color: "#b8b8bd" }, { name: "or blanc", color: "#fbf0b8" }, { name: "rose", color: "#ffa9cf" },
];

/** Smileys des recettes. Leurs images d'origine sont dans public/smileys, sous le même nom. */
export const SMILEYS: Record<string, string> = {
  happy: "Skat content",
  snonono: "Skat pas d'accord",
  ssad: "Skat triste",
  ssmile: "Skat souriant",
  sdoc: "Skat à lunettes",
  plove: "Pyram amoureux",
  pchamp: "Pyram champion",
  pevil: "Pyram méchant",
  pygold: "Pyrite en or",
  poum: "POUM",
  ccute: "Catz mignon",
  csmile: "Catz souriant",
  carg: "Catz pas content",
  cwhat: "Catz surpris",
  cninja: "Catz ninja",
  guSmall: "Guilde",
  apSmall: "Audepint",
  jzSmall: "Jeezara",
  gmSmall: "Gemini",
  skSmall: "Shang-Kah",
  gu: "Grande Guilde",
  ap: "Grand Audepint",
  jz: "Grand Jeezara",
  gm: "Grand Gemini",
  sk: "Grand Shang-Kah",
  pkm: "Courge orange",
  pko: "Courge verte",
  pky: "Courge blanche",
  xmcool: "Boule de neige cool",
  xmhu: "Boule de neige étonnée",
  xmyeah: "Boule de neige en fête",
};
/** Coupe un texte : les morceaux de rang impair sont des noms de smileys, écrits « :nom: ». */
export const splitSmileys = (text: string) => text.split(new RegExp(`:(${Object.keys(SMILEYS).join("|")}):`));
