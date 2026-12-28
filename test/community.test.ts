import { beforeEach, describe, expect, it } from "vitest";
import recipes from "../server/data/recipes.json" with { type: "json" };
import { INKS, SMILEYS, splitSmileys } from "@naturalchimie/common/community.ts";
import { transaction } from "../server/src/db.ts";
import { composeEdition, readAds, readFrontPage } from "../server/src/press.ts";
import { db, expectBalancedLedger, give, player, put, type Call } from "./server.ts";

let altus: Call, brena: Call, modo: Call;
beforeEach(async () => {
  altus = await player("Altus");
  brena = await player("Brena");
  modo = await player("Modo");
  await db.query("UPDATE users SET moderator = true WHERE username = 'Modo'");
  // The Boule à papote opens the forums from everywhere: these tests start without it.
  await db.query("DELETE FROM belongings WHERE item = 'papote'");
});
const post = async (call: Call, url: string, body?: object) => (await call("POST", url, body)).status;
const get = async (call: Call, url: string) => (await call("GET", url)).body;

describe("Forums", () => {
  const open = async (call: Call, forum = "general", body = "Bonjour à tous", more = {}) => call("POST", `/api/forums/${forum}`, { title: "Premier sujet", body, ...more });

  it("ouvre une discussion à la Grande place, où un autre joueur répond", async () => {
    const { status, body: { id } } = await open(altus);
    expect(status).toBe(201);
    expect(await post(brena, `/api/topics/${id}`, { body: "Salut !" })).toBe(204);
    const topic = await get(altus, `/api/topics/${id}`);
    expect(topic.posts.map((p: any) => [p.author.username, p.body, p.mine])).toEqual([["Altus", "Bonjour à tous", true], ["Brena", "Salut !", false]]);
    expect((await get(altus, "/api/forums/general")).topics).toMatchObject([{ title: "Premier sujet", author: "Altus", answers: 1, lastAuthor: "Brena" }]);
  });

  it("demande d'être sur place, ou d'avoir la Boule à papote", async () => {
    const { body: { id } } = await open(altus);
    await put({ place_id: "gmsch" });
    expect((await altus("GET", `/api/topics/${id}`)).status).toBe(403);
    expect(await post(altus, `/api/topics/${id}`, { body: "Encore moi" })).toBe(403);
    await db.query("INSERT INTO belongings (user_id, item) VALUES (1, 'papote')");
    expect(await post(altus, `/api/topics/${id}`, { body: "Encore moi" })).toBe(204);
  });

  it("réserve le forum d'une école à ses élèves, et sa lecture à ses amis", async () => {
    await put({ place_id: "gmsch", school: "ap" });
    expect((await altus("GET", "/api/forums/gm")).status).toBe(403);
    await db.query("INSERT INTO reputations (user_id, school, points) VALUES (1, 'gm', 100000)");
    expect((await altus("GET", "/api/forums/gm")).body.writeBlocked).toContain("Gemini");
    expect((await open(altus, "gm")).status).toBe(403);
    await put({ school: "gm" });
    expect((await open(altus, "gm")).status).toBe(201);
  });

  it("garde le forum d'une classe pour ses membres, même face aux modérateurs", async () => {
    await db.query("INSERT INTO classes (name, school, created_at) VALUES ('Les Fioles', 'ap', now()), ('Les Cornues', 'gm', now())");
    await db.query("INSERT INTO class_members (class_id, user_id, joined_at) VALUES (1, 1, now()), (2, 2, now())");
    const { status, body: { id } } = await open(altus, "class");
    expect(status).toBe(201);
    expect((await altus("GET", `/api/topics/${id}`)).status).toBe(200);
    expect((await brena("GET", `/api/topics/${id}`)).status).toBe(404);
    expect((await modo("GET", `/api/topics/${id}`)).status).toBe(403);
    expect((await get(brena, "/api/forums/class")).topics).toEqual([]);
    expect((await get(brena, "/api/forums")).find((f: any) => f.id === "class")).toMatchObject({ topics: 0 });
  });

  it("dépense les smileys et refuse ceux que l'on n'a pas", async () => {
    await db.query("INSERT INTO forum_perks (user_id, kind, name, quantity) VALUES (1, 'smiley', 'poum', 2)");
    expect((await open(altus, "general", "Aïe :poum: :poum: :poum:")).status).toBe(409);
    expect((await get(altus, "/api/forums/general")).topics).toEqual([]);
    expect((await open(altus, "general", "Aïe :poum: à 12:30:00")).status).toBe(201);
    expect((await get(altus, "/api/forums/general")).perks.smileys).toEqual([{ name: "poum", quantity: 1 }]);
    expect((await open(altus, "general", ":plove:")).status).toBe(409);
  });

  it("n'accepte qu'une couleur encore valable", async () => {
    expect((await open(altus, "general", "En bleu", { color: "0" })).status).toBe(409);
    await db.query("INSERT INTO forum_perks (user_id, kind, name, expires_at) VALUES (1, 'color', '0', now() + interval '1 day'), (1, 'color', '1', now() - interval '1 day')");
    expect((await open(altus, "general", "En rouge", { color: "1" })).status).toBe(409);
    expect((await open(altus, "general", "En bleu", { color: "0" })).status).toBe(201);
  });

  it("sait montrer tous les smileys et toutes les couleurs des recettes", () => {
    const of = (type: string) => recipes.flatMap(({ result }) => new RegExp(`^${type}\\((\\w+)`).exec(result)?.[1] ?? []);
    expect([of("smiley").length, of("color").length]).toEqual([28, 8]);
    expect(of("smiley").filter((name) => !SMILEYS.some((id) => id === name))).toEqual([]);
    expect(of("color").filter((name) => !INKS[Number(name)])).toEqual([]);
    expect(splitSmileys("a :gu: b :inconnu:")).toEqual(["a ", "gu", " b :inconnu:"]);
  });

  it("laisse chacun effacer ses messages, et les modérateurs tous", async () => {
    const { body: { id } } = await open(altus);
    await post(brena, `/api/topics/${id}`, { body: "Salut !" });
    expect((await brena("DELETE", "/api/posts/1")).status).toBe(403);
    expect((await brena("DELETE", "/api/posts/2")).status).toBe(204);
    expect((await modo("DELETE", "/api/posts/1")).status).toBe(204);
    expect((await get(altus, `/api/topics/${id}`)).posts.map((p: any) => [p.body, p.removedBy])).toEqual([[null, "moderator"], [null, "author"]]);
  });

  it("ferme une discussion aux joueurs, pas aux modérateurs", async () => {
    const { body: { id } } = await open(altus);
    expect(await post(altus, `/api/topics/${id}/state`, { pinned: true, locked: true })).toBe(403);
    expect(await post(modo, `/api/topics/${id}/state`, { pinned: true, locked: true })).toBe(204);
    expect(await post(altus, `/api/topics/${id}`, { body: "Dommage" })).toBe(409);
    expect(await post(modo, `/api/topics/${id}`, { body: "C'est fini" })).toBe(204);
  });

  it("montre la dernière page d'une longue discussion", async () => {
    const { body: { id } } = await open(altus);
    await db.query("INSERT INTO posts (topic_id, user_id, body) SELECT $1, 2, 'Réponse ' || n FROM generate_series(1, 30) n", [id]);
    const last = await get(altus, `/api/topics/${id}`);
    expect([last.page, last.pages, last.posts.at(-1).body]).toEqual([3, 3, "Réponse 30"]);
    expect((await get(altus, `/api/topics/${id}?page=1`)).posts).toHaveLength(15);
  });

  it("garde les réponses quand un compte disparaît", async () => {
    const { body: { id } } = await open(altus);
    await db.query("DELETE FROM users WHERE id = 1");
    expect((await get(brena, `/api/topics/${id}`)).posts).toMatchObject([{ body: "Bonjour à tous", author: null }]);
  });
});

