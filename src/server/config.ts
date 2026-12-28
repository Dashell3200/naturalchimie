export type ServerConfig = {
  databaseUrl: string;
  host: string;
  port: number;
  /** Adresse publique du site. Elle sert à refuser les requêtes venues d'autres sites. */
  origin: string;
  dailyTokens: number;
  trustProxy: boolean;
  /** Ouvre le mode admin à tous les joueurs. Pour les essais seulement. */
  adminMode: boolean;
  /** Journal du serveur. */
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

/** Fête imposée par SEASON, ou null pour suivre le calendrier. Relue à chaque fois : les règles du monde n'ont pas la configuration sous la main. */
export const forcedSeason = (): string | null => process.env.SEASON || null;
