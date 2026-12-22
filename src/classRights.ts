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
export const CLASS_NAME = /^[A-Za-z0-9À-ÖØ-öø-ÿ][A-Za-z0-9À-ÖØ-öø-ÿ' -]{3,10}[A-Za-z0-9À-ÖØ-öø-ÿ]$/;
export const MAX_PRESENTATION = 2000;
