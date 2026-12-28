import { useCallback, useEffect, useState } from "react";
import { api } from "./api.ts";
import type { Unread } from "./answers.ts";
import { hasEternaltwin } from "./signIn.ts";

const PERIOD = 60_000;
const NOTHING: Unread = { notifications: 0, threads: 0 };

/** What waits for the player on Eternaltwin, counted on every page and each minute. The menu does without it when nobody answers. */
export function useUnread(signedIn: boolean, path: string) {
  const [unread, setUnread] = useState(NOTHING);
  const recount = useCallback(async () => {
    if (hasEternaltwin && signedIn && !document.hidden) setUnread(await api<Unread>("GET", "/api/notifications/unread").catch(() => NOTHING));
  }, [signedIn]);
  useEffect(() => {
    void recount();
    const timer = setInterval(recount, PERIOD);
    return () => clearInterval(timer);
  }, [recount, path]);
  return { unread, recount };
}
