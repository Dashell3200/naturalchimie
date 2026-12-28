/** Conversations with characters. The server keeps the current line and checks each answer. */
import { placeName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { acquire, lose } from "../player/belongings.ts";
import { takePhoto } from "../world/christmas.ts";
import { isTrue, type Facts } from "../world/conditions.ts";
import { cupPlace } from "../world/cup.ts";
import type { Tx } from "../../core/db.ts";
import { dialogById, dialogs, faceOf, type Dialog } from "./dialogData.ts";
import { canVisitSchools, joinSchool } from "../world/enrolment.ts";
import { cutHair } from "../player/hairdresser.ts";
import { HttpError } from "../../core/errors.ts";
import { CTHULHU, readFacts } from "../world/facts.ts";
import { keeperOnDuty } from "../world/keeper.ts";
import { acceptTonic } from "../player/owl.ts";
import { places } from "../world/places.ts";
import { learnRecipe } from "../player/progress.ts";
import type { DialogView, Notice, Reply, WithNotices, DialogPage } from "@naturalchimie/common/contract.ts";
import { goTo, requireNoPlay, reread, type Player, endConversation } from "../player/player.ts";
import { negate, addQuantities, type Quantities } from "@naturalchimie/common/quantities.ts";
import { describeQuest, expectedDialogs, finishDialog, hearPhase, questOffers, settleQuest, type ActiveQuest } from "./quests.ts";
import { change, neverGiven } from "../player/wallet.ts";
import { changeReputation, ENROLMENT_PLACES } from "../world/schools.ts";
import { barterPlace } from "../world/barter.ts";

/** Dialogue of each cauldron keeper, and dialogues that follow two quest recipes. */
const KEEPER_DIALOGS: Record<string, string> = { tuto: "tuto_1", g1: "g1_dialog", g2: "g2_dialog", g3: "g3_dialog", g4: "g4_dialog" };
const AFTER_RECIPE: Record<string, string> = { qkevin: "keeper_qkevin", qcthu: "keeper_cthul" };

/** Step before the first line, when it is up to the player to approach the character. */
export const OPENING = "";
export const CONTINUE = "continue";
const LEAVE = "end";
/** Pages a dialogue can lead to. */
const PAGES: readonly DialogPage[] = ["play", "quest", "profile", "album", "wheel", "sponsored", "messages"];
/** Those who receive at the entrance of a closed place. */
export const GUIDES = new Set(places.flatMap((p) => p.closed.flatMap((c) => c.dialog ?? [])));
/** Characters who change place with the calendar. */
const TRAVELLERS: Record<string, () => string> = { schoolCup: cupPlace, qpumpkintroc: barterPlace };

/** Characters to talk to here. Dialogues awaited by the followed quest come first. */
export function availableDialogs(player: Player, facts: Facts, active: ActiveQuest | null): { dialog: Dialog; forQuest: boolean }[] {
  const expected = expectedDialogs(active, player.place_id);
  const open = dialogs.filter((d) => d.kind === "open" && (d.id in TRAVELLERS ? TRAVELLERS[d.id]() === player.place_id : d.place === player.place_id || (d.place === null && d.auto)) && isTrue(d.condition, facts));
  const onDuty = keeperOnDuty(player, facts.quest?.id ?? null);
  const keeper = onDuty && dialogById.get(KEEPER_DIALOGS[onDuty.id])!;
  return [...expected.map((dialog) => ({ dialog, forQuest: true })), ...[...open, ...(keeper ? [keeper] : [])].map((dialog) => ({ dialog, forQuest: false }))];
}

export const describeDialog = ({ dialog, forQuest }: { dialog: Dialog; forQuest: boolean }) => ({
  id: dialog.id,
  // Some dialogues have a working name, never shown in the original game.
  name: forQuest && dialog.auto ? dialog.person ?? say("events.someoneWaits") : dialog.name ?? dialog.person ?? say("events.someoneTalks"),
  forQuest,
  auto: dialog.auto,
});

/** What the player has in front of them. */

/** A line of a dialogue, or a choice the player has: some call them by their name. */
const line = (dialog: Dialog, id: string, facts: Facts) => say(`dialogs.${dialog.id}.${id}`, { user: facts.username });

export function choicesOf(dialog: Dialog, phase: string, facts: Facts): DialogView["choices"] {
  if (phase === OPENING) return ["begin", LEAVE].filter((id) => dialog.links[id]).map((id) => ({ id, text: line(dialog, `answer.${id}`, facts) }));
  const { next = [], go } = dialog.phases[phase];
  if (go?.startsWith("dialog:") || go === "recall") return [{ id: CONTINUE, text: say("common.continue") }];
  const choices = next.flatMap((id) => {
    const link = dialog.links[id];
    return !link ? [{ id, text: say("common.continue") }] : isTrue(link.condition, facts) ? [{ id, text: line(dialog, `answer.${id}`, facts) }] : [];
  });
  if (choices.length && dialog.links[LEAVE] && !next.includes(LEAVE)) choices.push({ id: LEAVE, text: line(dialog, `answer.${LEAVE}`, facts) });
  return choices;
}

/** Applies a line: what it gives, takes or changes. */
async function hear(tx: Tx, player: Player, dialog: Dialog, phaseId: string, active: ActiveQuest | null): Promise<Quantities> {
  const phase = dialog.phases[phaseId];
  const { user_id } = player;
  if (dialog.kind === "quest" && !(await hearPhase(tx, user_id, active!, dialog.id, phaseId, phase.questGive, phase.questTake))) return {};
  const cause = `dialog:${dialog.id}`;
  // A quest abandoned then accepted again tells its story once more, without giving its items twice.
  const give = phase.give && dialog.kind === "quest" ? await neverGiven(tx, user_id, phase.give, cause) : phase.give ?? {};
  await change(tx, user_id, { ...give, gold: phase.gold ?? 0 }, cause);
  await change(tx, user_id, negate(phase.take ?? {}), cause);
  await acquire(tx, user_id, ...(phase.effects ?? []), ...(phase.collection ? [phase.collection] : []));
  await lose(tx, user_id, ...(phase.noEffects ?? []), ...(phase.noCollection ? [phase.noCollection] : []));
  if (phase.recipe) await learnRecipe(tx, user_id, phase.recipe);
  if (phase.reputation) await changeReputation(tx, user_id, { [phase.reputation.school]: phase.reputation.amount }, cause);
  if (phase.go?.startsWith("join:")) await joinSchool(tx, player, phase.go.slice(5));
  if (phase.go?.startsWith("hair:")) await cutHair(tx, player, Number(phase.go.slice(5)));
  const photo = phase.go === "photo" ? await takePhoto(tx, player) : phase.go === "tonic" ? await acceptTonic(tx, player) : {};
  return addQuantities(addQuantities(give, phase.questGive ?? {}), photo);
}

/** Plays a line and prepares the possible answers. */
export async function enter(tx: Tx, player: Player, dialog: Dialog, phaseId: string, active: ActiveQuest | null): Promise<DialogView> {
  const { user_id } = player;
  const phase = phaseId === OPENING ? null : dialog.phases[phaseId];
  const items = phase ? await hear(tx, player, dialog, phaseId, active) : {};
  const facts = await readFacts(tx, await reread(tx, player));
  const choices = choicesOf(dialog, phaseId, facts);
  if (choices.length) {
    await tx.query(
      `INSERT INTO conversations (user_id, dialog, phase) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET dialog = excluded.dialog, phase = excluded.phase`,
      [user_id, dialog.id, phaseId],
    );
  } else {
    await endConversation(tx, user_id);
    if (dialog.kind === "quest" && active && !phase!.next && !phase!.failed) await finishDialog(tx, user_id, active, dialog.id);
  }
  const offers = phase?.quests ? await questOffers(tx, await reread(tx, player), facts, phase.quests) : null;
  return {
    dialog: dialog.id,
    person: dialog.person ?? dialog.name ?? say("events.someoneTalks"),
    text: phase && !phase.silent ? line(dialog, phaseId, facts) : null,
    narration: phase?.narration ?? false,
    scene: GUIDES.has(dialog.id) ? dialog.place : null,
    face: phase?.narration ? null : faceOf(dialog.look, phase?.frame),
    choices,
    go: phase?.go === "photo" ? "album" : PAGES.find((page) => page === phase?.go) ?? null,
    haunted: facts.belongings.has(CTHULHU),
    items,
    offers: offers && offers.open.map(({ quest, story }) => ({ id: quest.id, name: story.name, text: story.begin.text, daily: quest.daily })),
    locked: offers?.locked ?? [],
  };
}

/** Takes the open day teleporter to a school's enrolment office. */
export async function visitSchool(tx: Tx, player: Player, school: string) {
  await requireNoPlay(tx, player);
  const place = ENROLMENT_PLACES[school as School];
  if (!place || !canVisitSchools(player, await readFacts(tx, player))) throw new HttpError(409, say("errors.openDaysOver"));
  await goTo(tx, player, place);
  return say("events.teleported", { place: placeName(place) });
}

export const answer = async (tx: Tx, before: Player, view: DialogView | null, notices: Notice[] = []): Promise<WithNotices<Reply>> => {
  const settled = await settleQuest(tx, before);
  const player = await reread(tx, before);
  return { view, notices: [...notices, ...settled.notices], quest: settled.active && describeQuest(settled.active, player, await readFacts(tx, player)) };
};

/** End of a quest recipe: the cauldron keeper sometimes has something to say. */
export async function talkAfterRecipe(tx: Tx, player: Player, recipe: string) {
  const id = AFTER_RECIPE[recipe];
  return answer(tx, player, id ? await enter(tx, player, dialogById.get(id)!, "begin", null) : null);
}
