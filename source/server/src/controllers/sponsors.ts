import { gradeName } from "@naturalchimie/common/names.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { Sponsored } from "@naturalchimie/common/contract.ts";
import { avatarOf, wornFace } from "../models/player/face.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { App } from "../core/routes.ts";
import { SPONSOR_STEPS } from "../models/player/sponsors.ts";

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