describe("Messages privés", () => {
  const send = (call: Call, to: string, body = "Bonjour") => post(call, "/api/messages", { to, subject: "Coucou", body });

  it("arrive non lu, puis se lit et se supprime de chaque côté", async () => {
    expect(await send(altus, "brena")).toBe(204);
    expect((await get(brena, "/api/me")).unread).toBe(1);
    const { messages: [mail] } = await get(brena, "/api/messages");
    expect(mail).toMatchObject({ other: "Altus", subject: "Coucou", read: false, sent: false });
    expect((await get(brena, `/api/messages/${mail.id}`)).body).toBe("Bonjour");
    expect((await get(brena, "/api/me")).unread).toBe(0);
    expect((await modo("GET", `/api/messages/${mail.id}`)).status).toBe(404);
    expect((await brena("DELETE", `/api/messages/${mail.id}`)).status).toBe(204);
    expect((await get(altus, "/api/messages?box=sent")).messages).toMatchObject([{ other: "Brena", sent: true }]);
    await altus("DELETE", `/api/messages/${mail.id}`);
    expect((await db.query("SELECT 1 FROM messages")).rowCount).toBe(0);
  });

  it("lire son propre envoi ne le marque pas comme lu", async () => {
    await send(altus, "Brena");
    await altus("GET", "/api/messages/1");
    expect((await get(brena, "/api/me")).unread).toBe(1);
  });

  it("refuse un inconnu, soi-même, et l'abus", async () => {
    expect(await send(altus, "Personne")).toBe(404);
    expect(await send(altus, "Altus")).toBe(409);
    await db.query("INSERT INTO messages (sender_id, recipient_id, subject, body) SELECT 1, 2, 'x', 'x' FROM generate_series(1, 30)");
    expect(await send(altus, "Brena")).toBe(429);
  });

  it("respecte un blocage jusqu'à sa levée", async () => {
    await post(brena, "/api/blocks", { username: "Altus", blocked: true });
    expect(await send(altus, "Brena")).toBe(403);
    expect((await get(brena, "/api/messages")).blocked).toEqual(["Altus"]);
    await post(brena, "/api/blocks", { username: "Altus", blocked: false });
    expect(await send(altus, "Brena")).toBe(204);
  });
});

