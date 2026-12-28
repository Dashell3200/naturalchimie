import { chestItemName, knowledgeName, recipeInChest, rewardName, schoolName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { randomInt } from "node:crypto";
import type { School } from "@naturalchimie/common/schools.ts";
import { MAX_PAYMENTS } from "@naturalchimie/common/limits.ts";
import { WELL_PLACE } from "@naturalchimie/common/landmarks.ts";
import type { Donation, RaceInfo, RaceScores } from "@naturalchimie/common/contract.ts";
import { MIN_MEMBERS, hasRight } from "@naturalchimie/common/classRules.ts";
import { findMember, log, changeChest } from "../models/classes/classes.ts";
import { HttpError } from "../core/errors.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "../models/player/counters.ts";
import { negate, type Quantities } from "@naturalchimie/common/quantities.ts";
import { amounts, integer, ITEM, list, object, oneOf, optional, text, type App } from "../core/routes.ts";
import { change, readInventory } from "../models/player/wallet.ts";
import { itemInfo } from "../models/world/items.ts";
import { knownRecipes } from "../models/player/progress.ts";
import { raceAt, raceStart } from "../models/classes/race.ts";
import { acceptsPayment, contribute, describeKnowledge, isAccepted, knowledgeBlocker, knowledgeById, LINES, maxSteps, powerOf, rankOfElement, reachedRewards, spyOn, treeOf, rewardSummary, wheelRewards } from "../models/classes/raceRules.ts";
import { changeReputation, readReputations } from "../models/world/schools.ts";
import { ONLY_IN_TEAM, DOUBLERS, learnedIn, save, takeItem, readItems, offer, schoolScores, RANKING, settleRaces, openRace, running, finishObjective, jokerPrice, jokerBlocker, jokerUseBlocker, ONCE, ON_NEED, teleportsLeft, actionBlocker, runAction, isFounder, rewardedMembers, giveReward, schoolRank } from "../models/classes/classRace.ts";

export function registerClassRace(app: App, asPlayer: AsPlayer) {
  app.get("/api/race", (request) =>
    asPlayer<RaceScores>(request, async (tx) => {
      await settleRaces(tx);
      const race = raceAt();
      const { rows } = await tx.query<{ id: number; name: string; school: School; level: number }>(
        `SELECT id, name, r.school, level FROM class_races r JOIN classes ON id = class_id WHERE season = $1 AND level > 0 ORDER BY ${RANKING} LIMIT 50`,
        [race.season],
      );
      return { race, schools: (await schoolScores(tx, race.season)).map((s) => ({ ...s, name: schoolName(s.school) })), classes: rows.map((c, i) => ({ ...c, rank: i + 1 })) };
    }),
  );

  app.get("/api/class/race", (request) =>
    asPlayer<RaceInfo>(request, async (tx, player) => {
      const { schoolClass, members, row } = await openRace(tx, player);
      const race = raceAt();
      const { rights } = members.find((m) => m.user_id === player.user_id)!;
      const items = await readItems(tx, schoolClass.id);
      const chest = Object.entries(items).map(([item, quantity]) => ({ item, name: chestItemName(item), quantity, isRecipe: Boolean(recipeInChest(item)) }));
      const shared = {
        race,
        rights,
        gold: schoolClass.gold,
        blocked: members.length < MIN_MEMBERS ? ONLY_IN_TEAM : null,
        /** Rewards to hand out, and members who can receive them. */
        prizes: chest.filter((c) => !Object.values(DOUBLERS).includes(c.item)),
        receivers: members.filter((m) => isFounder(schoolClass, m)).map((m) => m.username),
        doublers: { play: items[DOUBLERS.play] ?? 0, brew: items[DOUBLERS.brew] ?? 0 },
      };
      if (!row) return { ...shared, state: null };

      const state = { schoolClass, members, row };
      const learned = learnedIn(row);
      const size = members.length;
      const canPlay = race.running && !shared.blocked;
      const tactician = hasRight(rights, "tactician");
      const actions = canPlay ? [...ONCE, "tp"].filter((id) => powerOf(learned, id)) : [];
      const stock = await readInventory(tx, player.user_id);
      const rank = await schoolRank(tx, race.season, schoolClass.school);
      return {
        ...shared,
        state: {
          level: row.level,
          rank: row.rank,
          wheels: row.wheels,
          objective: canPlay
            ? {
                needs: row.needs.map((n) => ({
                  ...n,
                  actions: tactician
                    ? ON_NEED.filter((id) => powerOf(learned, id) && (id !== "cancel" || itemInfo(n.item)?.playable) && n.given < n.quantity).map((id) => ({
                        id, name: knowledgeName(id), description: describeKnowledge(knowledgeById.get(id)!, learned.points[id] ?? 1, size), blocked: actionBlocker(id, state, n),
                      }))
                    : [],
                })),
                /** At the well only: what this player can give. */
                atWell: player.place_id === WELL_PLACE,
                offers: Object.fromEntries(Object.entries(stock).filter(([item]) => isAccepted(item, row.needs, learned))),
                payment: acceptsPayment(row.needs, learned) ? powerOf(learned, "bakch") : null,
              }
            : null,
          jokers: { owned: row.jokers, price: jokerPrice(row, size), buyBlocked: jokerBlocker(row, size, schoolClass.gold), useBlocked: jokerUseBlocker(row) },
          actions: actions.map((id) => {
            const k = knowledgeById.get(id)!;
            return {
              id, name: id === "tp" ? say("events.knowledgeCount", { name: knowledgeName(id), n: teleportsLeft(row) }) : knowledgeName(id), description: describeKnowledge(k, learned.points[id] ?? 1, size),
              // The teleporter serves all members, the other actions serve the tacticians.
              blocked: id !== "tp" && !tactician ? say("errors.needsTactician") : actionBlocker(id, state),
            };
          }),
          reputations: { guild: powerOf(learned, "gugive") > 0, school: powerOf(learned, "scgive") > 0 },
          points: row.knowledge_points,
          earned: row.knowledge_earned,
          tree: treeOf(schoolClass.school).map((k) => {
            const level = row.knowledge[k.id] ?? 0;
            return {
              id: k.id, name: knowledgeName(k.id), place: k.place, max: k.max, level, after: k.after.filter((id) => knowledgeById.get(id)!.school === null || knowledgeById.get(id)!.school === schoolClass.school),
              current: level ? describeKnowledge(k, level, size) : null, next: level < k.max ? describeKnowledge(k, level + 1, size) : null, blocked: knowledgeBlocker(k, learned, row.knowledge_earned),
            };
          }),
          spied: row.spied ? { id: row.spied, name: knowledgeName(row.spied), description: describeKnowledge(knowledgeById.get(row.spied)!, 1, size) } : null,
          schoolRank: race.running ? null : rank,
          maxSteps: maxSteps(rank),
          rewards: wheelRewards.map(({ id, line, step }) => ({ id, name: rewardName(id), summary: rewardSummary(id), line, step })),
        },
      };
    }),
  );

  /** Gives ingredients to the well. Returns what was used: the rest is not taken. */
  app.post(
    "/api/class/race/give",
    { schema: { body: object({ level: integer(0), items: amounts(9999, { maxProperties: 60 }), payments: optional(integer(0, MAX_PAYMENTS)) }) } },
    (request) =>
      asPlayer<Donation>(request, async (tx, player) => {
        const { level, items, payments = 0 } = request.body;
        if (!Object.keys(items).every((id) => itemInfo(id)?.inventory)) throw new HttpError(422, say("errors.unknownItem"));
        const state = await running(tx, player);
        const { schoolClass, row } = state;
        if (player.place_id !== WELL_PLACE) throw new HttpError(409, say("errors.notAtWell"));
        if (level !== row.level) throw new HttpError(409, say("errors.objectiveDone"));
        const learned = learnedIn(row);
        const { needs, used, payments: paid, given, powers } = contribute(row.needs, items, payments, schoolClass.school, learned, randomInt);
        if (Object.keys(given).length === 0) return { given, used: {}, prize: null };
        const gold = paid * powerOf(learned, "bakch");
        await change(tx, player.user_id, negate({ ...used, gold }), `class:give:${schoolClass.id}`);
        row.needs = needs;
        await log(tx, schoolClass.id, player, "given", { gold: gold || null, details: { given, powers } });
        await count(tx, player.user_id, { rnbing: Object.values(given).reduce((sum, n) => sum + n, 0) });
        const prize = await finishObjective(tx, player, state);
        await save(tx, row);
        return { given, used, prize };
      }),
  );

  app.post("/api/class/race/joker/buy", async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { schoolClass, members, row } = await running(tx, player, "tactician");
      const blocked = jokerBlocker(row, members.length, schoolClass.gold);
      if (blocked) throw new HttpError(409, blocked);
      const price = jokerPrice(row, members.length);
      await changeChest(tx, schoolClass.id, { gold: -price });
      row.jokers++;
      row.jokers_bought++;
      await save(tx, row);
      await log(tx, schoolClass.id, player, "joker", { gold: price });
    });
  });

  app.post("/api/class/race/joker/use", async (request) => {
    await asPlayer(request, async (tx, player) => {
      const state = await running(tx, player, "tactician");
      const { schoolClass, row } = state;
      const blocked = jokerUseBlocker(row);
      if (blocked) throw new HttpError(409, blocked);
      row.jokers--;
      row.needs = row.needs.map((n) => ({ ...n, given: n.quantity }));
      await log(tx, schoolClass.id, player, "jokerUsed");
      await finishObjective(tx, player, state);
      await save(tx, row);
    });
  });

  app.post("/api/class/race/knowledge", { schema: { body: object({ id: ITEM }) } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { schoolClass, row } = await running(tx, player, "researcher");
      const k = treeOf(schoolClass.school).find((o) => o.id === request.body.id);
      if (!k) throw new HttpError(404, say("errors.unknownKnowledge"));
      if (row.knowledge_points < 1) throw new HttpError(409, say("errors.noKnowledgePoint"));
      const blocked = knowledgeBlocker(k, learnedIn(row), row.knowledge_earned);
      if (blocked) throw new HttpError(409, blocked);
      row.knowledge_points--;
      row.knowledge[k.id] = (row.knowledge[k.id] ?? 0) + 1;
      if (k.id === "spy") row.spied = spyOn(schoolClass.school, randomInt);
      await save(tx, row);
      await log(tx, schoolClass.id, player, "learned", { details: { knowledge: k.id, points: row.knowledge[k.id] } });
      if (k.id === "spy") await log(tx, schoolClass.id, player, "learned", { details: { knowledge: row.spied!, points: 1 } });
    });
  });

  app.post(
    "/api/class/race/action",
    { schema: { body: object({ id: oneOf([...ONCE, ...ON_NEED, "tp"]), item: optional(ITEM) }) } },
    async (request) => {
      const { id, item = null } = request.body;
      await asPlayer(request, async (tx, player) => {
        const state = await running(tx, player, id === "tp" ? undefined : "tactician");
        await runAction(tx, player, state, id, item);
        await finishObjective(tx, player, state);
        await save(tx, state.row);
      });
    },
  );

  app.post(
    "/api/class/race/wheels",
    { schema: { body: object({ lines: list(integer(0, maxSteps(1)), { minItems: LINES, maxItems: LINES }) }) } },
    async (request) => {
      const { lines } = request.body;
      await asPlayer(request, async (tx, player) => {
        const { schoolClass, members, row } = await openRace(tx, player, "treasurer");
        const { running, season } = raceAt();
        if (running) throw new HttpError(409, say("errors.truceOnly"));
        const spent = lines.reduce((sum, n) => sum + n, 0);
        const reached = reachedRewards(lines);
        if (reached.length === 0) throw new HttpError(409, say("errors.noReward"));
        if (!row || row.wheels < spent) throw new HttpError(409, say("errors.classWheels"));
        if (Math.max(...lines) > maxSteps(await schoolRank(tx, season, schoolClass.school))) throw new HttpError(409, say("errors.schoolRank"));
        row.wheels -= spent;
        await save(tx, row);
        const rewarded = await rewardedMembers(tx, schoolClass, members, season);
        for (const reward of reached) await giveReward(tx, schoolClass, members, rewarded, reward);
        await log(tx, schoolClass.id, player, "rewards", { details: { rewards: reached.map((r) => rewardSummary(r.id)) } });
      });
    },
  );

  app.post("/api/class/race/award", { schema: { body: object({ item: ITEM, username: text(40) }) } }, async (request) => {
    const { item, username } = request.body;
    await asPlayer(request, async (tx, player) => {
      const { schoolClass, members } = await openRace(tx, player, "treasurer");
      const member = findMember(members, username);
      if (!isFounder(schoolClass, member)) throw new HttpError(409, say("errors.lateMember"));
      if (Object.values(DOUBLERS).includes(item)) throw new HttpError(409, say("errors.sharedItem"));
      const recipe = recipeInChest(item);
      if (recipe) {
        const { rowCount } = await tx.query("SELECT 1 FROM gifts WHERE user_id = $1 AND gift->>'recipe' = $2", [member.user_id, recipe]);
        if (rowCount || (await knownRecipes(tx, member.user_id)).has(recipe)) throw new HttpError(409, say("errors.knowsRecipe"));
      }
      await takeItem(tx, schoolClass.id, item);
      await offer(tx, [member], "class:award", recipe ? { recipe } : { items: { [item]: 1 } });
      await log(tx, schoolClass.id, player, "awarded", { target: member.user_id, details: { award: chestItemName(item) } });
    });
  });

  app.post("/api/class/race/double", { schema: { body: object({ what: oneOf(Object.keys(DOUBLERS) as (keyof typeof DOUBLERS)[]) }) } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const { what } = request.body;
      const { schoolClass, row } = await running(tx, player);
      let items: Quantities;
      if (what === "brew") {
        if (!player.last_brew) throw new HttpError(409, say("errors.cannotDouble"));
        items = { [player.last_brew.item]: player.last_brew.quantity };
        await tx.query("UPDATE players SET last_brew = NULL WHERE user_id = $1", [player.user_id]);
      } else {
        const { rows: [play] } = await tx.query<{ id: number; gains: { items: Quantities }; doubled: boolean; ended_at: Date }>(
          "SELECT id, gains, doubled, ended_at FROM plays WHERE user_id = $1 AND status = 'finished' ORDER BY ended_at DESC LIMIT 1",
          [player.user_id],
        );
        if (!play || play.ended_at < raceStart(row.season)) throw new HttpError(409, say("errors.playFirst"));
        if (play.doubled) throw new HttpError(409, say("errors.alreadyDoubled"));
        items = Object.fromEntries(Object.entries(play.gains.items).filter(([item]) => rankOfElement(item) !== null));
        await tx.query("UPDATE plays SET doubled = true WHERE id = $1", [play.id]);
      }
      await takeItem(tx, schoolClass.id, DOUBLERS[what]);
      await change(tx, player.user_id, items, `class:double:${what}`);
      return { items };
    }),
  );

  app.post(
    "/api/class/chest/reputation",
    { schema: { body: object({ target: oneOf(["guild", "school"]), points: integer(1, 1_000_000) }) } },
    async (request) => {
      const { target, points } = request.body;
      await asPlayer(request, async (tx, player) => {
        const { schoolClass, row } = await running(tx, player);
        if (!powerOf(learnedIn(row), target === "guild" ? "gugive" : "scgive")) throw new HttpError(409, say("errors.needsKnowledge"));
        const school = target === "guild" ? "gu" : schoolClass.school;
        if ((await readReputations(tx, player.user_id))[school] < points) throw new HttpError(409, say("errors.fewReputation"));
        await changeReputation(tx, player.user_id, { [school]: -points }, `class:gift:${schoolClass.id}`);
        await changeChest(tx, schoolClass.id, { [target === "guild" ? "guild_reputation" : "school_reputation"]: points });
        await log(tx, schoolClass.id, player, "reputation", { details: { school, points } });
        await count(tx, player.user_id, { rdonr: points });
      });
    },
  );
}
