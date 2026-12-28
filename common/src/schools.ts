/** The four schools and the Guild, which serves as a school for those who have none. */
export const SCHOOLS = ["gu", "ap", "jz", "gm", "sk"] as const;
export type School = (typeof SCHOOLS)[number];

/** Reputation ranks, from the worst to the best. */
export const LOWEST_RANK = -3;
export const HIGHEST_RANK = 5;

/** Share of reputation lost when leaving one's school, according to the game's help. */
export const LEAVING_LOSS = 0.15;
