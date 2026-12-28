/** A player's appearance is a list of 27 numbers: 16 parts of the drawing, then 11 colours. */
export const SCHOOL = 2;
export const RANK = 3;

/** Number of starting choices for each part (Data.DEFAULT_FACE). Recipes give the others. */
export const START_CHOICES = [6, 4, 0, 0, 4, 0, 0, 3, 3, 4, 4, 2, 2, 2, 0, 0, 8, 6, 5, 4, 4, 4, 27, 27, 27, 0, 27];

/** True if a new player is allowed this appearance. */
export const isStartFace = (face: number[]) =>
  face.length === START_CHOICES.length && face.every((value, i) => Number.isInteger(value) && value >= 0 && value < Math.max(1, START_CHOICES[i]));

/** `figure`: the whole character, without scenery, as on the map. */
export type Frame = "portrait" | "full" | "figure";
export const avatarUrl = (face: string, frame: Frame) => `/api/avatars/${frame}/${face}`;
