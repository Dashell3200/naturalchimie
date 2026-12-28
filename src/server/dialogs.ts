/** Conversations avec les personnages. Le serveur garde la réplique en cours et vérifie chaque réponse. */
import type { FastifyInstance } from "fastify";
import { takePhoto } from "./christmas.ts";
import { isTrue, type Facts } from "./conditions.ts";
import { cupPlace } from "./cup.ts";
import type { Tx } from "./db.ts";
import { dialogById, dialogs, faceOf, type Dialog } from "./dialogData.ts";
import { canVisitSchools, joinSchool } from "./enrolment.ts";
import { cutHair } from "./hairdresser.ts";
import { HttpError } from "./errors.ts";
import { CTHULHU, readFacts } from "./facts.ts";
import { keeperOnDuty } from "./keeper.ts";
import { acceptTonic, followToAltus } from "./owl.ts";
import { findPlace, guideAt, OPEN_DAYS_PLACE, placeName, places } from "./places.ts";
import { learnRecipe } from "./progress.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Notice } from "../contract.ts";
import { goTo, requireNoPlay, reread, type Player } from "./player.ts";
import { addQuantities, type Quantities } from "../quantities.ts";
import { describeQuest, expectedDialogs, finishDialog, hearPhase, questOffers, settleQuest, type ActiveQuest } from "./quests.ts";
import { change } from "./wallet.ts";
import { changeReputation, ENROLMENT_PLACES, type School } from "./schools.ts";
import { trocPlace } from "./troc.ts";
import { WHEEL_PLACE } from "./wheel.ts";

/** Dialogue de chaque gardien des chaudrons, et dialogues qui suivent deux recettes de quête. */
const KEEPER_DIALOGS: Record<string, string> = { tuto: "tuto_1", g1: "g1_dialog", g2: "g2_dialog", g3: "g3_dialog", g4: "g4_dialog" };
const AFTER_RECIPE: Record<string, string> = { qkevin: "keeper_qkevin", qcthu: "keeper_cthul" };

/** Étape avant la première réplique, quand c'est au joueur d'aborder le personnage. */
const OPENING = "";
const CONTINUE = "continue";
const LEAVE = "end";
/** Pages où un dialogue peut mener. */
const PAGES = ["play", "quest", "profile", "album", "wheel", "sponsored", "messages"];
/** Ceux qui reçoivent à l'entrée d'un lieu fermé. */
const GUIDES = new Set(places.flatMap((p) => p.closed.flatMap((c) => c.dialog ?? [])));
/** Personnages qui changent de lieu avec le calendrier. */
const TRAVELLERS: Record<string, () => string> = { schoolCup: cupPlace, qpumpkintroc: trocPlace };

/** Personnages à qui parler ici. Les dialogues attendus par la quête suivie passent en premier. */
export function availableDialogs(player: Player, facts: Facts, active: ActiveQuest | null): { dialog: Dialog; forQuest: boolean }[] {
  const expected = expectedDialogs(active, player.place_id);
  const open = dialogs.filter((d) => d.kind === "open" && (d.id in TRAVELLERS ? TRAVELLERS[d.id]() === player.place_id : d.place === player.place_id || (d.place === null && d.auto)) && isTrue(d.condition, facts));
  const onDuty = keeperOnDuty(player, facts.quest?.id ?? null);
  const keeper = onDuty && dialogById.get(KEEPER_DIALOGS[onDuty.id])!;
  return [...expected.map((dialog) => ({ dialog, forQuest: true })), ...[...open, ...(keeper ? [keeper] : [])].map((dialog) => ({ dialog, forQuest: false }))];
}

export const describeDialog = ({ dialog, forQuest }: { dialog: Dialog; forQuest: boolean }) => ({
  id: dialog.id,
  // Certains dialogues ont un nom de travail, jamais montré dans le jeu d'origine.
  name: forQuest && dialog.auto ? dialog.person ?? "Quelqu'un vous attend" : dialog.name || dialog.person || "Quelqu'un vous parle",
  forQuest,
  auto: dialog.auto,
});

type Choice = { id: string; text: string };
/** Ce que le joueur a sous les yeux. */
export type DialogView = {
  dialog: string;
  person: string;
  text: string;
  narration: boolean;
  /** Lieu à montrer, quand la scène se passe ailleurs que là où est le joueur. */
  scene: string | null;
  /** Dessin de celui qui parle. */
  face: string | null;
  choices: Choice[];
  /** Page à ouvrir ensuite, parmi `PAGES`. */
  go: string | null;
  /** Vrai quand un halo vert baigne les lieux. */
  haunted: boolean;
  items: Quantities;
  offers: { id: string; name: string; text: string; daily: boolean }[] | null;
  locked: { id: string; name: string; reason: string }[];
};

