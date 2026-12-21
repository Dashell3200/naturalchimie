import type { GameConfig } from "../engine/game.ts";

export type Play = {
  id: number;
  place: string;
  config: GameConfig;
  seed: string;
  drops: string;
  status: "active" | "finished" | "abandoned";
  score: number | null;
  level: number | null;
};
export type Me = { username: string; tokens: number; dailyTokens: number; place: string; activePlay: Play | null };
export type Profile = {
  username: string;
  since: string;
  games: number;
  best: number | null;
  recent: { id: number; place: string; score: number; bestElement: number; endedAt: string }[];
};

export class ApiError extends Error {
  /** 0 quand le serveur n'a pas pu être joint. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(method: "GET" | "POST" | "DELETE", url: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      keepalive: true, // un coup joué juste avant de fermer la page part quand même
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Le serveur ne répond pas. Vérifiez votre connexion.");
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error ?? "Une erreur est survenue. Réessayez.");
  return data as T;
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Une erreur est survenue. Réessayez.";
