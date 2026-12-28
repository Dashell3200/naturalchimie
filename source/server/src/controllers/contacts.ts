/** The players one knows: contacts, and those one no longer wants to hear from. */
import { gradeName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { Blacklist, Contact } from "@naturalchimie/common/contract.ts";
import { HttpError } from "../core/errors.ts";
import { avatarOf, wornFace } from "../models/player/face.ts";
import { findUser } from "../models/player/player.ts";
import { flag, object, USERNAME, type App } from "../core/routes.ts";
import type { AsPlayer } from "./asPlayer.ts";

const MAX_CONTACTS = 200;

export function registerContacts(app: App, asPlayer: AsPlayer) {
  app.get("/api/blocks", (request) =>
    asPlayer<Blacklist>(request, async (tx, player) => {
      const { rows } = await tx.query<{ username: string }>("SELECT username FROM player_blocks JOIN users ON id = blocked_id WHERE user_id = $1 ORDER BY lower(username)", [player.user_id]);
      return rows.map((r) => r.username);
    }),
  );

  app.get("/api/contacts", (request) =>
    asPlayer<Contact[]>(request, async (tx, player) => {
      const { rows } = await tx.query<{ username: string; face: number[]; school: School; grade: number }>(
        `SELECT username, ${wornFace("p")} AS face, school, grade FROM contacts JOIN users ON id = contact_id JOIN players p ON p.user_id = contact_id
         WHERE contacts.user_id = $1 ORDER BY lower(username)`,
        [player.user_id],
      );
      return rows.map((c) => ({ username: c.username, avatar: avatarOf(c), school: c.school, gradeName: gradeName(c.grade) }));
    }),
  );

  app.post(
    "/api/contacts",
    { schema: { body: object({ username: USERNAME, contact: flag }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        const other = await findUser(tx, request.body.username);
        if (other.id === player.user_id) throw new HttpError(409, say("errors.contactSelf"));
        if (!request.body.contact) return void (await tx.query("DELETE FROM contacts WHERE user_id = $1 AND contact_id = $2", [player.user_id, other.id]));
        const { rows: [{ n }] } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM contacts WHERE user_id = $1", [player.user_id]);
        if (n >= MAX_CONTACTS) throw new HttpError(409, say("errors.contactsFull"));
        await tx.query("DELETE FROM player_blocks WHERE user_id = $1 AND blocked_id = $2", [player.user_id, other.id]);
        await tx.query("INSERT INTO contacts (user_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [player.user_id, other.id]);
      });
    },
  );

  app.post(
    "/api/blocks",
    { schema: { body: object({ username: USERNAME, blocked: flag }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        const other = await findUser(tx, request.body.username);
        if (other.id === player.user_id) throw new HttpError(409, say("errors.blockSelf"));
        if (request.body.blocked) await tx.query("DELETE FROM contacts WHERE user_id = $1 AND contact_id = $2", [player.user_id, other.id]);
        await tx.query(
          request.body.blocked ? "INSERT INTO player_blocks (user_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING" : "DELETE FROM player_blocks WHERE user_id = $1 AND blocked_id = $2",
          [player.user_id, other.id],
        );
      });
    },
  );
}
