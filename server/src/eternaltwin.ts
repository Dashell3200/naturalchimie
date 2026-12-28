/** What the game asks of the Eternaltwin server: who signs in, its forum, and the statistics it shows on profiles. */
import type { Community, CommunityTopic, CreatedElsewhere } from "@naturalchimie/common/contract.ts";
import { pageCount } from "@naturalchimie/common/paging.ts";
import type { EternaltwinConfig } from "./config.ts";

/** A player waits for most of these answers. */
const TIMEOUT = 4000;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type Member = { id: string; name: string };
/** `token`: to write on the forum in their name, when they allow it. */
type SignedIn = Member & { token: string | null };
/** By language, like { "fr-FR": "Quêtes accomplies" }. */
export type Translated = Record<string, string>;
export type Catalog = { stats: { key: string; name: Translated; goals: { score: number; points: number; title: Translated }[] }[] };
type Author = { user?: { display_name: { current: { value: string } } } };
type Page<T> = { count: number; items: T[] };
type Section = { id: string; threads: Page<{ id: string; title: string; is_pinned: boolean; is_locked: boolean; posts: { count: number }; last_post?: { ctime: string; author?: Author } }>; self: { can_create_thread: boolean } };
type Thread = {
  id: string; title: string; section: { key: string | null }; self: { can_post: boolean };
  posts: Page<{ id: string; number: number; ctime: string; author: Author; revisions: { last: { content: { html: string } | null; moderation: { html: string } | null } } }>;
};
const THREADS_PER_PAGE = 20;
const POSTS_PER_PAGE = 10;

/** A refusal of Eternaltwin, with its status. */
export class ProviderError extends Error {
  readonly status: number;
  constructor(status: number, path: string) {
    super(`Eternaltwin answered ${status} to ${path}`);
    this.status = status;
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
/** Without a token, signing in again gives one. With one, Eternaltwin alone decides. */
const writingOf = (token: string | null, allowed: boolean) => (token === null ? "signIn" : allowed ? "yes" : "no");

export type Eternaltwin = ReturnType<typeof connectEternaltwin>;
export function connectEternaltwin(config: EternaltwinConfig, origin: string) {
  const secret = `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`;
  const section = `/api/v1/forum/sections/${encodeURIComponent(config.forumSection)}`;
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
    if (!response.ok) throw new ProviderError(response.status, path);
    return response.status === 204 ? null : response.json();
  }

  return {
    clientSecret: config.clientSecret,

    /** Where the browser goes to sign in. The game asks who the player is, and to write on the forum. */
    authorizeUrl(state: string): string {
      const url = new URL("/oauth/authorize", config.uri);
      url.search = String(new URLSearchParams({ response_type: "code", client_id: config.clientId, redirect_uri: callback, scope: "forum:write", state }));
      return url.href;
    },

    async identify(code: string): Promise<SignedIn> {
      const { access_token: token } = (await ask("POST", "/oauth/token", secret, { grant_type: "authorization_code", code, redirect_uri: callback })) as { access_token?: unknown };
      if (typeof token !== "string") throw new Error("Eternaltwin gave no access token");
      const { user, scopes } = (await ask("GET", "/api/v1/auth/self", bearer(token))) as { user?: unknown; scopes?: { forum_write?: boolean } };
      return { ...readMember(user), token: scopes?.forum_write ? token : null };
    },

    /** The member as they are now, by their public page. */
    readMember: async (id: string) => readMember(await ask("GET", `/api/v1/users/${encodeURIComponent(id)}`)),

    async readSection(page: number, token: string | null): Promise<Community> {
      const { id, threads, self } = (await ask("GET", `${section}?limit=${THREADS_PER_PAGE}&offset=${(page - 1) * THREADS_PER_PAGE}`, bearer(token))) as Section;
      return {
        url: new URL(`/forum/sections/${encodeURIComponent(id)}`, config.uri).href,
        writing: writingOf(token, self.can_create_thread),
        page,
        pages: pageCount(threads.count, THREADS_PER_PAGE),
        topics: threads.items.map((thread) => ({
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
      const read = async (limit: number, offset: number) => (await ask("GET", `/api/v1/forum/threads/${id}?limit=${limit}&offset=${offset}`, bearer(token))) as Thread;
      const page = asked ?? pageCount((await read(1, 0)).posts.count, POSTS_PER_PAGE);
      const { title, section: { key }, self, posts } = await read(POSTS_PER_PAGE, (page - 1) * POSTS_PER_PAGE);
      // The other games have their own pages.
      if (key !== config.forumSection) throw new ProviderError(404, id);
      return {
        id,
        title,
        url: new URL(`/forum/threads/${id}`, config.uri).href,
        writing: writingOf(token, self.can_post),
        page,
        pages: pageCount(posts.count, POSTS_PER_PAGE),
        posts: posts.items.map(({ id, number, ctime, author, revisions: { last } }) => ({
          id,
          url: new URL(`/p/${number}`, config.uri).href,
          author: nameOf(author),
          at: ctime,
          html: (last.moderation ?? last.content)?.html ?? null,
        })),
      };
    },

    async openTopic(token: string, title: string, body: string): Promise<CreatedElsewhere> {
      const { id } = (await ask("POST", section, bearer(token), { title, body })) as { id: string };
      return { id };
    },
    async reply(token: string, id: string, body: string): Promise<void> {
      await ask("POST", `/api/v1/forum/threads/${id}`, bearer(token), { body });
    },

    sendCatalog: (catalog: Catalog) => ask("PUT", "/api/v1/activity/catalog", secret, catalog),
    sendStatistics: (items: { user_id: string; stats: Record<string, number> }[]) => ask("POST", "/api/v1/activity/stats", secret, { items }),
    forgetStatistics: (id: string) => ask("DELETE", `/api/v1/activity/users/${encodeURIComponent(id)}`, secret),
  };
}
