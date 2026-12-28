/** The forum of Eternaltwin, shared by all its games: its latest topics, which open over there. */
import type { Community } from "@naturalchimie/common/contract.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Eternaltwin } from "./eternaltwin.ts";
import type { App } from "./routes.ts";

const SHOWN = 5;
const KEPT_MS = 60_000;

export function registerCommunity(app: App, asPlayer: AsPlayer, eternaltwin: Eternaltwin | null) {
  let kept: { at: number; read: Promise<Community> } | null = null;
  /** Read once a minute at most, whatever the number of players. null when Eternaltwin does not answer: the page does without. */
  const read = () => {
    if (!eternaltwin) return Promise.resolve(null);
    if (!kept || Date.now() - kept.at > KEPT_MS) kept = { at: Date.now(), read: eternaltwin.readForum(SHOWN).catch(() => null) };
    return kept.read;
  };
  app.get("/api/community", async (request) => {
    await asPlayer(request, async () => {});
    return read();
  });
}
