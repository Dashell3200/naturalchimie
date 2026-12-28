export type ServerConfig = {
  databaseUrl: string;
  host: string;
  port: number;
  /** Public address of the site. It is used to refuse requests coming from other sites. */
  origin: string;
  dailyTokens: number;
  trustProxy: boolean;
  /** Opens admin mode to all players. For testing only. */
  adminMode: boolean;
  /** Server log. */
  log: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL est obligatoire.");
  const port = Number(env.PORT ?? 3000);
  const dailyTokens = Number(env.DAILY_TOKENS ?? 5);
  if (!Number.isInteger(dailyTokens) || dailyTokens < 1) throw new Error("DAILY_TOKENS doit être un entier positif.");
  const origin = new URL(env.PUBLIC_ORIGIN ?? `http://localhost:${port}`).origin;
  return {
    databaseUrl: env.DATABASE_URL,
    host: env.HOST ?? "127.0.0.1",
    port,
    origin,
    dailyTokens,
    trustProxy: env.TRUST_PROXY === "1",
    adminMode: env.ADMIN_MODE === "1",
    log: env.LOG !== "0",
  };
}

/** Festival forced by SEASON, or null to follow the calendar. Read again every time: the world's rules do not have the configuration at hand. */
export const forcedSeason = (): string | null => process.env.SEASON || null;
