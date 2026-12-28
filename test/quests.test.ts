import { afterEach, describe, expect, it, vi } from "vitest";
import { SCHOOLS } from "@naturalchimie/common/schools.ts";
import { Game, maxCol } from "@naturalchimie/common/engine/game.ts";
import type { Goal } from "@naturalchimie/common/engine/goals.ts";
import { transaction } from "../source/server/src/core/db.ts";
import { dialogById, giverPlace, goalPlace } from "../source/server/src/models/quests/dialogData.ts";
import { isQuestObject } from "../source/server/src/models/world/items.ts";
import { openPlaces } from "../source/server/src/models/world/places.ts";
import { HOMEMADE } from "../source/server/src/models/player/progress.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { recordPlay } from "../source/server/src/models/quests/quests.ts";
import { isPlayGoal, openGoals, questById, quests, type Progress, type QuestGoal } from "../source/server/src/models/quests/questSteps.ts";
import { occupied } from "@naturalchimie/common/engine/grid.ts";
import { encodeDrop, replay } from "@naturalchimie/common/engine/replay.ts";
import { recipeById, recipes } from "../source/server/src/models/world/recipes.ts";
import { changeReputation } from "../source/server/src/models/world/schools.ts";
import { db, expectBalancedLedger, give, newPlayer, player, put, restart, type Call } from "./server.ts";

const ok = async (call: Call, url: string, payload?: object) => {
  const { status, body } = await call("POST", url, payload);
  if (status >= 300) throw new Error(`${url} ${JSON.stringify(payload)} : ${status} ${body?.error}`);
  return body;
};

/** The test goes faster than the request limit: a new application resets it to zero. */
const unlimited = (call: Call): Call => async (...args) => {
  const reply = await call(...args);
  if (reply.status !== 429) return reply;
  await restart();
  return call(...args);
};

/** Answers already tried. `blowUp` changes the final choice of the « skatg » quest, which opens two different sequels. */
type Tried = { times: Map<string, number>; blowUp: boolean };

/** Answers the character, trying first the answers never chosen. */
async function talk(call: Call, dialog: string, { times, blowUp }: Tried) {
  const last = blowUp && dialog === "skatga";
  let reply = await ok(call, "/api/talk", { dialog });
  while (reply.view?.choices.length) {
    const { choices, text } = reply.view;
    const key = (id: string) => `${reply.view.dialog}/${text}/${id}`;
    const count = (id: string) => times.get(key(id)) ?? 0;
    const choice = choices.reduce((a: any, b: any) => (count(b.id) < count(a.id) || (last && count(b.id) === count(a.id)) ? b : a));
    times.set(key(choice.id), count(choice.id) + 1);
    reply = await ok(call, "/api/talk/answer", { choice: choice.id });
  }
  return reply;
}

const kingdom = async (call: Call) => {
  const { status, body } = await call("GET", "/api/kingdom");
  if (status !== 200) throw new Error(`royaume : ${status} ${body?.error}`);
  return body;
};
const current = async () => (await db.query<{ quest: string; progress: Progress }>("SELECT quest, progress FROM player_quests WHERE user_id = 1 AND current")).rows[0];
const isDone = async (quest: string) => (await db.query("SELECT 1 FROM quests_done WHERE user_id = 1 AND quest = $1", [quest])).rowCount === 1;

const elementOf = (id: string) => Number(/^Elt\((\d+)\)$/.exec(id)?.[1]);
/** Place where at least one requested element can be created, or all of them if they go together. */
function creatingPlace(goal: QuestGoal & { type: "create" }, made: Quantities = {}) {
  const wanted = Object.keys(goal.items).filter((id) => (made[id] ?? 0) < goal.items[id]).map(elementOf);
  const available = (chain: number[]) => (e: number) => e < 8 || chain.includes(e);
  const place = openPlaces.find(({ game: { chain } }) => (goal.together ? wanted.every(available(chain)) : wanted.some(available(chain))));
  if (!place) throw new Error(`aucun lieu ne permet de créer ${wanted}`);
  return place.id;
}

