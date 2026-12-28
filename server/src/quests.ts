/** A player's quests: accept one, clear its steps, finish it. */
import { itemName, placeName, recipeName, recipeWon } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { CAULDRON_PLACE } from "@naturalchimie/common/landmarks.ts";
import type { GameState } from "@naturalchimie/common/engine/game.ts";
import { gathered, isMet, type Goal } from "@naturalchimie/common/engine/goals.ts";
import { acquire, lose, owns } from "./belongings.ts";
import { explain, FIRST_QUEST, isTrue, type Facts } from "./conditions.ts";
import type { Notice, PlayReport, QuestList, QuestStep, QuestView, WithNotices } from "@naturalchimie/common/contract.ts";
import { parisDay } from "./calendar.ts";
import { questBonus } from "./classRace.ts";
import { drawDailyQuest } from "./dailyQuests.ts";
import type { Tx } from "./db.ts";
import { dialogById, giverName, giverPlace, givingDialogs, goalPlace } from "./dialogData.ts";
import { HttpError } from "./errors.ts";
import { questMoved } from "./owl.ts";
import { readFacts } from "./facts.ts";
import type { PlayChanges } from "./places.ts";
import { drawUnknownRecipes, knownRecipes, learnRecipe, prepareGrade } from "./progress.ts";
import { isPlayGoal, openGoals, questById, quests, type Progress, type Quest, type QuestGoal, type QuestStory } from "./questSteps.ts";
import { integer, object, text, type App } from "./routes.ts";
import { changeReputation, readReputations, reputationGains } from "./schools.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "./counters.ts";
import { reread, type Player, readPlayer } from "./player.ts";
import { negate, addQuantities, type Quantities } from "@naturalchimie/common/quantities.ts";
import { addPocket, change } from "./wallet.ts";

/** Memory left by Altus while the player has not chosen their school. */
export const CHOOSING_SCHOOL = "chsch";
/** Data.QUEST_MAX: one followed quest and three paused. */
const MAX_QUESTS = 4;
/** Still-closed quests shown in a character's list. */
const LOCKED_SHOWN = 2;

/** A score to beat depends on the player's last ten plays, within reasonable limits. */
const SCORE_GAMES = 10;
const FIRST_SCORE = 3000;
const SCORE_LIMITS = [2000, 40_000];

export type ActiveQuest = { quest: Quest; story: QuestStory; progress: Progress; current: boolean };

export const isDone = ({ story, progress }: ActiveQuest) => progress.done.length === story.goals.length;
const openIn = ({ story, progress }: ActiveQuest) => openGoals(story.goals, progress.done).map((index) => ({ index, goal: story.goals[index] }));
/** Place where the quest is turned in, or null if it finishes on its own. */
const endPlace = ({ quest, story }: ActiveQuest) => story.end.place ?? (story.end.auto ? null : giverPlace(quest.from));

async function readQuests(tx: Tx, userId: number): Promise<ActiveQuest[]> {
  const { rows } = await tx.query<{ quest: string; current: boolean; progress: Progress }>(
    "SELECT quest, current, progress FROM player_quests WHERE user_id = $1 ORDER BY current DESC, accepted_at",
    [userId],
  );
  return rows.map(({ quest: id, current, progress }) => {
    const quest = questById.get(id)!;
    return { quest, story: progress.story ?? quest, progress, current };
  });
}
/** Followed quest, as it is stored. Used by actions that announce nothing: `settleQuest` runs right after. */
export const currentQuest = async (tx: Tx, userId: number) => (await readQuests(tx, userId)).find((q) => q.current) ?? null;
const save = (tx: Tx, userId: number, { quest, progress }: ActiveQuest) =>
  tx.query("UPDATE player_quests SET progress = $3 WHERE user_id = $1 AND quest = $2", [userId, quest.id, progress]);

const add = (target: Quantities, items: Quantities = {}) => Object.assign(target, addQuantities(target, items));
/** Removes items set aside for the quest. */
export function takeFromBag(progress: Progress, items: Quantities = {}): void {
  for (const [item, quantity] of Object.entries(items)) {
    const left = (progress.bag[item] ?? 0) - quantity;
    if (left < 0) throw new HttpError(409, say("errors.missingQuestItem", { item: itemName(item) }));
    if (left) progress.bag[item] = left;
    else delete progress.bag[item];
  }
}
const finishGoal = (active: ActiveQuest, index: number) => active.progress.done.push(index);