describe("Modération", () => {
  it("n'est ouverte qu'aux modérateurs", async () => {
    expect((await altus("GET", "/api/moderation")).status).toBe(403);
    expect(await post(altus, "/api/moderation/mute", { username: "Brena", days: 1 })).toBe(403);
    expect((await modo("GET", "/api/moderation")).status).toBe(200);
    expect((await get(modo, "/api/me")).moderator).toBe(true);
  });

  it("réduit un joueur au silence, puis lui rend la parole", async () => {
    expect(await post(modo, "/api/moderation/mute", { username: "altus", days: 2 })).toBe(204);
    const topic = { title: "Moi", body: "Je parle" };
    expect(await post(altus, "/api/forums/general", topic)).toBe(403);
    expect(await post(altus, "/api/messages", { to: "Brena", subject: "Moi", body: "Je parle" })).toBe(403);
    expect((await get(modo, "/api/moderation")).muted).toMatchObject([{ username: "Altus" }]);
    await post(modo, "/api/moderation/mute", { username: "Altus", days: 0 });
    expect(await post(altus, "/api/forums/general", topic)).toBe(201);
    expect(await post(modo, "/api/moderation/mute", { username: "Modo", days: 1 })).toBe(409);
  });

  it("reçoit les signalements, et les classe ensemble", async () => {
    await post(altus, "/api/forums/general", { title: "Vilain", body: "Gros mot" });
    await post(altus, "/api/messages", { to: "Brena", subject: "Vilain", body: "Autre gros mot" });
    expect(await post(altus, "/api/posts/1/report", { reason: "Moi" })).toBe(409);
    expect(await post(altus, "/api/messages/1/report", { reason: "Moi" })).toBe(409);
    for (const call of [brena, brena, modo]) expect(await post(call, "/api/posts/1/report", { reason: "Grossier" })).toBe(204);
    expect(await post(brena, "/api/messages/1/report", { reason: "Grossier" })).toBe(204);
    const { reports } = await get(modo, "/api/moderation");
    expect(reports.map((r: any) => [r.reporter, r.author, r.body])).toEqual([["Brena", "Altus", "Gros mot"], ["Modo", "Altus", "Gros mot"], ["Brena", "Altus", "Autre gros mot"]]);
    await post(modo, `/api/moderation/reports/${reports[0].id}/close`);
    expect((await get(modo, "/api/moderation")).reports).toMatchObject([{ body: "Autre gros mot" }]);
  });
});

