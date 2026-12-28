/** The player's mail in one list: the threads of Eternaltwin and the letters from the game, which reach the player as any other message. */
import type { MailList } from "@naturalchimie/common/contract.ts";
import type { AsMember } from "./asMember.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Db } from "../core/db.ts";
import type { Eternaltwin } from "../core/eternaltwin.ts";
import { readLetters } from "../models/community/letters.ts";
import { object, oneOf, pageNumber, withDefault, type App } from "../core/routes.ts";
import { introduce } from "../models/community/threads.ts";

const NO_THREAD = { threads: [], page: 1, pages: 1, since: "-infinity", until: "infinity" };

/** `threads`: null without Eternaltwin, in development: only the game writes then. */
export function registerInbox(app: App, db: Db, asPlayer: AsPlayer, threads: { asMember: AsMember; eternaltwin: Eternaltwin } | null) {
  app.get("/api/mail", { schema: { querystring: object({ folder: withDefault(oneOf(["inbox", "archive"]), "inbox"), page: withDefault(pageNumber, 1) }) } }, async (request): Promise<MailList> => {
    const { folder, page } = request.query;
    const found = threads ? await threads.asMember(request, "messages_write", async (token) => token && threads.eternaltwin.readThreads(token, folder, page)) : NO_THREAD;
    const { threads: written, since, until, ...paging } = found || NO_THREAD;
    const letters = await asPlayer(request, async (tx, player) => readLetters(tx, player.user_id, folder === "archive", since, until));
    const person = await introduce(db, written.flatMap((thread) => thread.people));
    const items = [
      ...written.map(({ id, title, people, unread, pinned, lastAt }) => ({ id, title, people: people.map(person), unread: unread > 0, pinned, at: lastAt })),
      ...letters,
    ].sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.at) - Date.parse(a.at));
    return { allowed: found !== null, ...paging, items };
  });
}
