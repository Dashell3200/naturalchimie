/** What Eternaltwin tells the player about: answers, messages, friends. It alone writes them. */
import type { NotificationList, Unread } from "@naturalchimie/common/contract.ts";
import { allowed, type AsMember } from "./asMember.ts";
import type { Db } from "../core/db.ts";
import type { Eternaltwin } from "../core/eternaltwin.ts";
import { object, pageNumber, withDefault, type App } from "../core/routes.ts";
import { introduce } from "../models/community/threads.ts";

export function registerNotifications(app: App, db: Db, asMember: AsMember, eternaltwin: Eternaltwin) {
  app.get("/api/notifications", { schema: { querystring: object({ page: withDefault(pageNumber, 1) }) } }, (request) =>
    asMember<NotificationList>(request, "notifications_read", async (token) => {
      if (!token) return { allowed: false, items: [], page: 1, pages: 1 };
      const { items, ...paging } = await eternaltwin.readNotifications(token, request.query.page);
      const person = await introduce(db, items.map(({ actor }) => actor));
      return { allowed: true, ...paging, items: items.map((item) => ({ ...item, actor: item.actor && person(item.actor) })) };
    }));

  app.get("/api/notifications/unread", (request) =>
    asMember<Unread>(request, "notifications_read", async (token) => (token ? eternaltwin.countUnread(token) : { notifications: 0, threads: 0 })));

  app.post("/api/notifications/read", (request) =>
    asMember(request, "notifications_read", (token) => eternaltwin.markNotifications(allowed(token))));
}
