/** Class rules that the pages remind players of. */

/** Rights of class members, with the names from the original site, for server messages. The pages take theirs from the translations. */
export const RIGHTS = {
  delegate: { name: "Délégué" },
  scribe: { name: "Scribe" },
  hunter: { name: "Chasseur de têtes" },
  tactician: { name: "Tacticien" },
  researcher: { name: "Chercheur" },
  treasurer: { name: "Trésorier" },
};
export type Right = keyof typeof RIGHTS;
export const ALL_RIGHTS = Object.keys(RIGHTS) as Right[];
/** The delegate has all rights. */
export const hasRight = (rights: Right[], right: Right) => rights.includes("delegate") || rights.includes(right);

// Values from Data.hx in the archive.
export const CREATION_COST = 1500;
export const APPLICATION_COST = 400;
export const CREATION_GRADE = 3;
export const APPLICATION_GRADE = 2;
export const MIN_MEMBERS = 5;
export const MAX_MEMBERS = 20;
export const MAX_DELEGATES = 2;
export const MIN_CLASS_NAME = 5;
export const MAX_CLASS_NAME = 12;
/** No space, hyphen or apostrophe at the start or end. */
export const CLASS_NAME = new RegExp(`^[A-Za-z0-9À-ÖØ-öø-ÿ][A-Za-z0-9À-ÖØ-öø-ÿ' -]{${MIN_CLASS_NAME - 2},${MAX_CLASS_NAME - 2}}[A-Za-z0-9À-ÖØ-öø-ÿ]$`);
/** A brand new class can recruit even during the class race. */
export const NEW_CLASS_HOURS = 48;
/** Delay before getting a class again, for anyone who leaves during the race. */
export const LEAVING_DELAY_DAYS = 7;
/** Length of the reward rows, from the first school to the last. */
export const STEPS_BY_SCHOOL_RANK = [14, 9, 5, 2];
export const MAX_PRESENTATION = 2000;