/** End-of-play state that fills the objective, without playing all the moves. */
function winningState(config: any, seed: string, goal: Goal) {
  const { state } = new Game(config, seed);
  switch (goal.type) {
    case "score": state.score = goal.score; break;
    case "chain": state.best = goal.index + 1; break;
    case "collect": state.rewards = { ...goal.items }; break;
    case "create": {
      const cells = Object.entries(goal.items).flatMap(([id, n]) => (config.chain.includes(elementOf(id)) ? Array(n).fill(config.chain.indexOf(elementOf(id))) : []));
      if (!cells.length || cells.length > 42) throw new Error(`objectif impossible : ${JSON.stringify(goal)}`);
      cells.forEach((cell, i) => { state.grid[Math.floor(i / 7) % state.grid.length][i % 7] = cell; });
    }
  }
  return state;
}

async function brewRecipe(call: Call, id: string, progress: Progress) {
  const recipe = recipeById.get(id)!;
  await put({ place_id: "gucaul" });
  const needs = Object.fromEntries(recipe.needs.map((n) => [n.item, n.quantity]));
  const bought = Object.fromEntries(Object.entries(needs).filter(([item]) => !progress.bag[item]));
  if (Object.keys(bought).some((item) => isQuestObject(item) && !HOMEMADE.includes(item))) throw new Error(`${id} : objet de quête introuvable, ${JSON.stringify(bought)}`);
  await give(bought);
  const outcome = await ok(call, "/api/cauldron", { ingredients: needs });
  expect(outcome).toMatchObject({ success: true, recipeId: id, forQuest: true });
}
const learn = (recipe: string) =>
  db.query("INSERT INTO player_recipes (user_id, recipe, known) VALUES (1, $1, true) ON CONFLICT (user_id, recipe) DO UPDATE SET known = true", [recipe]);

it("ne compte pas une partie commencée avant de reprendre la quête", async () => {
  const call = await newPlayer();
  const play = await ok(call, "/api/plays");
  const record = () => transaction(db, (tx) => recordPlay(tx, 1, play.id, "first", 0, winningState(play.config, play.seed, play.config.goal)));
  await db.query("UPDATE player_quests SET accepted_at = now()");
  expect(await record()).toBeNull();
  await db.query("UPDATE player_quests SET accepted_at = (SELECT started_at FROM plays)");
  expect(await record()).toMatchObject({ done: true });
});

async function doGoal(call: Call, quest: string, index: number, goal: QuestGoal, progress: Progress, tried: Tried) {
  if (isPlayGoal(goal)) {
    const place = goal.place ?? (quest === "first" ? "grenie" : goal.type === "create" ? creatingPlace(goal, progress.counts[index]) : "agoraa");
    if (!openPlaces.some((p) => p.id === place)) throw new Error(`${quest} : lieu fermé ${place}`);
    await put({ place_id: place });
    await give({ tokens: 1 });
    const play = await ok(call, "/api/plays");
    expect(play.config.goal?.type).toBe(goal.type);
    await transaction(db, (tx) => recordPlay(tx, 1, play.id, quest, index, winningState(play.config, play.seed, play.config.goal)));
    await ok(call, `/api/plays/${play.id}/abandon`);
    return;
  }
  switch (goal.type) {
    case "talk":
      await put({ place_id: goalPlace(goal)! });
      if (goal.dialog === "poumjc") await call("POST", "/api/shops/chx/buy", { product: "chxpin", quantity: 1 });
      for (const phase of Object.values(dialogById.get(goal.dialog)!.phases)) await give(phase.take ?? {});
      await talk(call, goal.dialog, tried);
      return;
    case "effect": // obtained by talking to someone else: see « explore »
      return explore(call, tried);
    case "cauldron":
      if (!goal.lent) await learn(goal.recipe);
      return brewRecipe(call, goal.recipe, progress);
    case "transmute": {
      const wanted = Object.keys(goal.items);
      const recipe = recipes.find((r) => r.result.type === "add" && wanted.includes(r.result.item) && !r.needs.some((n) => n.item.startsWith("QuestObj(")))!;
      await learn(recipe.id);
      return brewRecipe(call, recipe.id, progress);
    }
    case "use":
      await give({ ...goal.items, gold: goal.gold ?? 0 });
    // eslint-disable-next-line no-fallthrough
    case "message":
      if (goal.place) await put({ place_id: goal.place });
      await ok(call, "/api/quests/act", { quest, goal: index });
  }
}