/** Fills all the steps of the followed quest at once, for admin mode. False if there is none. */
export async function completeQuest(tx: Tx, userId: number): Promise<boolean> {
  const active = await currentQuest(tx, userId);
  if (!active) return false;
  active.progress.done = active.story.goals.map((_, index) => index);
  await save(tx, userId, active);
  return true;
}

/** Quantities still to gather for a step. */
function missingItems(goal: { items: Quantities }, counts: Quantities = {}): Quantities {
  return Object.fromEntries(Object.entries(goal.items).map(([id, n]) => [id, n - (counts[id] ?? 0)] as const).filter(([, n]) => n > 0));
}
/** Adds what has just been gathered, and clears the step when nothing is missing any more. */
function gather(active: ActiveQuest, index: number, items: Quantities): void {
  const goal = active.story.goals[index] as QuestGoal & { items: Quantities };
  const counts = (active.progress.counts[index] ??= {});
  add(counts, items);
  add(active.progress.bag, items);
  if (!Object.keys(missingItems(goal, counts)).length) finishGoal(active, index);
}

/**
 * Moves forward what does not wait for the player: effects obtained elsewhere, automatic messages, quests with no turn-in.
 * What happens here is announced only once: the response sent to the player must contain `notices`.
 */
export async function settleQuest(tx: Tx, player: Player): Promise<{ active: ActiveQuest | null; notices: Notice[] }> {
  const notices: Notice[] = [];
  const active = await currentQuest(tx, player.user_id);
  if (!active) return { active, notices };
  const before = active.progress.done.length;
  for (let moved = true; moved; ) {
    moved = false;
    for (const { index, goal } of openIn(active)) {
      if (goal.type === "effect") {
        if ((await owns(tx, player.user_id, goal.effect)) !== goal.present) continue;
      } else if (goal.type === "message" && goal.auto) {
        notices.push({ title: goal.action, text: goal.text });
      } else continue;
      finishGoal(active, index);
      moved = true;
    }
  }
  if (active.progress.done.length !== before) await save(tx, player.user_id, active);
  const { place, auto } = active.story.end;
  if (isDone(active) && auto && (!place || place === player.place_id)) {
    notices.push(await finishQuest(tx, player, active));
    return { active: null, notices };
  }
  return { active, notices };
}

async function finishQuest(tx: Tx, player: Player, { quest, story }: ActiveQuest): Promise<Notice> {
  const userId = player.user_id;
  const cause = `quest:${quest.id}`;
  await count(tx, userId, { quest: 1 });
  const items: Quantities = {};
  const rewards: Text[] = [];
  const gains = { xp: 0, gold: 0 };
  const schools: Partial<Record<School, number>> = {};
  for (const reward of story.rewards) {
    switch (reward.type) {
      case "xp": case "gold":
        await change(tx, userId, { [reward.type]: reward.amount }, cause);
        gains[reward.type] += reward.amount;
        break;
      case "reputation":
        await changeReputation(tx, userId, { [reward.school]: reward.amount }, cause);
        schools[reward.school] = (schools[reward.school] ?? 0) + reward.amount;
        break;
      case "items":
        await change(tx, userId, reward.items, cause);
        add(items, reward.items);
        break;
      case "recipe":
        await learnRecipe(tx, userId, reward.recipe);
        rewards.push(recipeWon(reward.recipe));
        break;
      case "randomRecipe": {
        const [recipe] = await drawUnknownRecipes(tx, player, 1, { minWeight: reward.minWeight, maxWeight: reward.maxWeight });
        if (!recipe) break; // they already have them all
        await learnRecipe(tx, userId, recipe.id);
        rewards.push(recipeWon(recipe.id));
        break;
      }
      case "pocket": {
        const isAdded = await addPocket(tx, userId);
        await acquire(tx, userId, "slotq");
        if (isAdded) rewards.push(say("events.newPocket"));
      }
    }
  }
  if (quest.daily && quest.school) {
    const bonus = await questBonus(tx, player);
    if (bonus) add(items, { [bonus]: 1 });
  }
  await questMoved(tx, userId);
  await tx.query("DELETE FROM player_quests WHERE user_id = $1 AND quest = $2", [userId, quest.id]);
  await tx.query(
    `INSERT INTO quests_done (user_id, quest, last_day) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, quest) DO UPDATE SET times = quests_done.times + 1, last_day = excluded.last_day`,
    [userId, quest.id, parisDay()],
  );
  await followNext(tx, userId);
  await prepareGrade(tx, userId);
  const reputations = reputationGains(await readReputations(tx, userId), schools);
  return { title: say("events.questDone", { quest: story.name }), text: story.end.text, rewards, items, quest: { name: story.name, ...gains, reputations } };
}

