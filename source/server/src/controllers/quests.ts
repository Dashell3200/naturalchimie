import { placeName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { Notice, QuestList, WithNotices } from "@naturalchimie/common/contract.ts";
import type { Tx } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import { readFacts } from "../models/world/facts.ts";
import { questById } from "../models/quests/questSteps.ts";
import { integer, object, text, type App } from "../core/routes.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { reread, type Player } from "../models/player/player.ts";
import { negate } from "@naturalchimie/common/quantities.ts";
import { change } from "../models/player/wallet.ts";
import { MAX_QUESTS, isDone, openIn, endPlace, readQuests, save, add, takeFromBag, finishGoal, settleQuest, finishQuest, followNext, questOffers, giverIsHere, startQuest, describeQuest } from "../models/quests/quests.ts";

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