describe("Articles et petites annonces", () => {
  const article = { kind: "article", rubric: 1, title: "Bien jouer", body: "Il faut réfléchir." };
  const ad = { kind: "ad", days: 2, body: "Échange plumes contre crapauds." };
  const gold = async () => (await get(altus, "/api/me")).gold;
  const compose = (day: string) => transaction(db, (tx) => composeEdition(tx, day));
  const read = (day: string) => transaction(db, async (tx) => ({ article: await readFrontPage(tx, day), ads: await readAds(tx, day) }));
  async function submitted(call: Call, draft: object) {
    const { status, body: { id } } = await call("POST", "/api/press", draft);
    expect(status).toBe(201);
    expect(await post(call, `/api/press/${id}/submit`)).toBe(204);
    return id;
  }

  it("un article accepté fait la une de l'édition suivante, et y reste faute de mieux", async () => {
    const id = await submitted(altus, article);
    expect(await post(altus, `/api/moderation/press/${id}`, { accept: true })).toBe(403);
    expect(await post(modo, `/api/moderation/press/${id}`, { accept: true })).toBe(204);
    expect(await post(modo, `/api/moderation/press/${id}`, { accept: true })).toBe(409);
    await compose("2027-03-01");
    await compose("2027-03-01");
    for (const day of ["2027-03-01", "2027-03-05"]) expect((await read(day)).article).toMatchObject({ title: "Bien jouer", author: "Altus", publishedOn: "2027-03-01" });
    expect((await read("2027-02-28")).article).toBeNull();
    const { messages } = await get(altus, "/api/messages");
    expect(messages.map((m: any) => m.subject)).toEqual(["Guildian Express : article publié", "Guildian Express : article accepté"]);
    expect(messages[0].fromGame).toBe(true);
  });

  it("publie un seul article par jour, dans l'ordre des accords", async () => {
    for (const title of ["Un", "Deux"]) await post(modo, `/api/moderation/press/${await submitted(altus, { ...article, title })}`, { accept: true });
    await compose("2027-03-01");
    expect((await read("2027-03-01")).article?.title).toBe("Un");
    await compose("2027-03-02");
    expect((await read("2027-03-02")).article?.title).toBe("Deux");
  });

  it("une annonce se paie, paraît le nombre de jours voulu", async () => {
    await give({ gold: 1500 });
    const id = await submitted(altus, ad);
    expect(await gold()).toBe(100);
    await post(modo, `/api/moderation/press/${id}`, { accept: true });
    await compose("2027-03-01");
    expect((await read("2027-03-01")).ads).toMatchObject([{ body: ad.body, author: "Altus", className: null }]);
    expect((await read("2027-03-02")).ads).toHaveLength(1);
    expect((await read("2027-03-03")).ads).toEqual([]);
    await altus("DELETE", `/api/press/${id}`);
    expect(await gold()).toBe(100);
  });

  it("une annonce refusée est remboursée, corrigée puis proposée à nouveau", async () => {
    const { body: { id } } = await altus("POST", "/api/press", ad);
    expect(await post(altus, `/api/press/${id}/submit`)).toBe(409);
    await give({ gold: 1400 });
    expect(await post(altus, `/api/press/${id}/submit`)).toBe(204);
    expect(await post(altus, `/api/press/${id}`, ad)).toBe(409);
    await post(modo, `/api/moderation/press/${id}`, { accept: false, refusal: 1, note: "Relisez-vous." });
    expect(await gold()).toBe(1400);
    expect((await get(altus, "/api/messages/1")).body).toContain("Orthographe / Grammaire Relisez-vous.");
    expect(await post(altus, `/api/press/${id}/submit`)).toBe(409);
    expect(await post(altus, `/api/press/${id}`, { ...ad, days: 1 })).toBe(204);
    expect(await post(altus, `/api/press/${id}/submit`)).toBe(204);
    expect(await gold()).toBe(700);
    // Taken back before the committee's answer, it is returned only once.
    expect((await altus("DELETE", `/api/press/${id}`)).status).toBe(204);
    expect((await altus("DELETE", `/api/press/${id}`)).status).toBe(404);
    expect(await gold()).toBe(1400);
    await expectBalancedLedger();
  });

  it("limite les textes à lire, et protège ceux des autres", async () => {
    const ids = [await submitted(altus, article), await submitted(altus, article), await submitted(altus, article)];
    const { body: { id } } = await altus("POST", "/api/press", article);
    expect(await post(altus, `/api/press/${id}/submit`)).toBe(409);
    expect((await brena("DELETE", `/api/press/${ids[0]}`)).status).toBe(404);
    expect(await post(altus, "/api/press", { ...article, title: "x".repeat(41) })).toBe(400);
    expect(await post(altus, "/api/press", { ...ad, days: 4 })).toBe(400);
  });

  it("un modérateur retire un texte paru", async () => {
    const id = await submitted(altus, article);
    expect((await modo("DELETE", `/api/press/${id}`)).status).toBe(404);
    await post(modo, `/api/moderation/press/${id}`, { accept: true });
    await compose("2027-03-01");
    expect((await modo("DELETE", `/api/press/${id}`)).status).toBe(204);
    expect((await read("2027-03-01")).article).toBeNull();
  });

  it("le coffre d'une classe paie ses annonces, sur ordre d'un scribe", async () => {
    await db.query("INSERT INTO classes (name, school, gold, created_at) VALUES ('Les Fioles', 'ap', 1500, now())");
    await db.query("INSERT INTO class_members (class_id, user_id, joined_at) VALUES (1, 1, now()), (1, 2, now())");
    expect(await post(altus, "/api/press", { ...ad, forClass: true })).toBe(403);
    await db.query("UPDATE class_members SET rights = '{scribe}' WHERE user_id = 1");
    const id = await submitted(altus, { ...ad, forClass: true });
    const chest = async () => (await db.query("SELECT gold FROM classes")).rows[0].gold;
    expect(await chest()).toBe(100);
    expect((await get(brena, "/api/class")).log).toMatchObject([{ kind: "ad", gold: 1400, author: "Altus" }]);
    expect((await brena("DELETE", `/api/press/${id}`)).status).toBe(403);
    await post(modo, `/api/moderation/press/${id}`, { accept: false });
    expect(await chest()).toBe(1500);
  });
});

it("l'export des données contient les textes du joueur", async () => {
  await post(altus, "/api/forums/general", { title: "Moi", body: "Mon message" });
  await post(altus, "/api/messages", { to: "Brena", subject: "Coucou", body: "Bonjour" });
  await post(altus, "/api/press", { kind: "article", rubric: 0, title: "Titre", body: "Texte" });
  expect(await get(altus, "/api/me/export")).toMatchObject({ topicsAndPosts: [{ body: "Mon message" }], messages: [{ recipient: "Brena" }], press: [{ title: "Titre" }] });
});
