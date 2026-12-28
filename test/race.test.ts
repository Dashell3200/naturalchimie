import { french } from "./french.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { School } from "@naturalchimie/common/schools.ts";
import { raceAt } from "../source/server/src/models/classes/race.ts";
import { contribute, drawObjective, isAccepted, isComplete, knowledgeBlocker, knowledgeById, knowledges, maxSteps, powerOf, reachedRewards, spyOn, wheelRewards, type Learned } from "../source/server/src/models/classes/raceRules.ts";
import { recipeById } from "../source/server/src/models/world/recipes.ts";
import { transaction } from "../source/server/src/core/db.ts";
import { change } from "../source/server/src/models/player/wallet.ts";
import { db, expectBalancedLedger, finishedGame, player, type Call } from "./server.ts";

const RACE = new Date("2026-12-28T12:00:00Z");
const TRUCE = new Date("2027-01-17T12:00:00Z");
const NEXT_RACE = new Date("2027-01-25T12:00:00Z");
const SEASON = raceAt(RACE).season;
const ELEMENT = "Elt(4)";

const nothing: Learned = { points: {}, spied: null };
const knowing = (points: Record<string, number>): Learned => ({ points, spied: null });
/** Reproducible sequence of random values. */
const seeded = (seed = 1) => (n: number) => (seed = (seed * 48271) % 2147483647) % n;

describe("règles de la lutte", () => {
  it("demande des objectifs de plus en plus gros", () => {
    const size = (level: number, members = 5) => {
      const { needs } = drawObjective({ level, members, school: "ap", learned: nothing }, seeded(level));
      expect(new Set(needs.map((n) => n.item)).size).toBe(needs.length);
      expect(needs.every((n) => n.quantity >= 1 && n.given === 0)).toBe(true);
      return needs;
    };
    expect(size(1)).toHaveLength(10);
    expect(size(36)).toHaveLength(12);
    const total = (level: number, members: number) => size(level, members).reduce((sum, n) => sum + n.quantity, 0);
    expect(total(1, 15)).toBeGreaterThan(2 * total(1, 5));
  });

  it("n'accepte que ce qui est demandé, sans dépasser", () => {
    const needs = [{ item: ELEMENT, quantity: 5, given: 3 }];
    const result = contribute(needs, { [ELEMENT]: 4, "Elt(5)": 2 }, 3, "ap", nothing, seeded());
    expect(result).toMatchObject({ used: { [ELEMENT]: 2 }, payments: 0, given: { [ELEMENT]: 2 }, powers: [] });
    expect(isComplete(result.needs)).toBe(true);
    expect(needs[0].given).toBe(3);
  });

  it("applique les savoirs d'échange", () => {
    const needs = [{ item: "Elt(9)", quantity: 1, given: 0 }, { item: "Elt(2)", quantity: 3, given: 0 }];
    expect(isAccepted("Pa", needs, nothing)).toBe(false);
    expect(contribute(needs, { Pa: 5 }, 0, "sk", knowing({ vigor: 1 }), seeded())).toMatchObject({ used: { Pa: 2 }, given: { "Elt(2)": 3 }, powers: ["vigor"] });
    // A bribe pays for the rarest element first.
    expect(contribute(needs, {}, 1, "ap", knowing({ bakch: 1 }), seeded())).toMatchObject({ payments: 1, given: { "Elt(9)": 1 } });
    const random = contribute([{ item: "Elt(2)", quantity: 50, given: 0 }], { "Dynamit(0)": 2 }, 0, "jz", knowing({ random: 1 }), seeded());
    expect(random).toMatchObject({ used: { "Dynamit(0)": 2 }, powers: ["random"] });
  });

  it("ouvre l'arbre ligne par ligne", () => {
    const blocker = (id: string, learned: Learned, earned: number) => french(knowledgeBlocker(knowledgeById.get(id)!, learned, earned));
    expect(blocker("jk", nothing, 1)).toBeNull();
    expect(blocker("jk", knowing({ jk: 1 }), 1)).toContain("maximum");
    expect(blocker("gugive", nothing, 4)).toContain("Recours en grâce");
    expect(blocker("gugive", knowing({ jk: 1 }), 3)).toContain("4 points");
    expect(blocker("gugive", knowing({ jk: 1 }), 4)).toBeNull();
    // Only one of the previous knowledges is enough, the school's one.
    expect(blocker("spy", knowing({ catz: 3 }), 8)).toBeNull();
    expect(blocker("score", knowing({ bonus: 1 }), 30)).toBeNull();
    for (let i = 1; i < 30; i++) expect(knowledgeById.get(spyOn("ap", seeded(i)))!.school).not.toBe("ap");
  });

  it("atteint les paliers posés sur chaque ligne", () => {
    expect(reachedRewards([1, 0, 0])).toEqual([]);
    expect(reachedRewards([2, 1, 0]).map((r) => r.id)).toEqual(["sa", "repsca"]);
    expect(reachedRewards([14, 14, 14])).toHaveLength(wheelRewards.length);
    expect([1, 2, 3, 4].map(maxSteps)).toEqual([14, 9, 5, 2]);
  });
});