async function finish(call: Call, quest: string, tried: Tried) {
  let stuck = 0;
  for (let steps = 0; !(await isDone(quest)); steps++) {
    await call("GET", "/api/quests");
    const active = await current();
    if (!active) continue;
    const { goals, end } = active.progress.story ?? questById.get(quest)!;
    const [index] = openGoals(goals, active.progress.done);
    if (index === undefined) {
      await put({ place_id: end.place ?? giverPlace(questById.get(quest)!.from) });
      if (!end.auto) await ok(call, "/api/quests/finish", { quest });
      continue;
    }
    await doGoal(call, quest, index, goals[index], active.progress, tried);
    const after = await current();
    stuck = after && JSON.stringify(after.progress.done) === JSON.stringify(active.progress.done) ? stuck + 1 : 0;
    if (stuck > 25 || steps > 200) throw new Error(`${quest} : bloquée à l'étape ${index} ${JSON.stringify(goals[index])}`);
  }
}

/** Tours the kingdom and talks to everyone. */
async function explore(call: Call, tried: Tried) {
  for (const { id } of openPlaces) {
    await put({ place_id: id });
    for (const { id: dialog, forQuest } of (await kingdom(call)).people) {
      if (!forQuest && (await kingdom(call)).people.some((p: any) => p.id === dialog)) await talk(call, dialog, tried);
      await put({ place_id: id });
    }
  }
}

