/** Limits that both a form and the API check. Those of texts are in community.ts, those of classes in classRules.ts. */
export const MIN_USERNAME = 3;
export const MAX_USERNAME = 20;
/** The hyphen is escaped for the `pattern` attribute of browsers. */
export const USERNAME_PATTERN = new RegExp(`^[A-Za-z0-9_\\-]{${MIN_USERNAME},${MAX_USERNAME}}$`);
export const MAX_EMAIL = 254;
export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 200;
/** Lots bought or sold at once in a shop. */
export const MAX_LOTS = 1000;
/** Items paid for at once at the well. */
export const MAX_PAYMENTS = 9999;
export const MAX_MUTE_DAYS = 365;
/** Lowest reputation the admin mode may set. */
export const MIN_ADMIN_REPUTATION = -200;
