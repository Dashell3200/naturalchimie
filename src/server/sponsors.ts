/** Le parrainage : une chouette d'or pour le parrain à chaque étape de son filleul. */
import type { Sponsored } from "../contract.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { avatarOf, wornFace } from "./face.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { sendGift } from "./gifts.ts";
import { gradeName } from "./progress.ts";
import type { App } from "./routes.ts";
import type { School } from "./schools.ts";

/** Parties terminées par le filleul. L'archive donne 0, 20 et 100 : la première demande ici une vraie partie. */
export const SPONSOR_STEPS = [1, 20, 100];

export async function findSponsor(tx: Tx, username: string): Promise<number> {
  const { rows: [sponsor] } = await tx.query<{ id: number }>("SELECT id FROM users WHERE lower(username) = lower($1)", [username]);
  if (!sponsor) throw new HttpError(404, "Aucun joueur ne porte le pseudo de ce parrain.");
  return sponsor.id;
}

/** À appeler quand une partie se termine, juste avant de l'enregistrer comme finie. */
export async function thankSponsor(tx: Tx, userId: number): Promise<void> {
  const { rows: [{ sponsor, played }] } = await tx.query<{ sponsor: number | null; played: number }>(
    "SELECT sponsor_id AS sponsor, (SELECT count(*)::int FROM plays WHERE user_id = $1 AND status = 'finished') AS played FROM players WHERE user_id = $1",
    [userId],
  );
  const games = played + 1;
  if (sponsor && SPONSOR_STEPS.includes(games)) await sendGift(tx, [sponsor], `sponsor:${userId}:${games}`, { items: { GodFather: 1 } });
}

export function registerSponsors(app: App, asPlayer: AsPlayer) {
  app.get("/api/sponsored", (request) =>
    asPlayer<Sponsored>(request, async (tx, player) => {
      const { rows } = await tx.query<{ username: string; face: number[]; school: School; grade: number; games: number }>(
        `SELECT username, ${wornFace("players")} AS face, school, grade,
           (SELECT count(*)::int FROM plays WHERE plays.user_id = players.user_id AND status = 'finished') AS games
         FROM players JOIN users ON users.id = user_id WHERE sponsor_id = $1 ORDER BY user_id DESC LIMIT 200`,
        [player.user_id],
      );
      return {
        steps: SPONSOR_STEPS,
        friends: rows.map(({ username, games, ...p }) => ({ username, games, avatar: avatarOf(p), gradeName: gradeName(p.grade) })),
      };
    }),
  );
}