/** When no quest is followed any more, resumes the oldest one. */
const followNext = (tx: Tx, userId: number) =>
  tx.query(
    `UPDATE player_quests SET current = true WHERE user_id = $1
       AND NOT EXISTS (SELECT 1 FROM player_quests WHERE user_id = $1 AND current)
       AND quest = (SELECT quest FROM player_quests WHERE user_id = $1 ORDER BY accepted_at LIMIT 1)`,
    [userId],
  );

// --- Offering and accepting ---

/** A character's quests: those that can be taken, then the next ones to unlock. */
export async function questOffers(tx: Tx, player: Player, facts: Facts, from: string) {
  const day = parisDay();
  const { rows: done } = await tx.query<{ quest: string; today: boolean }>("SELECT quest, last_day = $2 AS today FROM quests_done WHERE user_id = $1", [player.user_id, day]);
  const active = new Set((await readQuests(tx, player.user_id)).map((q) => q.quest.id));
  const known = await knownRecipes(tx, player.user_id);
  const candidates = quests.filter((q) => {
    const past = done.find((d) => d.quest === q.id);
    return q.from === from && !active.has(q.id) && (!past || (q.daily && !past.today)) && (!q.school || q.school === facts.school) && isTrue(q.visible, facts);
  });
  const open = candidates.filter((q) => isTrue(q.condition, facts)).map((q) => ({ quest: q, story: q.generated ? drawDailyQuest(q, player.user_id, day, facts, known) : q }));
  const locked = candidates.flatMap((q) => {
    const reason = isTrue(q.condition, facts) ? null : explain(q.condition, facts);
    return reason ? [{ id: q.id, name: q.name, reason: say("errors.needs", { reason }) }] : [];
  });
  return { open, locked: locked.slice(0, LOCKED_SHOWN) };
}

/** Is the character who gives this quest here, ready to talk? */
const giverIsHere = (player: Player, facts: Facts, quest: Quest) =>
  givingDialogs(quest.from).some((d) => (d.place ?? player.place_id) === player.place_id && isTrue(d.condition, facts));

/** Score to beat, based on the player's latest plays. */
export async function scoreTarget(tx: Tx, userId: number, ratio: number): Promise<number> {
  const { rows: [{ average }] } = await tx.query<{ average: number | null }>(
    `SELECT avg(score)::float8 AS average FROM (
       SELECT score FROM plays WHERE user_id = $1 AND status = 'finished' AND config->>'mode' IS NULL ORDER BY ended_at DESC LIMIT $2
     ) AS latest`,
    [userId, SCORE_GAMES],
  );
  const target = Math.min(SCORE_LIMITS[1], Math.max(SCORE_LIMITS[0], (average ?? FIRST_SCORE) * ratio));
  return Math.round(target / 50) * 50;
}

async function startQuest(tx: Tx, player: Player, quest: Quest, story: QuestStory): Promise<void> {
  const { user_id } = player;
  const progress: Progress = { done: [], bag: {}, counts: {}, scores: {}, heard: {}, ...(quest.generated && { story }) };
  add(progress.bag, story.begin.give);
  for (const [i, goal] of story.goals.entries()) if (goal.type === "score") progress.scores[i] = await scoreTarget(tx, user_id, goal.ratio);
  if (story.begin.noEffect) await lose(tx, user_id, story.begin.noEffect);
  await questMoved(tx, user_id);
  await tx.query("UPDATE player_quests SET current = false WHERE user_id = $1 AND current", [user_id]);
  await tx.query("INSERT INTO player_quests (user_id, quest, current, progress) VALUES ($1, $2, true, $3)", [user_id, quest.id, progress]);
}

/** Every new player must first prove their worth to Altus. */
export async function startPrologue(tx: Tx, userId: number): Promise<void> {
  const quest = questById.get(FIRST_QUEST)!;
  await startQuest(tx, await readPlayer(tx, userId), quest, quest);
}

