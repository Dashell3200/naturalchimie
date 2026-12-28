/** The game's sub-forums in the forum of Eternaltwin, open to everybody. The player reads and writes there under their own name. */
import { MAX_POST, MAX_TOPIC_TITLE } from "@naturalchimie/common/community.ts";
import type { Community, CommunityForum, CommunityTopic, CreatedElsewhere } from "@naturalchimie/common/contract.ts";
import { allowed, type AsMember } from "./asMember.ts";
import type { Eternaltwin } from "../core/eternaltwin.ts";
import { byUuid, object, optional, pageNumber, pattern, withDefault, writing, type App } from "../core/routes.ts";

/** The end of a key, like `na_help_fr`. */
const LANGUAGE = /_([a-z]{2})$/;
const FALLBACK = "en";
/** Each forum in the player's language, or in English until it has one of its own. Without a language in its key, it is everybody's. */
function inLanguage<Forum extends { key: string }>(forums: Forum[], language: string): Forum[] {
  const versions = new Map<string, Map<string | undefined, Forum>>();
  for (const forum of forums) {
    const name = forum.key.replace(LANGUAGE, "");
    versions.set(name, (versions.get(name) ?? new Map()).set(LANGUAGE.exec(forum.key)?.[1], forum));
  }
  return [...versions.values()].flatMap((version) => version.get(language) ?? version.get(FALLBACK) ?? version.get(undefined) ?? []);
}

const writeLimit = { rateLimit: { max: 10, timeWindow: "1 minute" } };

export function registerCommunity(app: App, asMember: AsMember, eternaltwin: Eternaltwin) {
  app.get("/api/community", { schema: { querystring: object({ language: withDefault(pattern(/^[a-z]{2}$/), FALLBACK) }) } }, (request) =>
    asMember<CommunityForum[]>(request, "forum_write", async (token) =>
      inLanguage(await eternaltwin.readForums(token), request.query.language).map(({ id, name, topics }) => ({ id, name, topics }))));

  app.get("/api/community/forums/:id", { schema: { params: byUuid, querystring: object({ page: withDefault(pageNumber, 1) }) } }, (request) =>
    asMember<Community>(request, "forum_write", (token) => eternaltwin.readForum(request.params.id, request.query.page, token)));

  app.get("/api/community/topics/:id", { schema: { params: byUuid, querystring: object({ page: optional(pageNumber) }) } }, (request) =>
    asMember<CommunityTopic>(request, "forum_write", (token) => eternaltwin.readTopic(request.params.id, request.query.page, token)));

  app.post("/api/community/forums/:id", { config: writeLimit, schema: { params: byUuid, body: object({ title: writing(MAX_TOPIC_TITLE), body: writing(MAX_POST) }) } }, (request) =>
    asMember<CreatedElsewhere>(request, "forum_write", (token) => eternaltwin.openTopic(allowed(token), request.params.id, request.body.title, request.body.body)));

  app.post("/api/community/topics/:id", { config: writeLimit, schema: { params: byUuid, body: object({ body: writing(MAX_POST) }) } }, (request) =>
    asMember(request, "forum_write", (token) => eternaltwin.answerTopic(allowed(token), request.params.id, request.body.body)));
}
