/** Private messages: the threads of Eternaltwin, where the player is known by their name in the game. */
import { MAX_MESSAGE, MAX_RECIPIENTS, MAX_SUBJECT } from "@naturalchimie/common/community.ts";
import type { NewThread, Person, Thread, ThreadList } from "@naturalchimie/common/contract.ts";
import { say } from "@naturalchimie/common/text.ts";
import { memberOf, playersAmong } from "./accounts.ts";
import { allowed, type AsMember } from "./asMember.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";
import type { Eternaltwin, Member } from "./eternaltwin.ts";
import { findUser } from "./player.ts";
import { byUuid, flag, integer, list, object, oneOf, optional, pageNumber, USERNAME, withDefault, writing, type App } from "./routes.ts";

const writeLimit = { rateLimit: { max: 20, timeWindow: "1 minute" } };

/** Gives members the name they have in the game, for those who play it. */
export async function introduce(db: Db, members: (Member | null)[]): Promise<(member: Member) => Person> {
  const players = await playersAmong(db, members.flatMap((member) => member?.id ?? []));
  return ({ id, name }) => ({ name: players.get(id) ?? name, plays: players.has(id) });
}

export function registerThreads(app: App, db: Db, asPlayer: AsPlayer, asMember: AsMember, eternaltwin: Eternaltwin) {
  app.get("/api/threads", { schema: { querystring: object({ folder: withDefault(oneOf(["inbox", "archive"]), "inbox"), page: withDefault(pageNumber, 1) }) } }, (request) =>
    asMember<ThreadList>(request, "messages_write", async (token) => {
      if (!token) return { allowed: false, threads: [], page: 1, pages: 1 };
      const { threads, ...paging } = await eternaltwin.readThreads(token, request.query.folder, request.query.page);
      const person = await introduce(db, threads.flatMap((thread) => thread.people));
      return { allowed: true, ...paging, threads: threads.map((thread) => ({ ...thread, people: thread.people.map(person) })) };
    }));

  app.get("/api/threads/:id", { schema: { params: byUuid, querystring: object({ before: optional(integer(1)) }) } }, (request) =>
    asMember<Thread>(request, "messages_write", async (token) => {
      const thread = await eternaltwin.readThread(allowed(token), request.params.id, request.query.before);
      const person = await introduce(db, [...thread.people, ...thread.messages.map(({ author }) => author)]);
      return { ...thread, people: thread.people.map(person), messages: thread.messages.map((message) => ({ ...message, author: message.author && person(message.author) })) };
    }));

  app.post(
    "/api/threads",
    { config: writeLimit, schema: { body: object({ to: list(USERNAME, { minItems: 1, maxItems: MAX_RECIPIENTS }), title: writing(MAX_SUBJECT), body: writing(MAX_MESSAGE) }) } },
    async (request) => {
      const members = await asPlayer(request, async (tx, player) => {
        const found = new Map<string, string>();
        for (const name of request.body.to) {
          const { id, username } = await findUser(tx, name);
          if (id === player.user_id) throw new HttpError(409, say("errors.writeSelf"));
          const { rowCount: isBlocked } = await tx.query("SELECT 1 FROM player_blocks WHERE user_id = $1 AND blocked_id = $2", [id, player.user_id]);
          const member = isBlocked ? null : await memberOf(tx, id);
          if (!member) throw new HttpError(409, say("errors.wontRead"));
          found.set(member, username);
        }
        return found;
      });
      return asMember<NewThread>(request, "messages_write", async (token) => {
        const { id, refused } = await eternaltwin.openThread(allowed(token), [...members.keys()], request.body.title, request.body.body);
        return { id, refused: refused.flatMap((member) => members.get(member) ?? []) };
      });
    },
  );

  app.post("/api/threads/:id", { config: writeLimit, schema: { params: byUuid, body: object({ body: writing(MAX_MESSAGE) }) } }, (request) =>
    asMember(request, "messages_write", (token) => eternaltwin.answerThread(allowed(token), request.params.id, request.body.body)));

  /** Reading is said apart: a page loaded in advance must not mark anything. */
  app.post("/api/threads/:id/read", { schema: { params: byUuid, body: object({ upTo: integer(1) }) } }, (request) =>
    asMember(request, "messages_write", (token) => eternaltwin.changeThread(allowed(token), request.params.id, { read_count: request.body.upTo })));

  app.post("/api/threads/:id/archive", { schema: { params: byUuid, body: object({ archived: flag }) } }, (request) =>
    asMember(request, "messages_write", (token) => eternaltwin.changeThread(allowed(token), request.params.id, { is_archived: request.body.archived })));

  app.delete("/api/threads/:id", { schema: { params: byUuid } }, (request) =>
    asMember(request, "messages_write", (token) => eternaltwin.leaveThread(allowed(token), request.params.id)));
}
