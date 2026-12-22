import { randomInt } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import type { FastifyInstance } from "fastify";
import { isStartFace, RANK, SCHOOL, START_CHOICES, type Frame } from "../avatarParts.ts";
import { drawAvatar, type AvatarData } from "./avatarDrawing.ts";
import { HttpError } from "./errors.ts";
import { readData } from "./items.ts";
import type { FaceChange } from "./recipes.ts";
import type { School } from "./schools.ts";
import type { AsPlayer } from "./wallet.ts";

export const randomFace = () => START_CHOICES.map((n) => (n ? randomInt(n) : 0));

// Codes spéciaux des recettes : échange de genre, puis changement de personnage.
const SWAP_GENDER = -1;
const SWAP_FAMILY = -2;

export function changeFace(face: number[], changes: FaceChange[], jokerValue: (part: number) => number): number[] {
  const next = [...face];
  for (const c of changes) {
    if (c.type === "step") {
      next[c.part] = next[c.part] + c.by < 0 ? 99 : next[c.part] + c.by;
    } else if (c.type === "random") {
      const others = Array.from({ length: c.count }, (_, i) => c.from + i).filter((v) => v !== next[c.part]);
      if (others.length) next[c.part] = others[randomInt(others.length)];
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

/** SQL : apparence portée en ce moment, métamorphose comprise. Le bonhomme de neige (xmav) cache les autres. `players` est le nom de la table dans la requête. */
export const wornFace = (players: string) =>
  `coalesce((SELECT e.face FROM player_effects e WHERE e.user_id = ${players}.user_id AND e.expires_at > now() ORDER BY e.effect = 'xmav' DESC, e.expires_at DESC LIMIT 1), ${players}.face)`;

/** Numéros des écoles dans le jeu d'origine : ils choisissent les couleurs de l'uniforme. */
const SCHOOL_COLORS: Record<School, number> = { gu: 0, gm: 1, ap: 2, sk: 3, jz: 4 };
/** Premier niveau de chaque tenue : profane, aspirant, apprenti, presqualchimiste, alchimiste, professeur. */
const OUTFIT_GRADES = [0, 1, 4, 7, 8, 13];

/** Apparence à montrer, avec l'uniforme de l'école et du niveau, sous la forme lue par `/api/avatars`. */
export function avatarOf({ face, school, grade }: { face: number[]; school: School; grade: number }): string {
  const shown = [...face];
  shown[SCHOOL] = SCHOOL_COLORS[school];
  shown[RANK] = OUTFIT_GRADES.findLastIndex((from) => grade >= from);
  return shown.join(".");
}

/** Premier personnage métamorphosé : courgesprits, bonhomme de neige, livre, fantôme, squelette et fée. */
const METAMORPHOSES = 8;
const compress = promisify(gzip);

export function registerFaces(app: FastifyInstance, asPlayer: AsPlayer) {
  const people = readData<AvatarData>("avatar");
  const metamorphoses = readData<AvatarData>("avatarMisc");

  app.get<{ Params: { frame: Frame; face: string } }>(
    "/api/avatars/:frame/:face",
    {
      // Un dessin ne change jamais : le navigateur le garde, une page peut donc en montrer plusieurs.
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
      schema: {
        params: {
          type: "object",
          properties: { frame: { enum: ["portrait", "full", "figure"] }, face: { type: "string", pattern: "^\\d{1,4}(\\.\\d{1,4}){26}$" } },
        },
      },
    },
    async (request, reply) => {
      const face = request.params.face.split(".").map(Number);
      const svg = drawAvatar(face[0] < METAMORPHOSES ? people : metamorphoses, face, request.params.frame);
      reply.type("image/svg+xml").headers({ "cache-control": "public, max-age=31536000, immutable", vary: "accept-encoding" });
      if (!/\bgzip\b/.test(String(request.headers["accept-encoding"]))) return svg;
      return reply.header("content-encoding", "gzip").send(await compress(svg));
    },
  );

  /** Le personnage se choisit une seule fois. Ensuite, seules les recettes le changent. */
  app.post<{ Body: { face: number[] } }>(
    "/api/me/face",
    {
      schema: {
        body: {
          type: "object",
          required: ["face"],
          additionalProperties: false,
          properties: { face: { type: "array", minItems: START_CHOICES.length, maxItems: START_CHOICES.length, items: { type: "integer" } } },
        },
      },
    },
    async (request, reply) => {
      const { face } = request.body;
      if (!isStartFace(face)) throw new HttpError(400, "Cette apparence n'est pas proposée aux nouveaux joueurs.");
      await asPlayer(request, async (tx, player) => {
        if (player.face_chosen) throw new HttpError(409, "Vous avez déjà choisi votre personnage.");
        await tx.query("UPDATE players SET face = $2, face_chosen = true WHERE user_id = $1", [player.user_id, face]);
      });
      return reply.code(204).send();
    },
  );
}