function choicesOf(dialog: Dialog, phase: string, facts: Facts): Choice[] {
  if (phase === OPENING) return ["begin", LEAVE].filter((id) => dialog.links[id]).map((id) => ({ id, text: dialog.links[id].text }));
  const { next = [], go } = dialog.phases[phase];
  if (go?.startsWith("dialog:") || go === "recall") return [{ id: CONTINUE, text: "Continuer" }];
  const choices = next.flatMap((id) => {
    const link = dialog.links[id];
    return !link ? [{ id, text: "Continuer" }] : isTrue(link.condition, facts) ? [{ id, text: link.text }] : [];
  });
  if (choices.length && dialog.links[LEAVE] && !next.includes(LEAVE)) choices.push({ id: LEAVE, text: dialog.links[LEAVE].text });
  return choices;
}

/** Applique une réplique : ce qu'elle donne, prend ou change. */
async function hear(tx: Tx, player: Player, dialog: Dialog, phaseId: string, active: ActiveQuest | null): Promise<Quantities> {
  const phase = dialog.phases[phaseId];
  const { user_id } = player;
  if (dialog.kind === "quest" && !(await hearPhase(tx, user_id, active!, dialog.id, phaseId, phase.questGive, phase.questTake))) return {};
  const cause = `dialog:${dialog.id}`;
  await change(tx, user_id, { ...phase.give, gold: phase.gold ?? 0 }, cause);
  await change(tx, user_id, Object.fromEntries(Object.entries(phase.take ?? {}).map(([item, n]) => [item, -n])), cause);
  for (const item of [...(phase.effects ?? []), ...(phase.collection ? [phase.collection] : [])]) {
    await tx.query("INSERT INTO belongings (user_id, item) VALUES ($1, $2) ON CONFLICT DO NOTHING", [user_id, item]);
  }
  const lost = [...(phase.noEffects ?? []), ...(phase.noCollection ? [phase.noCollection] : [])];
  if (lost.length) await tx.query("DELETE FROM belongings WHERE user_id = $1 AND item = ANY($2)", [user_id, lost]);
  if (phase.recipe) await learnRecipe(tx, user_id, phase.recipe);
  if (phase.reputation) await changeReputation(tx, user_id, { [phase.reputation.school]: phase.reputation.amount }, cause);
  if (phase.go?.startsWith("join:")) await joinSchool(tx, player, phase.go.slice(5));
  if (phase.go?.startsWith("hair:")) await cutHair(tx, player, Number(phase.go.slice(5)));
  const photo = phase.go === "photo" ? await takePhoto(tx, player) : phase.go === "tonic" ? await acceptTonic(tx, player) : {};
  return addQuantities(addQuantities(phase.give ?? {}, phase.questGive ?? {}), photo);
}

/** Fait entendre une réplique et prépare les réponses possibles. */
async function enter(tx: Tx, player: Player, dialog: Dialog, phaseId: string, active: ActiveQuest | null): Promise<DialogView> {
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
    await tx.query("DELETE FROM conversations WHERE user_id = $1", [user_id]);
    if (dialog.kind === "quest" && active && !phase!.next && !phase!.failed) await finishDialog(tx, user_id, active, dialog.id);
  }
  const offers = phase?.quests ? await questOffers(tx, await reread(tx, player), facts, phase.quests) : null;
  return {
    dialog: dialog.id,
    person: dialog.person ?? dialog.name,
    text: phase?.text.replaceAll("::user::", facts.username) ?? "",
    narration: phase?.narration ?? false,
    scene: GUIDES.has(dialog.id) ? dialog.place : null,
    face: phase?.narration ? null : faceOf(dialog.look, phase?.frame),
    choices,
    go: phase?.go === "photo" ? "album" : phase?.go && PAGES.includes(phase.go) ? phase.go : null,
    haunted: facts.belongings.has(CTHULHU),
    items,
    offers: offers && offers.open.map(({ quest, story }) => ({ id: quest.id, name: story.name, text: story.begin.text, daily: quest.daily })),
    locked: offers?.locked ?? [],
  };
}

