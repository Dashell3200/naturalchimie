import { randomInt } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import type { School } from "@naturalchimie/common/schoolNames.ts";
import { isStartFace, RANK, SCHOOL, START_CHOICES } from "@naturalchimie/common/avatarParts.ts";
import { drawAvatar, type AvatarData } from "./avatarDrawing.ts";
import { HttpError } from "./errors.ts";
import { readData } from "./items.ts";
import { pick } from "./random.ts";
import type { FaceChange } from "./recipes.ts";
import { integer, list, object, oneOf, pattern, type App } from "./routes.ts";
import type { AsPlayer } from "./asPlayer.ts";

export const randomFace = () => START_CHOICES.map((n) => (n ? randomInt(n) : 0));

// Special recipe codes: gender swap, then character change.
const SWAP_GENDER = -1;
const SWAP_FAMILY = -2;

export function changeFace(face: number[], changes: FaceChange[], jokerValue: (part: number) => number): number[] {
  const next = [...face];
  for (const c of changes) {
    if (c.type === "step") {
      next[c.part] = next[c.part] + c.by < 0 ? 99 : next[c.part] + c.by;
    } else if (c.type === "random") {
      const others = Array.from({ length: c.count }, (_, i) => c.from + i).filter((v) => v !== next[c.part]);
      if (others.length) next[c.part] = pick(others);
    } else if (c.part === SWAP_GENDER) {
      if (next[0] < 6) next[0] ^= 1;
    } else if (c.part === SWAP_FAMILY) {
      if (next[0] < 6) next[0] = (next[0] + 2 * (1 + randomInt(2))) % 6;
    } else {
      next[c.part] = c.value + jokerValue(c.part);
    }
  }
  return next;
}

/** SQL: appearance currently worn, metamorphosis included. The snowman (xmav) hides the others. `players` is the table's name in the query. */
export const wornFace = (players: string) =>
  `coalesce((SELECT e.face FROM player_effects e WHERE e.user_id = ${players}.user_id AND e.expires_at > now() ORDER BY e.effect = 'xmav' DESC, e.expires_at DESC LIMIT 1), ${players}.face)`;

/** Numbers of the schools in the original game: they choose the uniform's colors. */
const SCHOOL_COLORS: Record<School, number> = { gu: 0, gm: 1, ap: 2, sk: 3, jz: 4 };
/** First level of each of the six outfits (GRADE_AVATAR, in Data.hx). */
const OUTFIT_GRADES = [0, 4, 8, 11, 13, 15];

/** Appearance to show, with the uniform of the school and level, in the form read by `/api/avatars`. */
export function avatarOf({ face, school, grade }: { face: number[]; school: School; grade: number }): string {
  const shown = [...face];
  shown[SCHOOL] = SCHOOL_COLORS[school];
  shown[RANK] = OUTFIT_GRADES.findLastIndex((from) => grade >= from);
  return shown.join(".");
}

/** First metamorphosed character: courgesprits, snowman, book, ghost, skeleton and fairy. */
const METAMORPHOSES = 8;
const compress = promisify(gzip);

export function registerFaces(app: App, asPlayer: AsPlayer) {
  const people = readData<AvatarData>("avatar");
  const metamorphoses = readData<AvatarData>("avatarMisc");

  app.get(
    "/api/avatars/:frame/:face",
    {
      // Some layers blend through a style of their own. A drawing never changes: the browser keeps it, so a page can show several.
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
      schema: { params: object({ frame: oneOf(["portrait", "full", "figure"]), face: pattern(/^\d{1,4}(\.\d{1,4}){26}$/) }) },
    },
    async (request, reply) => {
      const face = request.params.face.split(".").map(Number);
      const svg = drawAvatar(face[0] < METAMORPHOSES ? people : metamorphoses, face, request.params.frame);
      reply.type("image/svg+xml").headers({ "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", "cache-control": "public, max-age=31536000, immutable", vary: "accept-encoding" });
      if (!/\bgzip\b/.test(String(request.headers["accept-encoding"]))) return svg;
      return reply.header("content-encoding", "gzip").send(await compress(svg));
    },
  );

  /** The character is chosen only once. After that, only recipes change it. */
  app.post(
    "/api/me/face",
    { schema: { body: object({ face: list(integer(), { minItems: START_CHOICES.length, maxItems: START_CHOICES.length }) }) } },
    async (request) => {
      const { face } = request.body;
      if (!isStartFace(face)) throw new HttpError(400, "Cette apparence n'est pas proposée aux nouveaux joueurs.");
      await asPlayer(request, async (tx, player) => {
        if (player.face_chosen) throw new HttpError(409, "Vous avez déjà choisi votre personnage.");
        await tx.query("UPDATE players SET face = $2, face_chosen = true WHERE user_id = $1", [player.user_id, face]);
      });
    },
  );
}