// --- Parties ---

type QuestPlay = { quest: string; index: number; title: Text; changes: PlayChanges; goal: Goal };

/** Step of the followed quest played in this place, with what it changes in the play. */
export function questPlay(active: ActiveQuest | null, place: string): QuestPlay | null {
  for (const { index, goal } of active ? openIn(active) : []) {
    if (!isPlayGoal(goal) || (goal.place && goal.place !== place)) continue;
    const base = { quest: active!.quest.id, index, title: goal.title ?? active!.story.name, changes: ("play" in goal && goal.play) || {} };
    switch (goal.type) {
      case "score": return { ...base, goal: { type: "score", score: active!.progress.scores[index] } };
      case "chain": return { ...base, goal: { type: "chain", index: goal.index } };
      case "create": case "collect": return { ...base, goal: { type: goal.type, items: missingItems(goal, active!.progress.counts[index]) } };
    }
  }
  return null;
}


/** Counts a finished play for the step that asked for it. */
export async function recordPlay(tx: Tx, userId: number, playId: number, questId: string, index: number, state: GameState): Promise<PlayReport | null> {
  const active = (await readQuests(tx, userId)).find((q) => q.quest.id === questId);
  const { goal } = state.config;
  if (!active || !goal || active.progress.done.includes(index)) return null; // quest abandoned in the meantime
  // Abandoned, then accepted again: its steps may no longer be the ones this play was made for.
  const { rowCount } = await tx.query("SELECT 1 FROM player_quests q JOIN plays p USING (user_id) WHERE p.id = $1 AND q.quest = $2 AND q.accepted_at <= p.started_at", [playId, questId]);
  if (!rowCount) return null;
  const wanted = active.story.goals[index];
  let items: Quantities = {};
  if (wanted.type === "create" || wanted.type === "collect") {
    const enough = wanted.type === "collect" || !wanted.together || isMet(goal, state);
    items = enough ? Object.fromEntries(Object.entries(gathered(goal, state)).filter(([, n]) => n > 0)) : {};
    gather(active, index, items);
  } else if (isMet(goal, state)) finishGoal(active, index);
  await save(tx, userId, active);
  return { quest: active.story.name, items, done: active.progress.done.includes(index) };
}

// --- Chaudron ---

/** Recipes lent for the duration of a step. */
export const lentRecipes = (active: ActiveQuest | null) =>
  (active ? openIn(active) : []).flatMap(({ goal }) => (goal.type === "cauldron" && goal.lent ? [goal.recipe] : []));

/** Step that asks for this recipe, or the item it produces. */
export function brewingGoal(active: ActiveQuest | null, recipe: string, products: Quantities) {
  return (active ? openIn(active) : []).find(({ goal }) =>
    goal.type === "cauldron" ? goal.recipe === recipe : goal.type === "transmute" && Object.keys(products).some((id) => goal.items[id]),
  ) ?? null;
}

/** Counts a successful transmutation. Returns what is set aside, and will therefore not go into the inventory. */
export async function recordBrew(tx: Tx, userId: number, active: ActiveQuest, index: number, products: Quantities): Promise<Quantities> {
  const goal = active.story.goals[index];
  let kept: Quantities = {};
  if (goal.type === "transmute") {
    const missing = missingItems(goal, active.progress.counts[index]);
    kept = Object.fromEntries(Object.entries(products).flatMap(([id, n]) => (missing[id] ? [[id, Math.min(n, missing[id])]] : [])));
    gather(active, index, kept);
  } else if (goal.type === "cauldron") {
    if (goal.collect) add(active.progress.bag, (kept = products));
    const counts = (active.progress.counts[index] ??= {});
    counts.times = (counts.times ?? 0) + 1;
    if (counts.times >= goal.times) finishGoal(active, index);
  }
  await save(tx, userId, active);
  return kept;
}

// --- Dialogues ---

/** Dialogues that the followed quest expects in this place. */
export const expectedDialogs = (active: ActiveQuest | null, place: string) =>
  (active ? openIn(active) : []).flatMap(({ goal }) => (goal.type === "talk" && goalPlace(goal) === place ? [dialogById.get(goal.dialog)!] : []));

