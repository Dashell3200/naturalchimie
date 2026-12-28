

export type EternaltwinConfig = {
  /** Its address for the players' browsers. */
  uri: string;
  /** Its address for this server. */
  api: string;
  clientId: string;
  clientSecret: string;
  /** The section of its forum about this game. */
  forumCategory: string;
};

export type ServerConfig = {
  databaseUrl: string;
  host: string;
  port: number;
  /** Public address of the site. It is used to refuse requests coming from other sites. */
  origin: string;
  dailyTokens: number;
  /** The provider players sign in with. Required in production. */
  eternaltwin: EternaltwinConfig | null;
  /** Accounts with a password, for development only. */
  passwords: boolean;
  trustProxy: boolean;
  /** Opens admin mode to all players. For testing only. */
  adminMode: boolean;
  /** Server log. */
  log: boolean;
};

function loadEternaltwin(env: NodeJS.ProcessEnv): EternaltwinConfig | null {
  const { ETERNALTWIN_URI: uri, OAUTH_CLIENT_ID: clientId, OAUTH_CLIENT_SECRET: clientSecret } = env;
  if (!uri || !clientId || !clientSecret) return null;
  return { uri, api: env.ETERNALTWIN_API || uri, clientId, clientSecret, forumCategory: env.ETERNALTWIN_FORUM || "naturalchimie" };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const port = Number(env.PORT ?? 3001);
  const dailyTokens = Number(env.DAILY_TOKENS ?? 5);
  if (!Number.isInteger(dailyTokens) || dailyTokens < 1) throw new Error("DAILY_TOKENS must be a positive integer.");
  const eternaltwin = loadEternaltwin(env);
  const passwords = env.PASSWORD_LOGIN === "1";
  if (passwords && env.NODE_ENV === "production") throw new Error("PASSWORD_LOGIN is for development only.");
  if (!passwords && !eternaltwin) throw new Error("ETERNALTWIN_URI, OAUTH_CLIENT_ID and OAUTH_CLIENT_SECRET are required: nobody could sign in.");
  const origin = new URL(env.PUBLIC_ORIGIN ?? "http://localhost:3000").origin;
  return {
    databaseUrl: env.DATABASE_URL,
    host: env.HOST ?? "127.0.0.1",
    port,
    origin,
    dailyTokens,
    eternaltwin,
    passwords,
    trustProxy: env.TRUST_PROXY === "1",
    adminMode: env.ADMIN_MODE === "1",
    log: env.LOG !== "0",
  };
}

/** Festival forced by SEASON, or null to follow the calendar. Read again every time: the world's rules do not have the configuration at hand. */
export const forcedSeason = (): string | null => process.env.SEASON || null;
