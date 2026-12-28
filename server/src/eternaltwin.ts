/** What the game asks of the Eternaltwin server: who signs in, its forum, and the statistics it shows on profiles. */
import type { EternaltwinConfig } from "./config.ts";

/** A player waits for most of these answers. */
const TIMEOUT = 4000;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type Member = { id: string; name: string };
/** By language, like { "fr-FR": "Quêtes accomplies" }. */
export type Translated = Record<string, string>;
export type Catalog = { stats: { key: string; name: Translated; goals: { score: number; points: number; title: Translated }[] }[] };
type Thread = { id: string; title: string; posts: { count: number }; last_post?: { ctime: string; author?: { user?: { display_name: { current: { value: string } } } } } };

/** An answer from outside is checked before anything is made of it. */
function readMember(value: unknown): Member {
  const { id, display_name } = (value ?? {}) as { id?: unknown; display_name?: { current?: { value?: unknown } } };
  const name = display_name?.current?.value;
  if (typeof id !== "string" || !UUID.test(id) || typeof name !== "string") throw new Error("Eternaltwin did not say who this member is");
  return { id, name };
}

export type Eternaltwin = ReturnType<typeof connectEternaltwin>;
export function connectEternaltwin(config: EternaltwinConfig, origin: string) {
  const secret = `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`;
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
    if (!response.ok) throw new Error(`Eternaltwin answered ${response.status} to ${path}`);
    return response.status === 204 ? null : response.json();
  }

  return {
    clientSecret: config.clientSecret,

    /** Where the browser goes to sign in. Only the identity is asked for. */
    authorizeUrl(state: string): string {
      const url = new URL("/oauth/authorize", config.uri);
      url.search = String(new URLSearchParams({ response_type: "code", client_id: config.clientId, redirect_uri: callback, scope: "base", state }));
      return url.href;
    },

    /** The access token serves once, to learn who signs in, and is not kept: nobody can steal it here. */
    async identify(code: string): Promise<Member> {
      const { access_token } = (await ask("POST", "/oauth/token", secret, { grant_type: "authorization_code", code, redirect_uri: callback })) as { access_token?: unknown };
      if (typeof access_token !== "string") throw new Error("Eternaltwin gave no access token");
      return readMember(((await ask("GET", "/api/v1/auth/self", `Bearer ${access_token}`)) as { user?: unknown }).user);
    },

    /** The member as they are now, by their public page. */
    readMember: async (id: string) => readMember(await ask("GET", `/api/v1/users/${encodeURIComponent(id)}`)),

    async readForum(limit: number) {
      const path = `sections/${encodeURIComponent(config.forumSection)}`;
      const { id, threads } = (await ask("GET", `/api/v1/forum/${path}?limit=${limit}`)) as { id: string; threads: { items: Thread[] } };
      return {
        url: new URL(`/forum/sections/${encodeURIComponent(id)}`, config.uri).href,
        threads: threads.items.map((thread) => ({
          title: String(thread.title),
          url: new URL(`/forum/threads/${encodeURIComponent(thread.id)}`, config.uri).href,
          answers: Math.max(0, thread.posts.count - 1),
          lastAuthor: thread.last_post?.author?.user?.display_name.current.value ?? null,
          lastAt: thread.last_post?.ctime ?? null,
        })),
      };
    },

    sendCatalog: (catalog: Catalog) => ask("PUT", "/api/v1/activity/catalog", secret, catalog),
    sendStatistics: (items: { user_id: string; stats: Record<string, number> }[]) => ask("POST", "/api/v1/activity/stats", secret, { items }),
    forgetStatistics: (id: string) => ask("DELETE", `/api/v1/activity/users/${encodeURIComponent(id)}`, secret),
  };
}