describe("lutte des classes", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: RACE }));
  afterEach(() => void vi.useRealTimers());

  const NAMES = ["Altus", "Bella", "Carlo", "Diane", "Ernest"];
  const userId = async (name: string) => (await db.query("SELECT id FROM users WHERE username = $1", [name])).rows[0].id as number;
  /** Class of five members whose first person has all the rights, formed before the race. */
  async function team({ names = NAMES, name = "Les Potions", school = "ap" as School } = {}) {
    const calls: Call[] = [];
    const { rows: [{ id }] } = await db.query("INSERT INTO classes (name, school, created_at) VALUES ($1, $2, '2026-11-01') RETURNING id", [name, school]);
    for (const [i, username] of names.entries()) {
      calls.push(await player(username));
      const user = await userId(username);
      await db.query("UPDATE players SET school = $2, grade = 3, place_id = 'kirvie' WHERE user_id = $1", [user, school]);
      await db.query("INSERT INTO class_members (user_id, class_id, rights, joined_at) VALUES ($1, $2, $3, '2026-11-01')", [user, id, i === 0 ? ["delegate"] : []]);
    }
    return { id: id as number, calls, boss: calls[0] };
  }
  async function own(name: string, items: Record<string, number>) {
    const user = await userId(name);
    await transaction(db, (tx) => change(tx, user, items, "test"));
  }
  const race = async (call: Call) => (await call("GET", "/api/class/race")).body;
  const me = async (call: Call) => (await call("GET", "/api/me")).body;
  const logOf = async (call: Call) => (await call("GET", "/api/class")).body.log;
  const post = async (call: Call, path: string, body?: object) => {
    const { status, body: answer } = await call("POST", `/api/class/${path}`, body);
    return status < 300 ? status : answer.error;
  };
  const edit = async (columns: Record<string, unknown>) => {
    const names = Object.keys(columns);
    const { rowCount } = await db.query(`UPDATE class_races SET ${names.map((n, i) => `${n} = $${i + 1}`).join(", ")}`, names.map((n) => (n === "needs" ? JSON.stringify(columns[n]) : columns[n])));
    expect(rowCount).toBeGreaterThan(0);
  };
  const need = (item = ELEMENT, quantity = 5, given = 0) => ({ item, quantity, given });

  it("ne commence qu'à cinq membres et pendant la lutte", async () => {
    const { boss } = await team({ names: NAMES.slice(0, 4) });
    expect(await race(boss)).toMatchObject({ state: null, blocked: expect.stringContaining("5 membres") });
    expect(await post(boss, "race/give", { level: 0, items: { [ELEMENT]: 1 } })).toContain("5 membres");
    vi.setSystemTime(TRUCE);
    expect(await post(boss, "race/give", { level: 0, items: { [ELEMENT]: 1 } })).toContain("pas de lutte");
  });

  it("remplit l'objectif au puits et passe au suivant", async () => {
    const { boss, calls } = await team();
    expect((await race(boss)).state).toMatchObject({ level: 0, wheels: 0, points: 0 });
    await edit({ needs: [need()] });
    await own("Altus", { [ELEMENT]: 3 });
    await own("Bella", { [ELEMENT]: 9 });
    await db.query("UPDATE players SET place_id = 'agoraa' WHERE user_id = $1", [await userId("Altus")]);
    expect(await post(boss, "race/give", { level: 0, items: { [ELEMENT]: 3 } })).toContain("Donjon K");
    await db.query("UPDATE players SET place_id = 'kirvie'");
    expect((await race(boss)).state.objective).toMatchObject({ atWell: true, offers: { [ELEMENT]: 3 } });
    expect(await post(boss, "race/give", { level: 0, items: { [ELEMENT]: 4 } })).toContain("pas");
    // The well gives back what is of no use.
    expect((await boss("POST", "/api/class/race/give", { level: 0, items: { "Elt(28)": 1 } })).body).toEqual({ given: {}, used: {}, prize: null });
    expect((await boss("POST", "/api/class/race/give", { level: 0, items: { [ELEMENT]: 3 } })).body).toEqual({ given: { [ELEMENT]: 3 }, prize: null, used: { [ELEMENT]: 3 } });
    expect((await calls[1]("POST", "/api/class/race/give", { level: 0, items: { [ELEMENT]: 9 } })).body).toEqual({ given: { [ELEMENT]: 2 }, prize: "knowledge", used: { [ELEMENT]: 2 } });
    // The surplus stays with the player, and a donation made on an outdated page is refused.
    expect((await db.query("SELECT quantity FROM inventory_items WHERE item = $1 AND quantity > 0", [ELEMENT])).rows).toEqual([{ quantity: 7 }]);
    expect(await post(calls[1], "race/give", { level: 0, items: { [ELEMENT]: 1 } })).toContain("autre membre");
    expect((await race(boss)).state).toMatchObject({ level: 1, points: 1, wheels: 0 });
    expect((await logOf(boss)).map((l: any) => l.kind)).toEqual(["completed", "given", "given"]);
    await edit({ needs: [need()] });
    await post(calls[1], "race/give", { level: 1, items: { [ELEMENT]: 5 } });
    expect((await race(boss)).state).toMatchObject({ level: 2, points: 1, wheels: 1 });
    expect((await boss("GET", "/api/race")).body).toMatchObject({ schools: [{ school: "ap", points: 50, rank: 1 }, { rank: 4 }, { rank: 4 }, { rank: 4 }], classes: [{ name: "Les Potions", level: 2, rank: 1 }] });
    await expectBalancedLedger();
  });

  it("refuse un ingrédient inconnu, même s'il ressemble à un vrai", async () => {
    const { boss } = await team();
    await race(boss);
    expect((await boss("POST", "/api/class/race/give", { level: 0, items: { "Elt(0016)": 1 } })).status).toBe(422);
  });

  it("ne compte qu'une fois deux dons simultanés", async () => {
    const { boss, calls } = await team();
    await race(boss);
    await edit({ needs: [need()] });
    await own("Altus", { [ELEMENT]: 5 });
    await own("Bella", { [ELEMENT]: 5 });
    const answers = await Promise.all([boss, calls[1]].map((c) => post(c, "race/give", { level: 0, items: { [ELEMENT]: 5 } })));
    expect(answers.filter((a) => a === 200)).toHaveLength(1);
    expect((await race(boss)).state.level).toBe(1);
    await expectBalancedLedger();
  });

  it("place les points de savoir", async () => {
    const { boss, calls } = await team();
    await race(boss);
    expect(await post(boss, "race/knowledge", { id: "jk" })).toContain("pas de point");
    await edit({ knowledge_points: 2, knowledge_earned: 9 });
    expect(await post(calls[1], "race/knowledge", { id: "jk" })).not.toBe(204);
    expect(await post(boss, "race/knowledge", { id: "vigor" })).toContain("école");
    expect(await post(boss, "race/knowledge", { id: "spy" })).toContain("Bakchich");
    await edit({ knowledge: { bakch: 3 } });
    expect(await post(boss, "race/knowledge", { id: "spy" })).toBe(204);
    const { state } = await race(boss);
    expect(state).toMatchObject({ points: 1, spied: { id: expect.any(String) } });
    expect(state.tree).toHaveLength(knowledges.filter((k) => !k.school || k.school === "ap").length);
  });

  it("achète et utilise un joker", async () => {
    const { boss, id } = await team();
    await race(boss);
    expect(await post(boss, "race/joker/buy")).toContain("kubors");
    await db.query("UPDATE classes SET gold = 13000 WHERE id = $1", [id]);
    expect(await post(boss, "race/joker/buy")).toBe(204);
    expect(await post(boss, "race/joker/buy")).toContain("autre joker");
    expect((await race(boss)).gold).toBe(500);
    await edit({ needs: [need(), need("Elt(5)")] });
    expect(await post(boss, "race/joker/use")).toContain("une sorte");
    await edit({ needs: [need(), need("Elt(5)", 5, 5)] });
    expect(await post(boss, "race/joker/use")).toBe(204);
    expect((await race(boss)).state).toMatchObject({ level: 1, jokers: { owned: 0 } });
  });

  it("utilise les actions spéciales une fois par objectif", async () => {
    const { boss, calls, id } = await team();
    await race(boss);
    expect(await post(boss, "race/action", { id: "exch" })).toContain("pas ce savoir");
    await edit({ knowledge: { exch: 2, cancel: 1, gugive: 5, scgive: 3, bours: 1, tp: 1 }, wheels: 20, needs: [need(ELEMENT, 9), need("Elt(5)"), need("Dynamit(0)"), need("Elt(6)")] });
    expect(await post(calls[1], "race/action", { id: "exch" })).not.toBe(204);
    expect(await post(boss, "race/action", { id: "exch" })).toBe(204);
    expect(await post(boss, "race/action", { id: "exch" })).toContain("déjà servi");
    expect(await post(boss, "race/action", { id: "cancel", item: "Elt(5)" })).toContain("objet magique");
    expect(await post(boss, "race/action", { id: "cancel", item: "Dynamit(0)" })).toBe(204);
    expect(await post(boss, "race/action", { id: "bours" })).toContain("kubors");
    expect(await post(boss, "race/action", { id: "gugive", item: ELEMENT })).toContain("réputation Guilde");
    await db.query("UPDATE reputations SET points = 0");
    const user = await userId("Altus");
    for (const school of ["gu", "ap"]) {
      await db.query("INSERT INTO reputations (user_id, school, points) VALUES ($1, $2, 900) ON CONFLICT (user_id, school) DO UPDATE SET points = 900", [user, school]);
    }
    expect(await post(boss, "chest/reputation", { target: "guild", points: 901 })).toContain("assez");
    expect(await post(boss, "chest/reputation", { target: "guild", points: 900 })).toBe(204);
    expect(await post(boss, "chest/reputation", { target: "school", points: 900 })).toBe(204);
    expect(await post(boss, "race/action", { id: "gugive", item: ELEMENT })).toBe(204);
    expect(await post(boss, "race/action", { id: "scgive", item: "Elt(5)" })).toBe(204);
    expect((await race(boss)).state).toMatchObject({ points: 1, objective: { needs: [{ item: ELEMENT, quantity: 4 }, { item: "Elt(6)" }] } });
    // The teleporter serves everyone, twice per day and per class.
    expect(await post(calls[1], "race/action", { id: "tp" })).toContain("déjà au puits");
    await db.query("UPDATE players SET place_id = 'agoraa'");
    expect(await post(calls[1], "race/action", { id: "tp" })).toBe(204);
    expect((await me(calls[1])).place).toContain("Donjon");
    expect(await post(boss, "race/action", { id: "tp" })).toBe(204);
    expect(await post(calls[2], "race/action", { id: "tp" })).toContain("aujourd'hui");
    expect((await db.query("SELECT gold FROM classes WHERE id = $1", [id])).rows[0].gold).toBe(0);
  });

  it("remet les cadeaux des savoirs à chaque membre", async () => {
    const { boss, calls } = await team();
    await race(boss);
    await edit({ knowledge: { pa: 1, pride: 1 }, needs: [need()] });
    await own("Altus", { [ELEMENT]: 5 });
    await post(boss, "race/give", { level: 0, items: { [ELEMENT]: 5 } });
    const { notices } = await me(calls[4]);
    expect(notices).toMatchObject([{ title: "Lutte des classes", items: { Pa: powerOf(knowing({ pa: 1 }), "pa") } }]);
    expect((await me(calls[4])).notices).toEqual([]);
    await expectBalancedLedger();
  });

  it("double la dernière partie et la dernière recette", async () => {
    const { boss, id } = await team();
    await race(boss);
    await db.query("INSERT INTO class_items VALUES ($1, 'Sct(actpl)', 2), ($1, 'Sct(actrec)', 1)", [id]);
    expect(await post(boss, "race/double", { what: "play" })).toContain("Jouez");
    expect(await post(boss, "race/double", { what: "brew" })).toContain("recette");
    await db.query("UPDATE players SET place_id = 'agoraa'");
    const play = (await boss("POST", "/api/plays")).body;
    const { gains } = (await boss("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: finishedGame(play).actions })).body;
    // The database keeps its clock: the play must date from this race.
    await db.query("UPDATE plays SET ended_at = $1", [RACE]);
    const elements = Object.fromEntries(Object.entries(gains.items).filter(([item]) => item.startsWith("Elt(")));
    expect((await boss("POST", "/api/class/race/double", { what: "play" })).body).toEqual({ items: elements });
    expect(await post(boss, "race/double", { what: "play" })).toContain("déjà");
    await db.query(`UPDATE players SET last_brew = '{"item":"Elt(6)","quantity":2}'`);
    expect((await boss("POST", "/api/class/race/double", { what: "brew" })).body).toEqual({ items: { "Elt(6)": 2 } });
    expect((await race(boss)).doublers).toEqual({ play: 1, brew: 0 });
    await expectBalancedLedger();
  });

  it("classe les classes et les écoles à la fin, une seule fois", async () => {
    const first = await team();
    const second = await team({ names: ["Fanny", "Gaspard", "Hugo", "Irene", "Jules"], name: "Les Fioles", school: "gm" });
    await race(first.boss);
    await race(second.boss);
    await db.query("UPDATE class_races SET level = 3, wheels = 4, school_points = 75, last_completed_at = $2 WHERE class_id = $1", [first.id, RACE]);
    await db.query("UPDATE class_races SET level = 5, wheels = 1, jokers = 1, school_points = 125, knowledge = '{\"corrup\":1}', last_completed_at = $2 WHERE class_id = $1", [second.id, RACE]);
    await db.query("INSERT INTO class_items VALUES ($1, 'Sct(actpl)', 2)", [first.id]);
    vi.setSystemTime(TRUCE);
    await Promise.all([race(first.boss), race(second.boss), first.boss("GET", "/api/race")]);
    const corrupted = 1 + 5 + powerOf(knowing({ corrup: 1 }), "corrup");
    expect((await race(first.boss)).state).toMatchObject({ rank: 2, wheels: 9, schoolRank: 2, maxSteps: 9, objective: null });
    expect((await race(second.boss)).state).toMatchObject({ rank: 1, wheels: corrupted, schoolRank: 1, maxSteps: 14, jokers: { owned: 0 } });
    expect((await first.boss("GET", `/api/classes/${second.id}`)).body).toMatchObject({ victories: 1, grade: 10 });
    expect((await race(first.boss)).doublers).toEqual({ play: 0, brew: 0 });
    expect((await logOf(first.boss)).filter((l: any) => l.kind === "ranked")).toMatchObject([{ author: null, details: { rank: 2, wheels: 5 } }]);
    // The next race starts from zero.
    vi.setSystemTime(NEXT_RACE);
    expect((await race(first.boss)).state).toMatchObject({ level: 0, wheels: 0, earned: 0 });
  });

  it("attend un don de dernière seconde avant de classer", async () => {
    const { id, boss } = await team();
    await race(boss);
    const giving = await db.connect();
    await giving.query("BEGIN");
    await giving.query("SELECT 1 FROM classes WHERE id = $1 FOR UPDATE", [id]);
    vi.setSystemTime(TRUCE);
    const settled = boss("GET", "/api/race");
    await new Promise((resolve) => setTimeout(resolve, 300));
    await giving.query("UPDATE class_races SET level = 1, last_completed_at = $2 WHERE class_id = $1", [id, RACE]);
    await giving.query("COMMIT");
    giving.release();
    await settled;
    expect((await race(boss)).state.rank).toBe(1);
  });

  it("échange les rouages contre des récompenses, puis les distribue", async () => {
    const { boss, calls, id } = await team();
    await race(boss);
    await edit({ level: 4, wheels: 40, school_points: 100, last_completed_at: RACE });
    const lines = [9, 8, 10];
    expect(await post(boss, "race/wheels", { lines })).toContain("trêve");
    // Arrived during the race without having lived through a whole objective: no reward.
    await db.query("UPDATE class_members SET joined_at = $2 WHERE user_id = $1", [await userId("Ernest"), RACE]);
    vi.setSystemTime(TRUCE);
    expect(await post(calls[1], "race/wheels", { lines })).not.toBe(204);
    expect(await post(boss, "race/wheels", { lines: [1, 0, 0] })).toContain("aucune récompense");
    expect(await post(boss, "race/wheels", { lines: [14, 14, 14] })).toBe(204);
    expect(await post(boss, "race/wheels", { lines: [14, 14, 14] })).toContain("rouages");
    const { prizes, receivers } = await race(boss);
    expect(receivers).toEqual(["Altus", "Bella", "Carlo", "Diane"]);
    // One, four, then one chronium per member.
    expect(prizes.find((p: any) => p.item === "Elt(28)").quantity).toBe(10);
    const count = (secret: boolean) => prizes.filter((p: any) => p.isRecipe && recipeById.get(p.item.slice(7, -1))!.sources.some((s) => s.way === (secret ? "secretrace" : "race"))).reduce((sum: number, p: any) => sum + p.quantity, 0);
    expect(count(true) + count(false)).toBeGreaterThanOrEqual(15);
    const before = (await me(boss)).tokens;
    // Arrived too late for the rewards, they keep the title of the best class.
    expect((await me(calls[4])).notices).toMatchObject([{ text: expect.stringContaining("meilleure classe de la lutte") }]);
    const bella = await me(calls[1]);
    expect(bella.notices[0]).toMatchObject({ items: { "Surprise(0)": 1, "Surprise(1)": 1 }, rewards: expect.arrayContaining(["6 pyrams"]) });
    expect(before).toBeGreaterThanOrEqual(6);

    expect(await post(boss, "race/award", { item: "Elt(28)", username: "Ernest" })).toContain("pendant la lutte");
    expect(await post(boss, "race/award", { item: "Elt(28)", username: "Bella" })).toBe(204);
    expect((await me(calls[1])).notices).toMatchObject([{ items: { "Elt(28)": 1 } }]);
    const recipe = prizes.find((p: any) => p.isRecipe);
    expect(await post(boss, "race/award", { item: recipe.item, username: "Carlo" })).toBe(204);
    expect(await post(boss, "race/award", { item: recipe.item, username: "Carlo" })).toContain("connaît déjà");
    expect((await me(calls[2])).notices[0].rewards).toContain(recipe.name);
    expect((await logOf(boss))[0]).toMatchObject({ kind: "awarded", target: "Carlo", details: { award: recipe.name } });
    expect((await db.query("SELECT count(*)::int AS n FROM gifts g JOIN class_members USING (user_id) WHERE class_id = $1", [id])).rows[0].n).toBeGreaterThan(0);
    await expectBalancedLedger();
  });

  it("limite les rouages selon le rang de l'école", async () => {
    const { boss } = await team();
    await race(boss);
    await edit({ level: 1, wheels: 20, last_completed_at: RACE });
    vi.setSystemTime(TRUCE);
    await race(boss);
    await db.query("UPDATE races SET school_ranks = '{\"ap\":4}' WHERE season = $1", [SEASON]);
    expect(await post(boss, "race/wheels", { lines: [3, 0, 0] })).toContain("bien classée");
    expect(await post(boss, "race/wheels", { lines: [2, 0, 0] })).toBe(204);
  });
});
