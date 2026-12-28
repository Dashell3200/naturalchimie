/** The Christmas festival: photos with the Poum Noël, gifts, Christmas baubles and snowballs. Odds and quantities from Data.hx. */
import { amountOf, recipeName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { randomInt } from "node:crypto";
import type { Photo, ItemUse } from "@naturalchimie/common/contract.ts";
import { acquire } from "./belongings.ts";
import type { Tx } from "./db.ts";
import { HOUR_MS, parisDay } from "./calendar.ts";
import { HttpError } from "./errors.ts";
import { avatarOf, wornFace } from "./face.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "./counters.ts";
import { giveSmileys } from "./forumPerks.ts";
import { sendGift } from "./gifts.ts";
import type { Player } from "./player.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { findUser } from "./player.ts";
import { pick } from "./random.ts";
import { object, USERNAME, type App } from "./routes.ts";
import { change } from "./wallet.ts";
import { knownRecipes, learnRecipe } from "./progress.ts";
import { pickIndex } from "./recipes.ts";
import { currentSeason } from "./seasons.ts";

const PHOTO_PRIZE = { tokens: 10, SnowBall: 12 };
export const SNOWMAN = { effect: "xmav", family: 11, hours: 24 };

/** Draws a key according to its weight. */
const draw = <K extends string>(weights: Record<K, number>) => (Object.keys(weights) as K[])[pickIndex(Object.values(weights))];

/** Year the festival starts: January belongs to the previous Christmas. */
const christmasOf = (day: string) => Number(day.slice(0, 4)) - (day.slice(5, 7) === "01" ? 1 : 0);

const readFace = async (tx: Tx, player: Player) =>
  (await tx.query<{ face: number[] }>(`SELECT ${wornFace("players")} AS face FROM players WHERE user_id = $1`, [player.user_id])).rows[0].face;

/** The Poum Noël recognizes faces: it offers one gift per appearance. */
export async function deservesPhoto(tx: Tx, player: Player): Promise<boolean> {
  if (currentSeason() !== "xmas") return false;
  const { rowCount } = await tx.query("SELECT 1 FROM christmas_photos WHERE user_id = $1 AND year = $2 AND face = $3", [player.user_id, christmasOf(parisDay()), await readFace(tx, player)]);
  return !rowCount;
}

export async function takePhoto(tx: Tx, player: Player): Promise<Quantities> {
  const face = await readFace(tx, player);
  const { rowCount } = await tx.query("INSERT INTO christmas_photos (user_id, year, face, avatar) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [
    player.user_id, christmasOf(parisDay()), face, avatarOf({ ...player, face }),
  ]);
  if (!rowCount) return {};
  await change(tx, player.user_id, { Gift: 1 }, "photo");
  await acquire(tx, player.user_id, "xface");
  await count(tx, player.user_id, { xmph: 1 });
  return { Gift: 1 };
}

/** Chooses the photo of the day, only once: the newspaper is composed only once. */
export async function drawPhoto(tx: Tx, day: string): Promise<void> {
  if (currentSeason() !== "xmas") return;
  const { rows: [winner] } = await tx.query<{ user_id: number }>(
    `UPDATE christmas_photos SET won_on = $1 WHERE id = (SELECT id FROM christmas_photos WHERE year = $2 AND won_on IS NULL ORDER BY random() LIMIT 1) RETURNING user_id`,
    [day, christmasOf(day)],
  );
  if (winner) await sendGift(tx, [winner.user_id], `photo:${day}`, { items: PHOTO_PRIZE });
}
export async function readPhoto(tx: Tx, day: string) {
  const { rows } = await tx.query<{ username: string; avatar: string }>("SELECT username, avatar FROM christmas_photos JOIN users ON users.id = user_id WHERE won_on = $1", [day]);
  return rows[0] ? { ...rows[0], tokens: PHOTO_PRIZE.tokens, snowballs: PHOTO_PRIZE.SnowBall } : null;
}

const receiveItems = async (tx: Tx, player: Player, item: string, quantity: number, cause: string): Promise<ItemUse> => {
  await change(tx, player.user_id, { [item]: quantity }, cause);
  return { text: amountOf(quantity, item), items: { [item]: quantity } };
};
/** Gives the recipe, or null if the player already has it. */
async function giveRecipe(tx: Tx, player: Player, id: string): Promise<ItemUse | null> {
  if ((await knownRecipes(tx, player.user_id)).has(id)) return null;
  await learnRecipe(tx, player.user_id, id);
  return { text: say("events.recipe", { recipe: recipeName(id) }), items: {} };
}

