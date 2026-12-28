/** Règles des classes que les pages rappellent aux joueurs. */

/** Droits des membres d'une classe, avec les noms et les descriptions du site d'origine. */
export const RIGHTS = {
  delegate: { name: "Délégué", description: "responsable de la classe, peut tout faire" },
  scribe: { name: "Scribe", description: "peut modifier la présentation de la classe" },
  hunter: { name: "Chasseur de têtes", description: "peut gérer le recrutement" },
  tactician: { name: "Tacticien", description: "peut utiliser les actions spéciales et gérer les jokers" },
  researcher: { name: "Chercheur", description: "peut dépenser les points de savoir" },
  treasurer: { name: "Trésorier", description: "peut choisir et attribuer les récompenses" },
};
export type Right = keyof typeof RIGHTS;
export const ALL_RIGHTS = Object.keys(RIGHTS) as Right[];
/** Le délégué a tous les droits. */
export const hasRight = (rights: Right[], right: Right) => rights.includes("delegate") || rights.includes(right);

// Valeurs de Data.hx dans l'archive.
export const CREATION_COST = 1500;
export const APPLICATION_COST = 400;
export const CREATION_GRADE = 3;
export const APPLICATION_GRADE = 2;
export const MIN_MEMBERS = 5;
export const MAX_MEMBERS = 20;
export const MAX_DELEGATES = 2;
export const MIN_CLASS_NAME = 5;
export const MAX_CLASS_NAME = 12;
/** Ni espace, ni tiret, ni apostrophe au début ou à la fin. */
export const CLASS_NAME = new RegExp(`^[A-Za-z0-9À-ÖØ-öø-ÿ][A-Za-z0-9À-ÖØ-öø-ÿ' -]{${MIN_CLASS_NAME - 2},${MAX_CLASS_NAME - 2}}[A-Za-z0-9À-ÖØ-öø-ÿ]$`);
/** Une classe toute neuve peut recruter même pendant la lutte. */
export const NEW_CLASS_HOURS = 48;
/** Délai avant de retrouver une classe, pour qui part pendant la lutte. */
export const LEAVING_DELAY = { days: 7, text: "sept jours" };
/** Longueur des lignes de récompenses, de la première à la dernière école. */
export const STEPS_BY_SCHOOL_RANK = [14, 9, 5, 2];
export const MAX_PRESENTATION = 2000;
