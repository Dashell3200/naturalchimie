/** Cadeaux gagnés sans être là (fin de la coupe, récompenses de la classe) et montées en réputation à annoncer. */
import type { Tx } from "./db.ts";
import { drawUnknownRecipes, learnRecipe } from "./progress.ts";
import type { Notice } from "./quests.ts";
import { recipeById } from "./recipes.ts";
import { changeReputation, rankName, SCHOOLS, type Reputations, type School } from "./schools.ts";
import { count, describeTitle } from "./titles.ts";
import { addQuantities, change, type Player, type Quantities } from "./wallet.ts";

/** `rank` et `title` annoncent seulement un nouveau rang de réputation ou un nouveau titre. */
export type Gift = {
  rank?: number;
  /** Titre gagné, comme « quest:15 ». */
  title?: string;
  /** À ajouter aux compteurs des titres. */
  counts?: Record<string, number>;
  /** Joueur qui a lancé une boule de neige. */
  thrower?: string;
  items?: Quantities; reputation?: Partial<Reputations>; recipe?: string; randomRecipe?: { minWeight: number; maxWeight: number };
};

/** Annonce faite au joueur, selon le début de la cause : « class:award » vient de la classe. */
const ANNOUNCEMENTS: Record<string, { title: string; text: string }> = {
  class: { title: "Lutte des classes", text: "Votre classe vous fait gagner ceci. L'historique de la classe donne les détails." },
  photo: { title: "La photo de Noël du jour !", text: "Votre photo souvenir a été tirée au sort et fait la une du journal ! Le Guildian Express vous félicite de ce magnifique coup de pot." },
  cup: { title: "Coupe des écoles", text: "Votre score de la semaine dernière compte parmi les meilleurs de la coupe. Toute votre école en parle !" },
};

/** Le joueur reçoit le cadeau à sa prochaine visite : une transaction ne touche jamais au joueur d'une autre. */
export async function sendGift(tx: Tx, userIds: number[], cause: string, gift: Gift) {
  for (const id of userIds) await tx.query("INSERT INTO gifts (user_id, cause, gift) VALUES ($1, $2, $3)", [id, cause, gift]);
}

/** Remet les cadeaux en attente. Comme pour les quêtes, la réponse au joueur doit contenir les annonces. */
export async function claimGifts(tx: Tx, player: Player): Promise<Notice[]> {
  const { rows } = await tx.query<{ cause: string; gift: Gift }>(
    "WITH taken AS (DELETE FROM gifts WHERE user_id = $1 RETURNING *) SELECT cause, gift FROM taken ORDER BY id",
    [player.user_id],
  );
  const ranks = new Map(rows.flatMap(({ cause, gift }): [School, number][] => (gift.rank === undefined ? [] : [[cause.split(":")[1] as School, gift.rank]])));
  const notices: Notice[] = [...ranks].map(([school, rank]) => ({
    text: `Nouvelle réputation obtenue : **${rankName(rank)}** avec **${SCHOOLS[school]}** !\nDe nouveaux lieux et objets vous sont accessibles dans le royaume.`,
  }));
  for (const [kind, announcement] of Object.entries(ANNOUNCEMENTS)) {
    const gifts = rows.filter((r) => r.cause.startsWith(`${kind}:`));
    if (gifts.length > 0) notices.push({ ...announcement, ...(await receive(tx, player, gifts)) });
  }
  const owls = rows.filter((r) => r.cause.startsWith("sponsor:"));
  if (owls.length > 0) {
    await receive(tx, player, owls);
    // La chouette facteur les annonce elle-même, là où se trouve le joueur.
    await tx.query("INSERT INTO belongings (user_id, item) VALUES ($1, 'gfcall') ON CONFLICT DO NOTHING", [player.user_id]);
  }
  for (const { gift: { thrower } } of rows) {
    if (thrower) notices.push({ title: "Plotch !", text: `**${thrower}** vient de vous lancer une boule de neige en pleine poire !\nVous voilà transformé en **bonhomme de neige** pour 24 heures.` });
  }
  for (const { gift: { title } } of rows) if (title) notices.push({ text: describeTitle(title) });
  const counts = rows.flatMap(({ gift }) => (gift.counts ? [gift.counts] : []));
  for (const amounts of counts) await count(tx, player.user_id, amounts);
  // Un compteur peut faire gagner un titre, annoncé tout de suite.
  return counts.length ? [...notices, ...(await claimGifts(tx, player))] : notices;
}

async function receive(tx: Tx, player: Player, gifts: { cause: string; gift: Gift }[]) {
  let all: Quantities = {};
  const reputation: Partial<Reputations> = {};
  const rewards: string[] = [];
  for (const { cause, gift } of gifts) {
    if (gift.items) {
      await change(tx, player.user_id, gift.items, cause);
      all = addQuantities(all, gift.items);
    }
    if (gift.reputation) {
      await changeReputation(tx, player.user_id, gift.reputation, cause);
      for (const [school, points] of Object.entries(gift.reputation) as [School, number][]) reputation[school] = (reputation[school] ?? 0) + points;
    }
    const recipe = gift.recipe ? recipeById.get(gift.recipe) : gift.randomRecipe && (await drawUnknownRecipes(tx, player, 1, gift.randomRecipe))[0];
    if (recipe) {
      await learnRecipe(tx, player.user_id, recipe.id);
      rewards.push(`Recette : ${recipe.name}`);
    }
  }
  const { tokens, ...items } = all;
  if (tokens) rewards.unshift(`${tokens} pyram${tokens > 1 ? "s" : ""}`);
  for (const [school, points] of Object.entries(reputation)) rewards.push(`${points} points de réputation : ${SCHOOLS[school as School]}`);
  return { rewards, items };
}