export async function openChristmasBall(tx: Tx, player: Player): Promise<ItemUse> {
  const kind = draw({ xmcool: 50, xmhu: 50, xmyeah: 50, SnowBall: 80, Choco: 80, xmhat: 1, xmbg: 1 });
  if (kind === "SnowBall" || kind === "Choco") return receiveItems(tx, player, kind, pick([2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 5]), "ball");
  if (kind === "xmhat" || kind === "xmbg") return (await giveRecipe(tx, player, kind)) ?? receiveItems(tx, player, "SnowBall", 4, "ball");
  const quantity = pick([3, 3, 3, 5, 5, 5, 8, 12]);
  await giveSmileys(tx, player.user_id, kind, quantity);
  return { text: say("events.namedSmileys", { n: quantity, kind }), items: {} };
}

export async function openGift(tx: Tx, player: Player): Promise<ItemUse> {
  const kind = draw({ 1: 75, 2: 23, 3: 8, 5: 3, xmhat: 18, xmbg: 18, element: 100 });
  const tokens = async (n: number) => {
    await change(tx, player.user_id, { tokens: n }, "gift");
    return { text: say("events.pyrams", { n }), items: {} };
  };
  if (kind === "xmhat" || kind === "xmbg") return (await giveRecipe(tx, player, kind)) ?? tokens(1);
  if (kind !== "element") return tokens(Number(kind));
  // The last four are the rarest of their family.
  const elements = [14, 18, 22, 26, 15, 19, 23, 27];
  const index = randomInt(elements.length);
  const quantity = pick([1, 1, 1, 1, 1, 2, 2, 2, 2, 3]);
  return receiveItems(tx, player, `Elt(${elements[index]})`, index < 4 && quantity === 1 ? 2 : quantity, "gift");
}

export function registerChristmas(app: App, asPlayer: AsPlayer) {
  /** Throws a snowball: the target turns into a snowman. */
  app.post(
    "/api/items/throw",
    { schema: { body: object({ to: USERNAME }) } },
    (request) =>
      asPlayer<ItemUse>(request, async (tx, player) => {
        const target = await findUser(tx, request.body.to);
        if (target.id === player.user_id) throw new HttpError(409, say("errors.throwElsewhere"));
        const { rowCount: isBlocked } = await tx.query("SELECT 1 FROM player_blocks WHERE user_id = $1 AND blocked_id = $2", [target.id, player.user_id]);
        if (isBlocked) throw new HttpError(403, say("errors.wontPlay"));
        await change(tx, player.user_id, { SnowBall: -1 }, "throw");
        const { rowCount } = await tx.query(
          `INSERT INTO player_effects AS e (user_id, effect, expires_at, face) SELECT user_id, $2, $3, $4::int || face[2:] FROM players WHERE user_id = $1
           ON CONFLICT (user_id, effect) DO UPDATE SET expires_at = excluded.expires_at, face = excluded.face WHERE e.expires_at <= now()`,
          [target.id, SNOWMAN.effect, new Date(Date.now() + SNOWMAN.hours * HOUR_MS), SNOWMAN.family],
        );
        if (!rowCount) throw new HttpError(409, say("errors.alreadySnowman", { name: target.username }));
        const { rows: [me] } = await tx.query<{ username: string }>("SELECT username FROM users WHERE id = $1", [player.user_id]);
        await sendGift(tx, [target.id], "snowball", { thrower: me.username, counts: { xmsm: 1 } });
        return { text: say("events.snowmanHit", { name: target.username, hours: SNOWMAN.hours }), items: {} };
      }),
  );

  app.get("/api/photos", (request) =>
    asPlayer<Photo[]>(request, async (tx, player) => {
      const { rows } = await tx.query<Omit<Photo, "at"> & { taken_at: Date }>(
        "SELECT id, avatar, year, taken_at, won_on IS NOT NULL AS won FROM christmas_photos WHERE user_id = $1 ORDER BY id DESC LIMIT 200",
        [player.user_id],
      );
      return rows.map(({ taken_at, ...photo }) => ({ ...photo, at: taken_at.toISOString() }));
    }),
  );
}
