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

/** Couleurs d'écriture données par les recettes, dans l'ordre de l'archive. */
export const INKS = [
  { name: "bleu", color: "#7fc4ee" }, { name: "rouge", color: "#ff8370" }, { name: "orange", color: "#ffa94d" }, { name: "vert", color: "#a5d65a" },
  { name: "violet", color: "#cda2f2" }, { name: "gris", color: "#b8b8bd" }, { name: "or blanc", color: "#fbf0b8" }, { name: "rose", color: "#ffa9cf" },
];

/** Smileys des recettes. Les images d'origine sont perdues : chacun montre un dessin du jeu et une expression. */
export const SMILEYS: Record<string, { name: string; image?: string; school?: string; face?: string; big?: true }> = {
  happy: { name: "Skat content", image: "/objects/questobjpickskat.png", face: "😄" },
  snonono: { name: "Skat pas d'accord", image: "/objects/questobjpickskat.png", face: "🙅" },
  ssad: { name: "Skat triste", image: "/objects/questobjpickskat.png", face: "😢" },
  ssmile: { name: "Skat souriant", image: "/objects/questobjpickskat.png", face: "🙂" },
  sdoc: { name: "Skat à lunettes", image: "/objects/questobjpickskat.png", face: "🤓" },
  plove: { name: "Pyram amoureux", image: "/skin/pyram.gif", face: "😍" },
  pchamp: { name: "Pyram champion", image: "/skin/pyram.gif", face: "🏆" },
  pevil: { name: "Pyram méchant", image: "/skin/pyram.gif", face: "😈" },
  pygold: { name: "Pyrite en or", image: "/elements/11.png", face: "😎" },
  poum: { name: "POUM", face: "💥" },
  ccute: { name: "Catz mignon", image: "/objects/catz.png", face: "🥰" },
  csmile: { name: "Catz souriant", image: "/objects/catz.png", face: "🙂" },
  carg: { name: "Catz pas content", image: "/objects/catz.png", face: "😡" },
  cwhat: { name: "Catz surpris", image: "/objects/catz.png", face: "😮" },
  cninja: { name: "Catz ninja", image: "/objects/catz.png", face: "🥷" },
  guSmall: { name: "Guilde", school: "gu" },
  apSmall: { name: "Audepint", school: "ap" },
  jzSmall: { name: "Jeezara", school: "jz" },
  gmSmall: { name: "Gemini", school: "gm" },
  skSmall: { name: "Shang-Kah", school: "sk" },
  gu: { name: "Grande Guilde", school: "gu", big: true },
  ap: { name: "Grand Audepint", school: "ap", big: true },
  jz: { name: "Grand Jeezara", school: "jz", big: true },
  gm: { name: "Grand Gemini", school: "gm", big: true },
  sk: { name: "Grand Shang-Kah", school: "sk", big: true },
  pkm: { name: "Courge orange", image: "/objects/pumpkin0.png", face: "😋" },
  pko: { name: "Courge verte", image: "/objects/pumpkin1.png", face: "👌" },
  pky: { name: "Courge blanche", image: "/objects/pumpkin2.png", face: "🎉" },
  xmcool: { name: "Boule de neige cool", image: "/objects/snowball.png", face: "😎" },
  xmhu: { name: "Boule de neige étonnée", image: "/objects/snowball.png", face: "😮" },
  xmyeah: { name: "Boule de neige en fête", image: "/objects/snowball.png", face: "🎉" },
};
/** Coupe un texte : les morceaux de rang impair sont des noms de smileys, écrits « :nom: ». */
export const splitSmileys = (text: string) => text.split(new RegExp(`:(${Object.keys(SMILEYS).join("|")}):`));
