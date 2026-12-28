/** The game's section in the forum of Eternaltwin, shared by all its games. The player reads and writes there under their own name. */
import { MAX_POST, MAX_TOPIC_TITLE } from "@naturalchimie/common/community.ts";
import type { Community, CommunityTopic, CreatedElsewhere } from "@naturalchimie/common/contract.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { AsPlayer, WithSession } from "./asPlayer.ts";
import { HttpError } from "./errors.ts";
import { ProviderError, type Eternaltwin } from "./eternaltwin.ts";
import type { PlayerTokens } from "./playerTokens.ts";
import { object, optional, pageNumber, pattern, withDefault, writing, type App } from "./routes.ts";

const TOPIC = object({ id: pattern(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/) });
const writeLimit = { rateLimit: { max: 10, timeWindow: "1 minute" } };

/** What Eternaltwin refuses, told to the player. */
function explain(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  const status = error instanceof ProviderError ? error.status : 0;
  if (status === 400 || status === 422) return new HttpError(400, say("errors.forumInvalid"));
  if (status === 403) return new HttpError(403, say("errors.forumRefused"));
  if (status === 404) return new HttpError(404, say("errors.notFound"));
  return new HttpError(502, say("errors.forumDown"));
}

export function registerCommunity(app: App, asPlayer: AsPlayer, eternaltwin: Eternaltwin, tokens: PlayerTokens) {
  /** The player's row is free again while Eternaltwin answers. A token it no longer knows is forgotten. */
  async function asMember<T>(request: WithSession, call: (token: string | null) => Promise<T>): Promise<T> {
    const token = await asPlayer(request, (tx, player) => tokens.read(tx, player.user_id));
    try {
      try {
        return await call(token);
      } catch (error) {
        if (!token || !(error instanceof ProviderError) || error.status !== 401) throw error;
        await asPlayer(request, (tx, player) => tokens.keep(tx, player.user_id, null));
        return await call(null);
      }
    } catch (error) {
      throw explain(error);
    }
  }
  const signedIn = (token: string | null): string => {
    if (!token) throw new HttpError(403, say("errors.forumSignIn"));
    return token;
  };

  app.get("/api/community", { schema: { querystring: object({ page: withDefault(pageNumber, 1) }) } }, (request) =>
    asMember<Community>(request, (token) => eternaltwin.readSection(request.query.page, token)));

  app.get("/api/community/:id", { schema: { params: TOPIC, querystring: object({ page: optional(pageNumber) }) } }, (request) =>
    asMember<CommunityTopic>(request, (token) => eternaltwin.readTopic(request.params.id, request.query.page, token)));

  app.post("/api/community", { config: writeLimit, schema: { body: object({ title: writing(MAX_TOPIC_TITLE), body: writing(MAX_POST) }) } }, (request) =>
    asMember<CreatedElsewhere>(request, (token) => eternaltwin.openTopic(signedIn(token), request.body.title, request.body.body)));

  app.post("/api/community/:id", { config: writeLimit, schema: { params: TOPIC, body: object({ body: writing(MAX_POST) }) } }, (request) =>
    asMember(request, (token) => eternaltwin.reply(signedIn(token), request.params.id, request.body.body)));
}
