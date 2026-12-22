/** L'apparence d'un joueur est une liste de 27 nombres : 16 parties du dessin, puis 11 couleurs. */
export const SCHOOL = 2;
export const RANK = 3;

/** Nombre de choix de départ pour chaque partie (Data.DEFAULT_FACE). Les recettes donnent les autres. */
export const START_CHOICES = [6, 4, 0, 0, 4, 0, 0, 3, 3, 4, 4, 2, 2, 2, 0, 0, 8, 6, 5, 4, 4, 4, 27, 27, 27, 0, 27];

/** Vrai si un nouveau joueur a droit à cette apparence. */
export const isStartFace = (face: number[]) =>
  face.length === START_CHOICES.length && face.every((value, i) => Number.isInteger(value) && value >= 0 && value < Math.max(1, START_CHOICES[i]));

/** `figure` : le personnage entier, sans décor, comme sur la carte. */
export type Frame = "portrait" | "full" | "figure";
export const avatarUrl = (face: string, frame: Frame) => `/api/avatars/${frame}/${face}`;
