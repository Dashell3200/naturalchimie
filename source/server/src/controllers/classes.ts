import { schoolName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { ALL_RIGHTS, APPLICATION_COST, APPLICATION_GRADE, CLASS_NAME, CREATION_COST, CREATION_GRADE, hasRight, MAX_DELEGATES, MAX_PRESENTATION, MAX_CLASS_NAME, MIN_CLASS_NAME } from "@naturalchimie/common/classRules.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { ClassList, Created, LogDetails, LogKind, OwnClass, PublicClass } from "@naturalchimie/common/contract.ts";
import type { Tx } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import { requireVoice } from "../models/community/moderation.ts";
import { avatarOf, wornFace } from "../models/player/face.ts";
import { raceAt } from "../models/classes/race.ts";
import { byId, flag, integer, list, object, oneOf, text, type App } from "../core/routes.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "../models/player/counters.ts";
import type { Player } from "../models/player/player.ts";
import { change } from "../models/player/wallet.ts";
import { LOG_LINES, log, changeChest, readMembers, recruitingBlocker, playerBlocker, findOwnClass, ownClass, findClass, findMember, closeApplication, leaveClass } from "../models/classes/classes.ts";
import type { SchoolClass } from "../models/classes/classes.ts";

export function registerClasses(app: App, asPlayer: AsPlayer) {
  const byName = object({ username: text() });

  app.get("/api/classes", (request) =>
    asPlayer<ClassList>(request, async (tx, player) => {
      const { rows } = await tx.query<SchoolClass & { members: number }>(
        "SELECT c.*, count(m.user_id) AS members FROM classes c LEFT JOIN class_members m ON m.class_id = c.id GROUP BY c.id ORDER BY c.grade DESC, members DESC, lower(c.name) LIMIT 500",
      );
      const { rows: [application] } = await tx.query<{ class_id: number | null; name: string | null; refused: boolean }>(
        "SELECT class_id, name, class_id IS NULL OR refused AS refused FROM class_applications LEFT JOIN classes ON id = class_id WHERE user_id = $1",
        [player.user_id],
      );
      return {
        race: raceAt(),
        classes: rows.map((c) => ({ id: c.id, name: c.name, school: c.school, grade: c.grade, members: c.members, open: recruitingBlocker(c, c.members) === null })),
        application: application ? { id: application.class_id, name: application.name, refused: application.refused } : null,
        creationBlocked: await playerBlocker(tx, player, CREATION_GRADE),
      };
    }),
  );

  app.post("/api/classes", { schema: { body: object({ name: text(40) }) } }, async (request, reply) => {
    const name = request.body.name.trim().normalize("NFC").replace(/ +/g, " ");
    if (!CLASS_NAME.test(name)) throw new HttpError(400, say("errors.className", { min: MIN_CLASS_NAME, max: MAX_CLASS_NAME }));
    const id = await asPlayer(request, async (tx, player) => {
      requireVoice(player);
      const blocked = await playerBlocker(tx, player, CREATION_GRADE);
      if (blocked) throw new HttpError(409, blocked);
      const { rows: [created] } = await tx.query<{ id: number }>(
        "INSERT INTO classes (name, school, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id",
        [name, player.school, new Date()],
      );
      if (!created) throw new HttpError(409, say("errors.classNameTaken"));
      await change(tx, player.user_id, { gold: -CREATION_COST }, `class:create:${created.id}`);
      await tx.query("INSERT INTO class_members (user_id, class_id, rights, joined_at) VALUES ($1, $2, '{delegate}', $3)", [player.user_id, created.id, new Date()]);
      await log(tx, created.id, player, "created");
      return created.id;
    });
    return reply.code(201).send({ id } satisfies Created);
  });

  app.get("/api/classes/:id", { schema: { params: byId } }, (request) =>
    asPlayer<PublicClass>(request, async (tx, player) => {
      const schoolClass = await findClass(tx, request.params.id);
      const members = await readMembers(tx, schoolClass.id);
      return {
        id: schoolClass.id,
        name: schoolClass.name,
        school: schoolClass.school,
        schoolName: schoolName(schoolClass.school),
        grade: schoolClass.grade,
        victories: schoolClass.victories,
        presentation: schoolClass.presentation,
        since: schoolClass.created_at.toISOString(),
        members: members.map((m) => ({ username: m.username, avatar: avatarOf(m), grade: m.grade })),
        applicationBlocked: await applicationBlocker(tx, player, schoolClass, members.length),
      };
    }),
  );

  const applicationBlocker = async (tx: Tx, player: Player, schoolClass: SchoolClass, members: number) =>
    (await playerBlocker(tx, player, APPLICATION_GRADE)) ??
    (player.school === schoolClass.school ? recruitingBlocker(schoolClass, members) : say("errors.otherSchoolClass", { school: schoolName(schoolClass.school) }));

  app.post("/api/classes/:id/apply", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const schoolClass = await findClass(tx, request.params.id, true);
      const blocked = await applicationBlocker(tx, player, schoolClass, (await readMembers(tx, schoolClass.id)).length);
      if (blocked) throw new HttpError(409, blocked);
      await change(tx, player.user_id, { gold: -APPLICATION_COST }, `class:apply:${schoolClass.id}`);
      await tx.query("INSERT INTO class_applications (user_id, class_id, created_at) VALUES ($1, $2, $3)", [player.user_id, schoolClass.id, new Date()]);
    });
  });

  /** Cancels an application, or closes one that was refused. */
  app.delete("/api/classes/application", async (request) => {
    const closed = await asPlayer(request, closeApplication);
    if (!closed) throw new HttpError(404, say("errors.noApplication"));
  });

  app.get("/api/class", (request) =>
    asPlayer<OwnClass>(request, async (tx, player) => {
      const own = await findOwnClass(tx, player);
      if (!own) throw new HttpError(404, say("errors.noClass"));
      const { schoolClass, rights } = own;
      const members = await readMembers(tx, schoolClass.id);
      const { rows: lines } = await tx.query<{ id: number; kind: LogKind; author: string | null; target: string | null; gold: number | null; details: LogDetails | null; created_at: Date }>(
        `SELECT l.id, kind, a.username AS author, t.username AS target, gold, details, l.created_at
         FROM class_log l LEFT JOIN users a ON a.id = l.user_id LEFT JOIN users t ON t.id = target_id
         WHERE class_id = $1 ORDER BY l.id DESC LIMIT $2`,
        [schoolClass.id, LOG_LINES],
      );
      const { rows: applicants } = await tx.query<{ username: string; grade: number; face: number[]; school: School; created_at: Date }>(
        `SELECT username, grade, ${wornFace("p")} AS face, school, a.created_at FROM class_applications a JOIN users u ON u.id = a.user_id JOIN players p ON p.user_id = a.user_id
         WHERE class_id = $1 AND NOT refused ORDER BY a.created_at`,
        [schoolClass.id],
      );
      return {
        id: schoolClass.id,
        name: schoolClass.name,
        school: schoolClass.school,
        grade: schoolClass.grade,
        presentation: schoolClass.presentation,
        gold: schoolClass.gold,
        guildReputation: schoolClass.guild_reputation,
        schoolReputation: schoolClass.school_reputation,
        race: raceAt(),
        rights,
        recruiting: schoolClass.recruiting,
        /** What prevents accepting an application, even with recruitment open. */
        recruitingBlocked: recruitingBlocker({ ...schoolClass, recruiting: true }, members.length),
        members: members.map((m) => ({ username: m.username, avatar: avatarOf(m), grade: m.grade, rights: m.rights, since: m.joined_at.toISOString() })),
        applicants: hasRight(rights, "hunter") ? applicants.map((a) => ({ username: a.username, avatar: avatarOf(a), grade: a.grade, since: a.created_at.toISOString() })) : null,
        log: lines.map((l) => ({ id: l.id, kind: l.kind, author: l.author, target: l.target, gold: l.gold, details: l.details, at: l.created_at.toISOString() })),
      };
    }),
  );

  app.post("/api/class/presentation", { schema: { body: object({ text: text(MAX_PRESENTATION) }) } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      requireVoice(player);
      const { id } = await ownClass(tx, player, "scribe");
      await tx.query("UPDATE classes SET presentation = $2 WHERE id = $1", [id, request.body.text.trim()]);
    });
  });

  app.post("/api/class/recruiting", { schema: { body: object({ open: flag }) } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { id } = await ownClass(tx, player, "hunter");
      await tx.query("UPDATE classes SET recruiting = $2 WHERE id = $1", [id, request.body.open]);
    });
  });

  app.post(
    "/api/class/applicants/:username",
    { schema: { params: byName, body: object({ accept: flag }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        const schoolClass = await ownClass(tx, player, "hunter");
        const { rows: [applicant] } = await tx.query<{ user_id: number }>(
          "SELECT user_id FROM class_applications JOIN users ON id = user_id WHERE class_id = $1 AND NOT refused AND lower(username) = lower($2) FOR UPDATE OF class_applications",
          [schoolClass.id, request.params.username],
        );
        if (!applicant) throw new HttpError(404, say("errors.goneApplication"));
        if (!request.body.accept) {
          await tx.query("UPDATE class_applications SET refused = true WHERE user_id = $1", [applicant.user_id]);
          return;
        }
        const blocked = recruitingBlocker({ ...schoolClass, recruiting: true }, (await readMembers(tx, schoolClass.id)).length);
        if (blocked) throw new HttpError(409, blocked);
        await tx.query("DELETE FROM class_applications WHERE user_id = $1", [applicant.user_id]);
        await tx.query("INSERT INTO class_members (user_id, class_id, joined_at) VALUES ($1, $2, $3)", [applicant.user_id, schoolClass.id, new Date()]);
        await log(tx, schoolClass.id, player, "joined", { target: applicant.user_id });
      });
    },
  );

  app.post(
    "/api/class/members/:username/rights",
    { schema: { params: byName, body: object({ rights: list(oneOf(ALL_RIGHTS), { uniqueItems: true }) }) } },
    async (request) => {
      const { rights } = request.body;
      await asPlayer(request, async (tx, player) => {
        const { id } = await ownClass(tx, player, "delegate");
        const members = await readMembers(tx, id);
        const member = findMember(members, request.params.username);
        const delegates = members.filter((m) => (m === member ? rights : m.rights).includes("delegate")).length;
        if (delegates === 0) throw new HttpError(409, say("errors.lastDelegate"));
        if (delegates > MAX_DELEGATES) throw new HttpError(409, say("errors.maxDelegates", { n: MAX_DELEGATES }));
        await tx.query("UPDATE class_members SET rights = $2 WHERE user_id = $1", [member.user_id, rights]);
        await log(tx, id, player, "rights", { target: member.user_id });
      });
    },
  );

  app.delete("/api/class/members/:username", { schema: { params: byName } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { id } = await ownClass(tx, player, "delegate");
      const member = findMember(await readMembers(tx, id), request.params.username);
      if (member.user_id === player.user_id) throw new HttpError(409, say("errors.leaveInstead"));
      if (member.rights.includes("delegate")) throw new HttpError(409, say("errors.fireDelegate"));
      await tx.query("DELETE FROM class_members WHERE user_id = $1", [member.user_id]);
      await log(tx, id, player, "fired", { target: member.user_id });
    });
  });

  app.post("/api/class/leave", async (request) => {
    await asPlayer(request, leaveClass);
  });

  app.post("/api/class/chest", { schema: { body: object({ gold: integer(1, 1_000_000_000) }) } }, async (request) => {
    const { gold } = request.body;
    await asPlayer(request, async (tx, player) => {
      const { id } = await ownClass(tx, player);
      await change(tx, player.user_id, { gold: -gold }, `class:gift:${id}`);
      await changeChest(tx, id, { gold });
      await log(tx, id, player, "gold", { gold });
      await count(tx, player.user_id, { rdonk: gold });
    });
  });
}