/** Prend le téléporteur des portes ouvertes vers le bureau des inscriptions d'une école. */
async function visitSchool(tx: Tx, player: Player, school: string) {
  await requireNoPlay(tx, player);
  const place = ENROLMENT_PLACES[school as School];
  if (!place || !canVisitSchools(player, await readFacts(tx, player))) throw new HttpError(409, "Ce téléporteur ne marche que pendant les portes ouvertes.");
  await goTo(tx, player, place);
  return `Le téléporteur vous dépose à destination : ${placeName(place)}.`;
}

const answer = async (tx: Tx, before: Player, view: DialogView | null, notices: Notice[] = []) => {
  const settled = await settleQuest(tx, before);
  const player = await reread(tx, before);
  return { view, notices: [...notices, ...settled.notices], quest: settled.active && describeQuest(settled.active, player, await readFacts(tx, player)) };
};

/** Fin d'une recette de quête : le gardien des chaudrons a parfois son mot à dire. */
export async function talkAfterRecipe(tx: Tx, player: Player, recipe: string) {
  const id = AFTER_RECIPE[recipe];
  return answer(tx, player, id ? await enter(tx, player, dialogById.get(id)!, "begin", null) : null);
}

export function registerDialogs(app: FastifyInstance, asPlayer: AsPlayer) {
  const body = (name: string) => ({
    schema: { body: { type: "object", required: [name], additionalProperties: false, properties: { [name]: { type: "string", maxLength: 30 } } } },
  });

  app.post<{ Body: { dialog: string } }>("/api/talk", body("dialog"), (request) =>
    asPlayer(request, async (tx, player) => {
      const { active } = await settleQuest(tx, player);
      const facts = await readFacts(tx, player);
      const available = availableDialogs(player, facts, active);
      // On parle à ceux-là en cliquant sur leur lieu, sur la carte.
      const guide = GUIDES.has(request.body.dialog) && dialogById.get(request.body.dialog);
      if (guide && guideAt(findPlace(guide.place!), facts) === guide.id) available.push({ dialog: guide, forQuest: false });
      // Katarina n'est pas dans la liste du lieu : on lui parle depuis la page de sa roue.
      if (player.place_id === WHEEL_PLACE) available.push({ dialog: dialogById.get("wheel")!, forQuest: false });
      const found = available.find(({ dialog }) => dialog.id === request.body.dialog);
      if (!found) throw new HttpError(409, "Cette personne n'est pas disponible ici.");
      const { dialog } = found;
      return answer(tx, player, await enter(tx, player, dialog, dialog.links.begin ? OPENING : "begin", active));
    }),
  );

  app.post<{ Body: { choice: string } }>("/api/talk/answer", body("choice"), (request) =>
    asPlayer(request, async (tx, player) => {
      const { choice } = request.body;
      const { rows: [row] } = await tx.query<{ dialog: string; phase: string }>("SELECT dialog, phase FROM conversations WHERE user_id = $1", [player.user_id]);
      const dialog = row && dialogById.get(row.dialog);
      if (!dialog) throw new HttpError(409, "La conversation est terminée.");
      const { active } = await settleQuest(tx, player);
      if (dialog.kind === "quest" && !expectedDialogs(active, player.place_id).includes(dialog)) {
        throw new HttpError(409, "La conversation est terminée.");
      }
      if (!choicesOf(dialog, row.phase, await readFacts(tx, player)).some((c) => c.id === choice)) throw new HttpError(409, "Cette réponse n'est pas possible.");
      const link = dialog.links[choice];
      const go = choice === CONTINUE ? dialog.phases[row.phase].go! : link?.go;
      // La visite finie, l'organisateur des portes ouvertes n'attend que ceux qui sont venus de la Grande Place.
      if (GUIDES.has(dialog.id) && go?.startsWith("dialog:") && player.place_id !== OPEN_DAYS_PLACE) {
        await tx.query("DELETE FROM conversations WHERE user_id = $1", [player.user_id]);
        return answer(tx, player, null);
      }
      if (go?.startsWith("dialog:")) return answer(tx, player, await enter(tx, player, dialogById.get(go.slice(7))!, "begin", active));
      if (go === "recall") {
        await followToAltus(tx, player);
        return answer(tx, player, null);
      }
      if (link && !link.to) {
        await tx.query("DELETE FROM conversations WHERE user_id = $1", [player.user_id]);
        const text = go?.startsWith("enrol:") ? await visitSchool(tx, player, go.slice(6)) : null;
        return answer(tx, player, null, text ? [{ title: "Portes ouvertes", text }] : []);
      }
      return answer(tx, player, await enter(tx, player, dialog, link?.to ?? choice, active));
    }),
  );

}
