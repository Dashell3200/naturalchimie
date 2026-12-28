/** Rules of the forums and the newspaper, shared by the browser and the server. */

// Values from Data.hx and texts.xml in the archive.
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

/** Writing colors given by recipes, in the archive's order. */
export const INKS = [
  { name: "blue", color: "#7fc4ee" }, { name: "red", color: "#ff8370" }, { name: "orange", color: "#ffa94d" }, { name: "green", color: "#a5d65a" },
  { name: "purple", color: "#cda2f2" }, { name: "grey", color: "#b8b8bd" }, { name: "whiteGold", color: "#fbf0b8" }, { name: "pink", color: "#ffa9cf" },
] as const;

/** Smileys available to everyone, from goals.xml. */
export const FREE_SMILEYS = [
  "pyram", "psmile", "phey", "peek", "pcute", "pmmm", "pmad", "pmouof", "psleep",
  "pycool", "pydoubt", "py8d", "pylang", "pyshame", "pywink", "pyrules", "pyque", "pyaf", "kubor", "pa", "xp", "help",
] as const;
/** The four smileys given by the Pin's Chouettex édition Collector. */
export const PIN_SMILEYS = ["cclass", "cmmm", "cnaz", "cok"] as const;
/** A Chouette timbre pasted into a message leaves the inventory. */
export const STAMP = "cstamp";
/** Beyond this, a message looks like flood. */
export const MAX_SMILEYS = 15;

/** All the smileys. Their original images are in client/public/smileys, under the same name. The others come from recipes. */
export const SMILEYS = [
  ...FREE_SMILEYS, ...PIN_SMILEYS, STAMP,
  "happy", "snonono", "ssad", "ssmile", "sdoc", "plove", "pchamp", "pevil", "pygold", "poum",
  "ccute", "csmile", "carg", "cwhat", "cninja", "guSmall", "apSmall", "jzSmall", "gmSmall", "skSmall",
  "gu", "ap", "jz", "gm", "sk",
  "pkm", "pko", "pky", "xmcool", "xmhu", "xmyeah",
] as const;
export type SmileyId = (typeof SMILEYS)[number];
const SHORTCUTS: Record<string, string> = { ":)": "psmile", ":(": "pmad", ";)": "pywink" };
const WRITTEN = new RegExp(`(:(?:${SMILEYS.join("|")}):|:\\)|:\\(|;\\))`);
/** Splits a text: the odd-ranked pieces are smiley names, written « :nom: », « :) », « :( » or « ;) ». */
export const splitSmileys = (text: string) => text.split(WRITTEN).map((part, i) => (i % 2 ? SHORTCUTS[part] ?? part.slice(1, -1) : part));
