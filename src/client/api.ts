import { useCallback, useEffect, useRef, useState } from "react";
import type { GameConfig } from "../engine/game.ts";

export type Play = {
  id: number;
  place: string;
  config: GameConfig;
  seed: string;
  actions: string;
  status: "active" | "finished" | "abandoned";
  score: number | null;
  level: number | null;
  gains: { xp: number; gold: number; items: Quantities } | null;
};
export type Quantities = Record<string, number>;
export type Me = {
  username: string;
  tokens: number;
  dailyTokens: number;
  gold: number;
  xp: number;
  xpNeeded: number | null;
  grade: number;
  gradeName: string;
  gradeChoice: { id: string; name: string; category: string; description: string }[] | null;
  place: string;
  activePlay: Play | null;
};
export type Bag = { items: Quantities; belt: (string | null)[] };
export type Rank = { id: string; category: string; level: number; rank: string; points: number; next: number | null };
export type KnownRecipe = {
  id: string;
  name: string;
  category: string;
  description: string;
  flavor: string;
  needs: { item: string; quantity: number }[];
  uses: number;
  forbidden: boolean;
  rankChance: number;
};
export type Grimoire = { total: number; keeperAwayUntil: string | null; ranks: Rank[]; recipes: KnownRecipe[] };
export type CauldronOutcome =
  | { success: false }
  | { success: true; recipe: string; confiscated: boolean; result: { type: string; text: string; items: Quantities }; rankUp: { category: string; rank: string } | null };
export type Profile = {
  username: string;
  since: string;
  grade: number;
  gradeName: string;
  ranks: Rank[];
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

/** Lit une adresse de l'API et garde la dernière réponse. */
export function useApi<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current; // une réponse en retard ne remplace pas la plus récente
    try {
      const answer = await api<T>("GET", url);
      if (request !== latest.current) return;
      setData(answer);
      setError("");
    } catch (e) {
      if (request === latest.current) setError(messageOf(e));
    }
  }, [url]);
  useEffect(() => {
    setData(null);
    void reload();
  }, [reload]);
  return { data, setData, error, setError, reload };
}
