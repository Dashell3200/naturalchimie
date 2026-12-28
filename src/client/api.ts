import { useCallback, useEffect, useRef, useState } from "react";
import type { Notice } from "../contract.ts";

export class ApiError extends Error {
  /** 0 when the server could not be reached. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type NoticeListener = (notices: Notice[]) => void;
const noticeListeners = new Set<NoticeListener>();
/** The server announces each event only once, in the response to any action. */
export function listenNotices(listener: NoticeListener): () => void {
  noticeListeners.add(listener);
  return () => void noticeListeners.delete(listener);
}

export async function api<T>(method: "GET" | "POST" | "DELETE", url: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      keepalive: true, // a move played just before closing the page is still sent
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

/** Reads an API address and keeps the last response. */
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
    const request = ++latest.current; // a late response does not replace the most recent one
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