describe("quêtes", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("les 177 quêtes peuvent être terminées", { timeout: 600_000 }, async () => {
    const finished = new Set<string>();
    const errors = new Map<string, string>();
    vi.stubEnv("SEASON", "halow");
    for (const school of ["ap", "jz", "gm", "sk"]) {
      await db.query("TRUNCATE users RESTART IDENTITY CASCADE");
      const call = unlimited(await player());
      const tried: Tried = { times: new Map(), blowUp: school === "jz" };
      let explored = false;
      await put({ school, grade: 15 });
      await db.query("INSERT INTO recipe_ranks (user_id, category, points) SELECT 1, c, 300 FROM unnest(ARRAY['elem','morph','stupid','cloth','object']) AS c");
      await give({ gold: 1_000_000 });
      for (const s of SCHOOLS) await transaction(db, (tx) => changeReputation(tx, 1, { [s]: 20_000 }, "test"));
      for (let found = true; found; ) {
        found = false;
        for (const quest of quests) {
          if (await isDone(quest.id) || errors.has(quest.id)) continue;
          await put({ place_id: giverPlace(quest.from) });
          if ((await call("POST", "/api/quests/accept", { quest: quest.id })).status !== 200) continue;
          found = true;
          try {
            await finish(call, quest.id, tried);
            finished.add(quest.id);
          } catch (error) {
            errors.set(quest.id, (error as Error).message);
            await db.query("DELETE FROM player_quests; DELETE FROM conversations; DELETE FROM plays WHERE status = 'active'");
          }
        }
        if (!found && !explored) {
          found = explored = true;
          await explore(call, tried);
          await explore(call, tried);
        }
      }
      await expectBalancedLedger();
    }
    // The prologue has its own test: it is played only once, before having a school.
    const prologue = ["first", "bours", "grim", "siflex", "schoo"];
    const missing = quests.filter((q) => !finished.has(q.id) && !prologue.includes(q.id)).map((q) => q.id);
    expect({ missing, errors: Object.fromEntries(errors) }).toEqual({ missing: [], errors: {} });
  });

  /** Plays the prologue like a real player: open places, kubors and recipes all come from the story. */
  async function playPrologue(call: Call, tried: Tried) {
    const story: string[] = [];
    for (let i = 0; i < 60; i++) {
      for (const { id, auto, forQuest } of (await kingdom(call)).people) if (auto && !forQuest) await talk(call, id, tried);
      const active = await current();
      if (active && story.at(-1) !== active.quest) story.push(active.quest);
      if (!active && (await isDone("grim")) && (await isDone("siflex")) && (await isDone("schoo"))) return story;
      if (active) await finish(call, active.quest, tried);
      else {
        const next = ["bours", "grim", "siflex", "schoo"].find((q) => !story.includes(q))!;
        await put({ place_id: "grenie" });
        for (const { id, auto } of (await kingdom(call)).people) if (auto) await talk(call, id, tried);
        const { status, body } = await call("POST", "/api/quests/accept", { quest: next });
        if (status !== 200 && i > 50) throw new Error(`${next} : ${body.error}`);
        if (status === 200 && next === "schoo") {
          await put({ place_id: "grenie" });
          for (let n = 0; n < 5 && (await kingdom(call)).quest.goals.length < 2; n++) await talk(call, "schooa", tried);
          await put({ place_id: "agoraa" });
          expect((await kingdom(call)).quest.goals.at(-1).title).toContain("portes ouvertes");
          // The dialogue's teleporter leads to the office of the chosen school, where someone enrols newcomers.
          for (let n = 0; n < 60 && (await kingdom(call)).place.id !== "gmsch"; n++) {
            await put({ place_id: "agoraa" });
            await talk(call, "portesOuvertes", tried);
          }
          for (let n = 0; n < 4 && !(await isDone("schoo")); n++) {
            if ((await kingdom(call)).people.some((p: any) => p.id === "schsubgm")) await talk(call, "schsubgm", tried);
          }
        }
      }
    }
    throw new Error(`prologue bloqué : ${story}`);
  }

  it("commence par le prologue, jusqu'à l'inscription dans une école", async () => {
    const call = unlimited(await newPlayer());
    expect(await kingdom(call)).toMatchObject({ place: { id: "grenie" }, quest: { id: "first" }, people: [{ auto: true }, {}] });
    const story = await playPrologue(call, { times: new Map(), blowUp: false });
    expect(story[0]).toBe("first");
    expect((await call("GET", "/api/players/altus")).body.school).toBe("Gemini");
  });

  const start = (quest: string, progress: Partial<Progress> = {}) =>
    db.query("INSERT INTO player_quests (user_id, quest, current, progress) VALUES (1, $1, NOT EXISTS (SELECT 1 FROM player_quests WHERE current), $2)", [
      quest, { done: [], bag: {}, counts: {}, scores: {}, heard: {}, ...progress },
    ]);

  it("fait visiter les quatre écoles depuis la carte pendant les portes ouvertes", async () => {
    const call = unlimited(await newPlayer());
    await kingdom(call);
    await db.query("DELETE FROM player_quests");
    await db.query("INSERT INTO quests_done (user_id, quest, last_day) SELECT 1, unnest(ARRAY['first', 'bours', 'grim', 'siflex']), current_date");
    await put({ place_id: "apfbg" });
    const seen = async () => (await kingdom(call)).ways.find((w: any) => w.id === "aphall");
    expect((await seen())?.visit ?? null).toBeNull();
    expect((await call("POST", "/api/talk", { dialog: "poap" })).status).toBe(409);
    await start("schoo");
    expect(await seen()).toMatchObject({ visit: "poap", blocked: "Portes ouvertes Audepint" });
    expect((await call("POST", "/api/move", { to: "aphall" })).status).toBe(409);
    for (const [dialog, scene] of [["poap", "aphall"], ["pojz", "jzlabo"], ["pogm", "gmsch"], ["posk", "skshar"]]) {
      const { view } = await ok(call, "/api/talk", { dialog });
      expect(view).toMatchObject({ dialog, scene });
      await talk(call, dialog, { times: new Map(), blowUp: false });
    }
    expect((await kingdom(call)).place.id).toBe("apfbg"); // the visit does not move
    // Having come from the Grande Place, you find the organiser there again when leaving.
    await put({ place_id: "agoraa" });
    let { view } = await ok(call, "/api/talk", { dialog: "pogm" });
    for (let n = 0; n < 40 && view.dialog === "pogm"; n++) {
      const { choices } = view;
      ({ view } = await ok(call, "/api/talk/answer", { choice: (choices.find((c: any) => c.id === "go") ?? choices[0]).id }));
    }
    expect(view).toMatchObject({ dialog: "po2", scene: null });
  });

  it("laisse retrouver les touristes dans le Labolodun, fermé à ce moment-là", async () => {
    const call = unlimited(await player());
    await put({ school: "jz" });
    await transaction(db, (tx) => changeReputation(tx, 1, { jz: 20_000 }, "test"));
    await start("borne", { done: [0] });
    const next = openPlaces.find((p) => p.moves.some((m) => m.to === "jzlabo") && p.id !== "jzlabo")!;
    await put({ place_id: next.id });
    expect((await kingdom(call)).ways.find((w: any) => w.id === "jzlabo")).toMatchObject({ visit: "borneb" });
    await talk(call, "borneb", { times: new Map(), blowUp: false });
    await kingdom(call);
    expect((await current()).progress.done).toContain(1);
  });

  it("s'arrête dès que l'objectif est atteint, et compte la partie une seule fois", async () => {
    const call = await newPlayer();
    await db.query("INSERT INTO belongings (user_id, item) VALUES (1, 'goplay')");
    const play = await ok(call, "/api/plays");
    expect(play.config).toMatchObject({ goal: { type: "create", items: { "Elt(5)": 1 } }, belt: [] });
    expect((await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: "!" })).status).toBe(422);
    // Fixed draw, then at each turn the move that earns the most and leaves the fewest pieces.
    const seed = "0".repeat(32);
    await db.query("UPDATE plays SET seed = $1", [seed]);
    let actions = "";
    let game = replay(play.config, seed, actions);
    while (!game.canStop && !game.state.over) {
      const { current } = game.state;
      const tries = [0, 1, 2, 3].flatMap((rotation) => Array.from({ length: maxCol(current, rotation) + 1 }, (_, col) => actions + encodeDrop({ rotation, col })));
      const worth = (g: Game) => g.state.score - 40 * occupied(g.state.grid).length - (g.state.over ? 1e6 : 0);
      [actions, game] = tries.map((all) => [all, replay(play.config, seed, all)] as const).reduce((x, y) => (worth(y[1]) > worth(x[1]) ? y : x));
    }
    expect(game.canStop).toBe(true);
    const url = `/api/plays/${play.id}/actions`;
    const answers = await Promise.all([1, 2].map(() => call("POST", url, { from: 0, actions: `${actions}!` })));
    for (const { body } of answers) expect(body).toMatchObject({ status: "finished", questReport: { done: true, items: { "Elt(5)": 1 } } });
    await kingdom(call);
    expect(await isDone("first")).toBe(true);
    await expectBalancedLedger();
  });

  it("annonce la prochaine étape, puis les gains à la validation", async () => {
    const call = await player();
    await start("skd"); // « A boire et à manger »
    expect((await call("GET", "/api/me")).body.quest.steps).toEqual(["Créer 8 Rosées à l'oasis Bogdan. Chaque élément présent à la fin d'une partie sera collecté."]);
    expect((await call("GET", "/api/quests")).body.quests[0].giver).toBe("Professeur Edora Fili");
    await db.query("UPDATE player_quests SET progress = jsonb_set(progress, '{done}', '[0, 1, 2, 3]') WHERE quest = 'skd'");
    expect((await call("GET", "/api/me")).body.quest).toMatchObject({ ready: true, steps: ["Retourner valider la quête à : Medina Shaka Shaka"] });
    await put({ place_id: "skmedi" });
    const [notice] = (await ok(call, "/api/quests/finish", { quest: "skd" })).notices;
    expect(notice).toMatchObject({ rewards: [], quest: { name: "A boire et à manger", xp: 12, gold: 130, reputations: [{ school: "sk", gained: 10 }] } });
  });

  it("met les quêtes en pause, en limite le nombre et permet d'abandonner", async () => {
    const call = await player();
    for (const quest of ["poumj", "mitec", "skatd"]) await start(quest);
    expect((await call("GET", "/api/quests")).body.quests.map((q: any) => [q.id, q.current])).toEqual([["poumj", true], ["mitec", false], ["skatd", false]]);
    expect((await ok(call, "/api/quests/follow", { quest: "mitec" })).quests[0].id).toBe("mitec");
    await ok(call, "/api/quests/pause", { quest: "mitec" });
    expect(await current()).toBeUndefined();
    expect((await call("GET", "/api/me")).body.quest).toBeNull();
    await ok(call, "/api/quests/follow", { quest: "mitec" });
    await ok(call, "/api/quests/abandon", { quest: "mitec" });
    expect((await current()).quest).toBe("poumj"); // the oldest one resumes
    await start("schoo");
    expect((await call("POST", "/api/quests/abandon", { quest: "schoo" })).status).toBe(409);
    await start("bafaf");
    await put({ place_id: giverPlace("altus") });
    expect((await call("POST", "/api/quests/accept", { quest: "schoo" })).status).toBe(409);
    expect((await call("POST", "/api/quests/finish", { quest: "poumj" })).status).toBe(409);
    expect((await call("POST", "/api/quests/act", { quest: "poumj", goal: 2 })).status).toBe(409);
  });

  it("ne redonne pas un objet déjà reçu quand la quête est reprise", async () => {
    const call = await player();
    const nuggets = async () => (await db.query<{ quantity: number }>("SELECT quantity FROM inventory_items WHERE user_id = 1 AND item = 'Elt(11)'")).rows[0]?.quantity ?? 0;
    const before = await nuggets();
    for (const received of [{ "Elt(11)": 1 }, {}]) {
      await start("jzh", { done: [0, 1, 2, 3], bag: { "Elt(11)": 1 } });
      await put({ place_id: "jzboy" });
      let { view } = await ok(call, "/api/talk", { dialog: "jzhd" });
      while (view.choices.length) view = (await ok(call, "/api/talk/answer", { choice: view.choices[0].id })).view;
      expect(view.items).toEqual(received);
      expect(await nuggets()).toBe(before + 1);
      await ok(call, "/api/quests/abandon", { quest: "jzh" });
    }
    await expectBalancedLedger();
  });

  it("ne laisse pas perdre un objet de quête dans un mauvais mélange", async () => {
    const call = await player();
    await put({ place_id: "gucaul" });
    const index = questById.get("lapc")!.goals.findIndex((g) => g.type === "cauldron" && g.recipe === "qcontc");
    await start("lapc", { done: [...Array(index).keys()], bag: { "QuestObj(milk)": 5 } });
    await give({ "Elt(0)": 1, "Elt(5)": 2, "Elt(10)": 8, "Elt(14)": 6, "Elt(18)": 6 });
    expect((await call("POST", "/api/cauldron", { ingredients: { "Elt(0)": 1, "QuestObj(milk)": 1 } })).status).toBe(409);
    expect((await current()).progress.bag).toEqual({ "QuestObj(milk)": 5 });
    await brewRecipe(call, "qcontc", (await current()).progress);
    expect((await current()).progress.bag).toEqual({ MentorHand: 20 }); // outside the inventory
    expect((await call("GET", "/api/inventory")).body.items.MentorHand).toBeUndefined();
    await expectBalancedLedger();
  });

  it("ne donne qu'une fois les effets d'une réplique, et refuse les réponses inventées", async () => {
    const call = await newPlayer();
    expect((await call("POST", "/api/talk/answer", { choice: "enfa" })).status).toBe(409);
    await ok(call, "/api/talk", { dialog: "begin0" });
    expect((await call("POST", "/api/talk/answer", { choice: "super" })).status).toBe(409);
    expect((await ok(call, "/api/talk/answer", { choice: "enfa" })).view.text).toContain("grenier");
    await db.query("UPDATE players SET place_id = 'agoraa'");
    expect((await call("POST", "/api/talk", { dialog: "begin0" })).status).toBe(409);
  });
});
