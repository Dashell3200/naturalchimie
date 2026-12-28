import { useCallback, useEffect, useRef, useState } from "react";
import type { Notice } from "../contract.ts";

export class ApiError extends Error {
  /** 0 quand le serveur n'a pas pu être joint. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type NoticeListener = (notices: Notice[]) => void;
const noticeListeners = new Set<NoticeListener>();
/** Le serveur n'annonce chaque événement qu'une fois, dans la réponse de n'importe quelle action. */
export function listenNotices(listener: NoticeListener): () => void {
  noticeListeners.add(listener);
  return () => void noticeListeners.delete(listener);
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
  if (data?.notices?.length) noticeListeners.forEach((listener) => listener(data.notices));
  return data as T;
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Une erreur est survenue. Réessayez.";

/** Lit une adresse de l'API et garde la dernière réponse. */
export function useApi<T>(url: string) {
  const [data, setAnswer] = useState<T | null>(null);
  const [error, setError] = useState("");
  const latest = useRef(0);
  /** Fresh data also ends the error of an earlier reading. */
  const setData = useCallback((answer: T | null) => {
    setAnswer(answer);
    setError("");
  }, []);
  const reload = useCallback(async () => {
    const request = ++latest.current; // une réponse en retard ne remplace pas la plus récente
    try {
      const answer = await api<T>("GET", url);
      if (request !== latest.current) return;
      setData(answer);
    } catch (e) {
      if (request === latest.current) setError(messageOf(e));
    }
  }, [url, setData]);
  useEffect(() => {
    setAnswer(null);
    void reload();
  }, [reload]);
  return { data, setData, error, reload };
}
