/** The game's sub-forums in the forum of Eternaltwin, open to everybody. The player reads and writes there under their own name. */
import { MAX_POST, MAX_TOPIC_TITLE } from "@naturalchimie/common/community.ts";
import type { Community, CommunityForum, CommunityTopic, CreatedElsewhere } from "@naturalchimie/common/contract.ts";
import { allowed, type AsMember } from "./asMember.ts";
import type { Eternaltwin } from "./eternaltwin.ts";
import { byUuid, object, optional, pageNumber, withDefault, writing, type App } from "./routes.ts";

const writeLimit = { rateLimit: { max: 10, timeWindow: "1 minute" } };

export function registerCommunity(app: App, asMember: AsMember, eternaltwin: Eternaltwin) {
  app.get("/api/community", (request) =>
    asMember<CommunityForum[]>(request, "forum_write", (token) => eternaltwin.readForums(token)));

  app.get("/api/community/forums/:id", { schema: { params: byUuid, querystring: object({ page: withDefault(pageNumber, 1) }) } }, (request) =>
    asMember<Community>(request, "forum_write", (token) => eternaltwin.readForum(request.params.id, request.query.page, token)));

  app.get("/api/community/topics/:id", { schema: { params: byUuid, querystring: object({ page: optional(pageNumber) }) } }, (request) =>
    asMember<CommunityTopic>(request, "forum_write", (token) => eternaltwin.readTopic(request.params.id, request.query.page, token)));

  app.post("/api/community/forums/:id", { config: writeLimit, schema: { params: byUuid, body: object({ title: writing(MAX_TOPIC_TITLE), body: writing(MAX_POST) }) } }, (request) =>
    asMember<CreatedElsewhere>(request, "forum_write", (token) => eternaltwin.openTopic(allowed(token), request.params.id, request.body.title, request.body.body)));

  app.post("/api/community/topics/:id", { config: writeLimit, schema: { params: byUuid, body: object({ body: writing(MAX_POST) }) } }, (request) =>
    asMember(request, "forum_write", (token) => eternaltwin.answerTopic(allowed(token), request.params.id, request.body.body)));
}
