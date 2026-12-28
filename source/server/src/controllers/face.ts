import { say } from "@naturalchimie/common/text.ts";
import { isStartFace, START_CHOICES } from "@naturalchimie/common/avatarParts.ts";
import { drawAvatar, type AvatarData } from "../views/avatarDrawing.ts";
import { HttpError } from "../core/errors.ts";
import { readData } from "../models/world/items.ts";
import { integer, list, object, oneOf, pattern, type App } from "../core/routes.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { METAMORPHOSES, compress } from "../models/player/face.ts";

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
      if (!isStartFace(face)) throw new HttpError(400, say("errors.badFace"));
      await asPlayer(request, async (tx, player) => {
        if (player.face_chosen) throw new HttpError(409, say("errors.faceChosen"));
        await tx.query("UPDATE players SET face = $2, face_chosen = true WHERE user_id = $1", [player.user_id, face]);
      });
    },
  );
}
