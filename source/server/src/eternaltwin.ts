/** What the game asks of the Eternaltwin server: who signs in, its forum, private messages and notifications, and the statistics it shows on profiles. */
import type { Community, CommunityTopic, CreatedElsewhere, NotificationKind, Unread } from "@naturalchimie/common/contract.ts";
import { pageCount } from "@naturalchimie/common/paging.ts";
import type { EternaltwinConfig } from "./config.ts";

/** A player waits for most of these answers. */
const TIMEOUT = 4000;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export type Member = { id: string; name: string };
/** What the game asks the player for, as Eternaltwin writes it in the request, then in its answer. */
const SCOPES = { "forum:write": "forum_write", "messages:write": "messages_write", "notifications:read": "notifications_read" } as const;
export type Scope = (typeof SCOPES)[keyof typeof SCOPES];
/** The player's token, and what they allowed: they may refuse any of it. */
export type Grant = { token: string; scopes: Scope[] };
type SignedIn = Member & { grant: Grant };
/** By language, like { "fr-FR": "Quêtes accomplies" }. */
export type Translated = Record<string, string>;
export type Catalog = { stats: { key: string; name: Translated; goals: { score: number; points: number; title: Translated }[] }[] };
type Author = { user?: { display_name: { current: { value: string } } } };
type Page<T> = { count: number; items: T[] };
type Section = {
  id: string; display_name: string; parent: { key: string | null } | null; self: { can_create_thread: boolean };
  threads: Page<{ id: string; title: string; is_pinned: boolean; is_locked: boolean; posts: { count: number }; last_post?: { ctime: string; author?: Author } }>;
};
type Category = { children: { id: string; key: string | null; display_name: string; order: number; threads: { count: number } }[] };
type Topic = {
  id: string; title: string; section: Pick<Section, "id" | "display_name" | "parent">; self: { can_post: boolean };
  posts: Page<{ id: string; number: number; ctime: string; author: Author; revisions: { last: { content: { html: string } | null; moderation: { html: string } | null } } }>;
};
type PrivateThread = {
  id: string; title: string; last_message_at: string; participants: { user: unknown; is_removed: boolean }[]; self: { is_archived: boolean; is_pinned: boolean; unread_count: number };
};
type PrivateMessages = { thread: PrivateThread; can_write: boolean; messages: { number: number; author: unknown; created_at: string; html: string | null }[] };
type RawNotification = {
  id: string; kind: string; actor: unknown; thread: { id: string; title: string } | null; target_id: string | null; target_number: number | null; count: number; updated_at: string; is_read: boolean;
};
const THREADS_PER_PAGE = 20;
/** As on its own pages: a link to a post names its page. */
const POSTS_PER_PAGE = 10;
const MESSAGES_PER_PAGE = 20;
const NOTIFICATIONS_PER_PAGE = 20;

/** A refusal of Eternaltwin, with its status. */
export class ProviderError extends Error {
  readonly status: number;
  /** The player withdrew a permission they had given. */
  readonly lacksScope: boolean;
  constructor(status: number, path: string, reason = "") {
    super(`Eternaltwin answered ${status} to ${path}`);
    this.status = status;
    this.lacksScope = status === 403 && reason.startsWith("missing scope");
  }
}

/** An answer from outside is checked before anything is made of it. */
function readMember(value: unknown): Member {
  const { id, display_name } = (value ?? {}) as { id?: unknown; display_name?: { current?: { value?: unknown } } };
  const name = display_name?.current?.value;
  if (typeof id !== "string" || !UUID.test(id) || typeof name !== "string") throw new Error("Eternaltwin did not say who this member is");
  return { id, name };
}

const bearer = <T extends string | null>(token: T) => (token === null ? undefined : `Bearer ${token}`);
const nameOf = (author: Author | undefined) => author?.user?.display_name.current.value ?? null;
const summary = ({ id, title, last_message_at, participants, self }: PrivateThread) => ({
  id, title, people: participants.filter(({ is_removed }) => !is_removed).map(({ user }) => readMember(user)), unread: self.unread_count, archived: self.is_archived, pinned: self.is_pinned, lastAt: last_message_at,
});
/** The page of the site where each kind of notification leads. Those of a kind to come are left out. */
const NOTIFIED: Record<NotificationKind, (item: RawNotification, actor: Member | null) => string> = {
  FriendRequest: () => "/friends",
  FriendAccepted: (_, actor) => (actor ? `/users/${actor.id}` : "/friends"),
  Message: ({ thread }) => `/messages${thread ? `/${thread.id}` : ""}`,
  MessageHidden: ({ thread }) => `/messages${thread ? `/${thread.id}` : ""}`,
  ForumReply: forumPost,
  ForumQuote: forumPost,
  ActivityLike: () => "/nexus/activity",
  ActivityComment: () => "/nexus/activity",
};
function forumPost({ thread, target_id, target_number }: RawNotification): string {
  return thread ? `/forum/threads/${thread.id}?p=${Math.ceil((target_number ?? 1) / POSTS_PER_PAGE)}${target_id ? `#${target_id}` : ""}` : "/forum";
}
const isKnown = (item: RawNotification): item is RawNotification & { kind: NotificationKind } => Object.hasOwn(NOTIFIED, item.kind);