/** True the first time the player hears this line in the quest: its effects only play once. */
export async function hearPhase(tx: Tx, userId: number, active: ActiveQuest, dialog: string, phase: string, give: Quantities = {}, take: Quantities = {}): Promise<boolean> {
  const heard = (active.progress.heard[dialog] ??= []);
  if (heard.includes(phase)) return false;
  heard.push(phase);
  takeFromBag(active.progress, take);
  add(active.progress.bag, give);
  await save(tx, userId, active);
  return true;
}
export async function finishDialog(tx: Tx, userId: number, active: ActiveQuest, dialog: string): Promise<void> {
  const step = openIn(active).find(({ goal }) => goal.type === "talk" && goal.dialog === dialog);
  if (!step) return;
  finishGoal(active, step.index);
  await save(tx, userId, active);
}

// --- What the player sees ---

const talkTo = (person: Text | null) => (person ? say("events.talkTo", { person }) : say("events.talkToSomeone"));
const goalTitle = ({ story }: ActiveQuest, goal: QuestStory["goals"][number]) =>
  goal.title ?? (goal.type === "talk" ? talkTo(dialogById.get(goal.dialog)!.person) : goal.type === "use" ? goal.action : story.name);

function describeGoal(active: ActiveQuest, index: number, player: Player, facts: Facts): QuestStep {
  const { progress } = active;
  const goal = active.story.goals[index];
  const done = progress.done.includes(index);
  const place = goalPlace(goal) ?? (goal.type === "cauldron" || goal.type === "transmute" ? CAULDRON_PLACE : null);
  const counts = progress.counts[index] ?? {};
  const wanted = "items" in goal && goal.items ? goal.items : {};
  const needs = goal.type === "use" ? [
    ...Object.entries(wanted).map(([item, want]) => ({ item, want, have: facts.items[item] ?? 0 })),
    ...Object.entries(goal.questItems ?? {}).map(([item, want]) => ({ item, want, have: progress.bag[item] ?? 0 })),
  ] : Object.entries(wanted).map(([item, want]) => ({ item, want, have: goal.type === "create" && goal.together ? 0 : counts[item] ?? 0 }));
  const gold = goal.type === "use" ? goal.gold ?? 0 : 0;
  return {
    index,
    done,
    title: goalTitle(active, goal),
    place: place && !goal.secret ? { id: place, name: placeName(place) } : null,
    needs: needs.map((n) => ({ ...n, have: done ? n.want : Math.min(n.have, n.want) })),
    together: goal.type === "create" && goal.together === true,
    gold,
    score: goal.type === "score" ? progress.scores[index] : null,
    recipe: goal.type === "cauldron" ? { name: recipeName(goal.recipe), times: goal.times, made: counts.times ?? 0 } : null,
    /** Action to perform on site, when the player is there. */
    action: !done && (goal.type === "use" || (goal.type === "message" && !goal.auto)) && (!goal.place || goal.place === player.place_id)
      ? { label: goal.action, possible: needs.every((n) => n.have >= n.want) && facts.gold >= gold }
      : null,
  };
}

/** What remains to be done right away, one sentence per step. */
export function nextSteps(active: ActiveQuest): Text[] {
  if (!isDone(active)) return openIn(active).map(({ goal }) => goalTitle(active, goal));
  const place = endPlace(active);
  return place ? [say("events.returnQuest", { place: placeName(place) })] : [];
}

export function describeQuest(active: ActiveQuest, player: Player, facts: Facts): QuestView {
  const { quest, story, progress, current } = active;
  const open = openGoals(story.goals, progress.done);
  const ended = isDone(active);
  const place = endPlace(active);
  return {
    id: quest.id,
    name: story.name,
    giver: giverName(quest.from),
    text: story.begin.text,
    current,
    canAbandon: !quest.locked,
    goals: story.goals.flatMap((_, i) => (progress.done.includes(i) || open.includes(i) ? [describeGoal(active, i, player, facts)] : [])),
    more: !ended && progress.done.length + open.length < story.goals.length,
    bag: progress.bag,
    end: ended ? { place: place ? { id: place, name: placeName(place) } : null, here: place === null || place === player.place_id } : null,
  };
}

