/** Sponsorship: a golden owl for the sponsor at each step of their sponsored player. */
import { gradeName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { Sponsored } from "@naturalchimie/common/contract.ts";
import type { Tx } from "./db.ts";
import { avatarOf, wornFace } from "./face.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { sendGift } from "./gifts.ts";
import { findUser } from "./player.ts";
import type { App } from "./routes.ts";

/** Plays finished by the sponsored player. The archive gives 0, 20 and 100: here the first one requires a real play. */
const SPONSOR_STEPS = [1, 20, 100];

export async function findSponsor(tx: Tx, username: string): Promise<number> {
  return (await findUser(tx, username, say("errors.unknownSponsor"))).id;
}

/** To be called when a play ends, just before recording it as finished. */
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