/** Without a token, signing in again gives one. With one, Eternaltwin alone decides. */
const writingOf = (token: string | null, allowed: boolean) => (token === null ? "signIn" : allowed ? "yes" : "no");

export type Eternaltwin = ReturnType<typeof connectEternaltwin>;
export function connectEternaltwin(config: EternaltwinConfig, origin: string) {
  const secret = `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`;
  const page = (path: string) => new URL(path, config.uri).href;
  /** The other games have their own pages. */
  const requireOurs = ({ id, parent }: Pick<Section, "id" | "parent">) => {
    if (parent?.key !== config.forumCategory) throw new ProviderError(404, id);
  };
  const callback = `${origin}/api/auth/callback`;

  async function ask(method: string, path: string, authorization?: string, body?: object): Promise<unknown> {
    const response = await fetch(new URL(path, config.api), {
      method,
      headers: { accept: "application/json", ...(authorization && { authorization }), ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
      // The secret must not follow a redirection somewhere else.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!response.ok) throw new ProviderError(response.status, path, String(((await response.json().catch(() => null)) as { error?: unknown } | null)?.error ?? ""));
    return response.status === 204 ? null : response.json();
  }

  return {
    clientSecret: config.clientSecret,

    /** Where the browser goes to sign in. The game asks who the player is, and what it does in their name. */
    authorizeUrl(state: string): string {
      const url = new URL("/oauth/authorize", config.uri);
      url.search = String(new URLSearchParams({ response_type: "code", client_id: config.clientId, redirect_uri: callback, scope: Object.keys(SCOPES).join(" "), state }));
      return url.href;
    },

    async identify(code: string): Promise<SignedIn> {
      const { access_token: token } = (await ask("POST", "/oauth/token", secret, { grant_type: "authorization_code", code, redirect_uri: callback })) as { access_token?: unknown };
      if (typeof token !== "string") throw new Error("Eternaltwin gave no access token");
      const { user, scopes } = (await ask("GET", "/api/v1/auth/self", bearer(token))) as { user?: unknown; scopes?: Partial<Record<Scope, boolean>> };
      return { ...readMember(user), grant: { token, scopes: Object.values(SCOPES).filter((scope) => scopes?.[scope]) } };
    },

    /** The member as they are now, by their public page. */
    readMember: async (id: string) => readMember(await ask("GET", `/api/v1/users/${encodeURIComponent(id)}`)),

    /** The key ends with the language of the forum, like `na_help_fr`: Eternaltwin itself knows only five. */
    async readForums(token: string | null) {
      const { children } = (await ask("GET", `/api/v1/forum/sections/${encodeURIComponent(config.forumCategory)}?limit=1`, bearer(token))) as Category;
      return children.sort((a, b) => a.order - b.order).map(({ id, key, display_name, threads }) => ({ id, key: key ?? id, name: display_name, topics: threads.count }));
    },

    async readForum(id: string, number: number, token: string | null): Promise<Community> {
      const section = (await ask("GET", `/api/v1/forum/sections/${id}?limit=${THREADS_PER_PAGE}&offset=${(number - 1) * THREADS_PER_PAGE}`, bearer(token))) as Section;
      requireOurs(section);
      return {
        name: section.display_name,
        url: page(`/forum/sections/${id}`),
        writing: writingOf(token, section.self.can_create_thread),
        page: number,
        pages: pageCount(section.threads.count, THREADS_PER_PAGE),
        topics: section.threads.items.map((thread) => ({
          id: thread.id,
          title: thread.title,
          pinned: thread.is_pinned,
          locked: thread.is_locked,
          answers: Math.max(0, thread.posts.count - 1),
          lastAuthor: nameOf(thread.last_post?.author),
          lastAt: thread.last_post?.ctime ?? null,
        })),
      };
    },

    /** Without a page, the last one. */
    async readTopic(id: string, asked: number | undefined, token: string | null): Promise<CommunityTopic> {
      const read = async (limit: number, offset: number) => (await ask("GET", `/api/v1/forum/threads/${id}?limit=${limit}&offset=${offset}`, bearer(token))) as Topic;
      const number = asked ?? pageCount((await read(1, 0)).posts.count, POSTS_PER_PAGE);
      const { title, section, self, posts } = await read(POSTS_PER_PAGE, (number - 1) * POSTS_PER_PAGE);
      requireOurs(section);
      return {
        id,
        title,
        forum: { id: section.id, name: section.display_name },
        url: page(`/forum/threads/${id}`),
        writing: writingOf(token, self.can_post),
        page: number,
        pages: pageCount(posts.count, POSTS_PER_PAGE),
        posts: posts.items.map(({ id, number, ctime, author, revisions: { last } }) => ({
          id,
          url: page(`/p/${number}`),
          author: nameOf(author),
          at: ctime,
          html: (last.moderation ?? last.content)?.html ?? null,
        })),
      };
    },

    async openTopic(token: string, forum: string, title: string, body: string): Promise<CreatedElsewhere> {
      const { id } = (await ask("POST", `/api/v1/forum/sections/${forum}`, bearer(token), { title, body })) as { id: string };
      return { id };
    },
    async answerTopic(token: string, id: string, body: string): Promise<void> {
      await ask("POST", `/api/v1/forum/threads/${id}`, bearer(token), { body });
    },

    /** `since` and `until`: the time this page covers, for what the game places between the threads. The pinned ones come first, whatever their date. */
    async readThreads(token: string, folder: "inbox" | "archive", number: number) {
      const first = (number - 1) * THREADS_PER_PAGE;
      const before = Math.min(first, 1);
      const { count, items } = (await ask("GET", `/api/v1/messages/threads?folder=${folder === "archive" ? "Archive" : "Inbox"}&limit=${THREADS_PER_PAGE + before}&offset=${first - before}`, bearer(token))) as Page<PrivateThread>;
      const threads = items.map(summary);
      const previous = threads.splice(0, before)[0];
      const last = threads.at(-1);
      const until = !before || previous?.pinned ? "infinity" : previous?.lastAt ?? "-infinity";
      const since = first + threads.length >= count || !last ? "-infinity" : last.pinned ? "infinity" : last.lastAt;
      return { threads, since, until, page: number, pages: pageCount(count, THREADS_PER_PAGE) };
    },
    /** Without `before`, the last messages. */
    async readThread(token: string, id: string, before?: number) {
      const { thread, can_write, messages } = (await ask("GET", `/api/v1/messages/threads/${id}?limit=${MESSAGES_PER_PAGE}${before ? `&before=${before}` : ""}`, bearer(token))) as PrivateMessages;
      return {
        ...summary(thread),
        url: page(`/messages/${id}`),
        canWrite: can_write,
        messages: messages.map(({ number, author, created_at, html }) => ({ number, author: author ? readMember(author) : null, at: created_at, html })),
      };
    },
    /** `refused`: those who do not want it. If nobody is left, Eternaltwin refuses the whole. */
    async openThread(token: string, recipients: string[], title: string, body: string): Promise<{ id: string; refused: string[] }> {
      const { thread, refused } = (await ask("POST", "/api/v1/messages/threads", bearer(token), { title, body, recipients })) as { thread: { id: string }; refused: unknown[] };
      return { id: thread.id, refused: refused.flatMap((who) => (typeof who === "string" ? who : (who as Partial<Member>).id ?? [])) };
    },
    async answerThread(token: string, id: string, body: string): Promise<void> {
      await ask("POST", `/api/v1/messages/threads/${id}/messages`, bearer(token), { body });
    },
    async changeThread(token: string, id: string, change: { read_count: number } | { is_archived: boolean }): Promise<void> {
      await ask("PATCH", `/api/v1/messages/threads/${id}`, bearer(token), change);
    },
    async leaveThread(token: string, id: string): Promise<void> {
      await ask("DELETE", `/api/v1/messages/threads/${id}`, bearer(token));
    },

    async readNotifications(token: string, number: number) {
      const { count, items } = (await ask("GET", `/api/v1/notifications?limit=${NOTIFICATIONS_PER_PAGE}&offset=${(number - 1) * NOTIFICATIONS_PER_PAGE}`, bearer(token))) as Page<RawNotification>;
      return {
        items: items.filter(isKnown).map((item) => {
          const actor = item.actor ? readMember(item.actor) : null;
          return {
            id: item.id, kind: item.kind, actor, title: item.thread?.title ?? null, count: item.count, at: item.updated_at, read: item.is_read,
            thread: item.kind === "Message" || item.kind === "MessageHidden" ? item.thread?.id ?? null : null,
            url: page(NOTIFIED[item.kind](item, actor)),
          };
        }),
        page: number,
        pages: pageCount(count, NOTIFICATIONS_PER_PAGE),
      };
    },
    async countUnread(token: string): Promise<Unread> {
      const { unread_count, unread_thread_count } = (await ask("GET", "/api/v1/notifications/summary", bearer(token))) as { unread_count: number; unread_thread_count: number | null };
      return { notifications: unread_count, threads: unread_thread_count ?? 0 };
    },
    async markNotifications(token: string): Promise<void> {
      await ask("POST", "/api/v1/notifications/read", bearer(token), {});
    },

    sendCatalog: (catalog: Catalog) => ask("PUT", "/api/v1/activity/catalog", secret, catalog),
    sendStatistics: (items: { user_id: string; stats: Record<string, number> }[]) => ask("POST", "/api/v1/activity/stats", secret, { items }),
    forgetStatistics: (id: string) => ask("DELETE", `/api/v1/activity/users/${encodeURIComponent(id)}`, secret),
  };
}