export function registerQuests(app: App, asPlayer: AsPlayer) {
  const byQuest = { schema: { body: object({ quest: text(20) }) } };

  const list = async (tx: Tx, before: Player, notices: Notice[] = []): Promise<WithNotices<QuestList>> => {
    const settled = await settleQuest(tx, before);
    const player = await reread(tx, before);
    const facts = await readFacts(tx, player);
    return {
      quests: (await readQuests(tx, player.user_id)).map((q) => describeQuest(q, player, facts)),
      max: MAX_QUESTS,
      notices: [...notices, ...settled.notices],
    };
  };
  const find = async (tx: Tx, player: Player, id: string) => {
    const active = (await readQuests(tx, player.user_id)).find((q) => q.quest.id === id);
    if (!active) throw new HttpError(404, say("errors.notYourQuest"));
    return active;
  };

  app.get("/api/quests", (request) => asPlayer(request, (tx, player) => list(tx, player)));

  app.post("/api/quests/accept", byQuest, (request) =>
    asPlayer(request, async (tx, player) => {
      const quest = questById.get(request.body.quest);
      const facts = await readFacts(tx, player);
      const offer = quest && giverIsHere(player, facts, quest) ? (await questOffers(tx, player, facts, quest.from)).open.find((o) => o.quest === quest) : null;
      if (!quest || !offer) throw new HttpError(409, say("errors.questNotHere"));
      if ((await readQuests(tx, player.user_id)).length >= MAX_QUESTS) throw new HttpError(409, say("errors.tooManyQuests", { n: MAX_QUESTS }));
      await startQuest(tx, player, quest, offer.story);
      return list(tx, player);
    }),
  );

  /** Follows another quest; the previous one is paused. */
  app.post("/api/quests/follow", byQuest, (request) =>
    asPlayer(request, async (tx, player) => {
      const { quest } = await find(tx, player, request.body.quest);
      await tx.query("UPDATE player_quests SET current = false WHERE user_id = $1 AND current", [player.user_id]);
      await tx.query("UPDATE player_quests SET current = true WHERE user_id = $1 AND quest = $2", [player.user_id, quest.id]);
      return list(tx, player);
    }),
  );

  app.post("/api/quests/pause", byQuest, (request) =>
    asPlayer(request, async (tx, player) => {
      const { quest } = await find(tx, player, request.body.quest);
      await tx.query("UPDATE player_quests SET current = false WHERE user_id = $1 AND quest = $2", [player.user_id, quest.id]);
      return list(tx, player);
    }),
  );

  app.post("/api/quests/abandon", byQuest, (request) =>
    asPlayer(request, async (tx, player) => {
      const { quest } = await find(tx, player, request.body.quest);
      if (quest.locked) throw new HttpError(409, say("errors.lockedQuest"));
      await tx.query("DELETE FROM player_quests WHERE user_id = $1 AND quest = $2", [player.user_id, quest.id]);
      await followNext(tx, player.user_id);
      return list(tx, player);
    }),
  );

  app.post("/api/quests/finish", byQuest, (request) =>
    asPlayer(request, async (tx, player) => {
      const active = await find(tx, player, request.body.quest);
      if (!isDone(active)) throw new HttpError(409, say("errors.stepsLeft"));
      const place = endPlace(active);
      if (place && place !== player.place_id) throw new HttpError(409, say("errors.questEndsAt", { place: placeName(place) }));
      return list(tx, player, [await finishQuest(tx, player, active)]);
    }),
  );

  /** Performs the action asked by a step: give, place, use. */
  app.post("/api/quests/act", { schema: { body: object({ quest: text(20), goal: integer(0, 50) }) } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const active = await find(tx, player, request.body.quest);
      const step = active.current ? openIn(active).find((g) => g.index === request.body.goal) : null;
      if (!step || (step.goal.type !== "use" && step.goal.type !== "message")) throw new HttpError(409, say("errors.stepClosed"));
      const { goal, index } = step;
      if (goal.place && goal.place !== player.place_id) throw new HttpError(409, say("errors.wrongPlace"));
      if (goal.type === "use") {
        takeFromBag(active.progress, goal.questItems);
        const paid = negate({ ...goal.items, gold: goal.gold ?? 0 });
        await change(tx, player.user_id, paid, `quest:${active.quest.id}`);
        add(active.progress.bag, goal.questGive);
      }
      finishGoal(active, index);
      await save(tx, player.user_id, active);
      return list(tx, player, [{ title: goal.action, text: goal.text, items: goal.type === "use" ? goal.questGive : undefined }]);
    }),
  );
}
