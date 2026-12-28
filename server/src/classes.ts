/** Classes: groups of 5 to 20 players from the same school, with a shared chest. */
import {
  ALL_RIGHTS, APPLICATION_COST, APPLICATION_GRADE, CLASS_NAME, CREATION_COST, CREATION_GRADE, hasRight, MAX_DELEGATES, MAX_MEMBERS, MAX_PRESENTATION,
  MIN_MEMBERS, RIGHTS, type Right,
} from "@naturalchimie/common/classRules.ts";
import { SCHOOLS, type School } from "@naturalchimie/common/schoolNames.ts";
import { LEAVING_DELAY_DAYS, MAX_CLASS_NAME, MIN_CLASS_NAME, NEW_CLASS_HOURS } from "@naturalchimie/common/classRules.ts";
import type { ClassList, Created, LogDetails, LogKind, OwnClass, PublicClass } from "@naturalchimie/common/contract.ts";
import type { Db, Tx } from "./db.ts";
import { DAY_MS, formatMoment, HOUR_MS } from "./calendar.ts";
import { HttpError } from "./errors.ts";
import { requireVoice } from "./moderation.ts";
import { avatarOf, wornFace } from "./face.ts";
import { raceAt } from "./race.ts";
import { byId, flag, integer, list, object, oneOf, text, type App } from "./routes.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "./counters.ts";
import type { Player } from "./player.ts";
import { change } from "./wallet.ts";

const LOG_LINES = 50;

export type SchoolClass = { id: number; name: string; school: School; presentation: string; grade: number; recruiting: boolean; gold: number; guild_reputation: number; school_reputation: number; victories: number; created_at: Date };
export type Member = { user_id: number; username: string; face: number[]; school: School; grade: number; rights: Right[]; joined_at: Date };

/** Writes into the history. Without an author, the line comes from the game itself. */
export const log = (tx: Tx, classId: number, author: Player | null, kind: LogKind, { target = null, gold = null, details = null }: { target?: number | null; gold?: number | null; details?: LogDetails | null } = {}) =>
  tx.query(
    "INSERT INTO class_log (class_id, user_id, kind, target_id, gold, details, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [classId, author?.user_id ?? null, kind, target, gold, details, new Date()],
  );

/** What a class chest contains, in the columns of the same name. */
type Chest = Pick<SchoolClass, "gold" | "guild_reputation" | "school_reputation">;
export async function changeChest(tx: Tx, classId: number, deltas: Partial<Chest>): Promise<void> {
  for (const [column, delta] of Object.entries(deltas)) {
    const { rowCount } = await tx.query(`UPDATE classes SET ${column} = ${column} + $2 WHERE id = $1 AND ${column} + $2 >= 0`, [classId, delta]);
    if (!rowCount) throw new HttpError(409, `Le coffre de la classe n'a pas assez de ${column === "gold" ? "kubors" : "réputation"}.`);
  }
}

export const readMembers = async (tx: Tx, classId: number): Promise<Member[]> =>
  (await tx.query<Member>(
    `SELECT m.user_id, username, ${wornFace("p")} AS face, school, grade, rights, joined_at
     FROM class_members m JOIN users u ON u.id = m.user_id JOIN players p ON p.user_id = m.user_id
     WHERE class_id = $1 ORDER BY 'delegate' = ANY(rights) DESC, joined_at, m.user_id`,
    [classId],
  )).rows;

/** Why this class accepts nobody, or null. */
function recruitingBlocker(schoolClass: SchoolClass, members: number): string | null {
  if (members >= MAX_MEMBERS) return "Cette classe est complète.";
  if (!schoolClass.recruiting) return "Cette classe ne recrute pas.";
  if (raceAt().running && members >= MIN_MEMBERS && Date.now() - schoolClass.created_at.getTime() >= NEW_CLASS_HOURS * HOUR_MS) {
    return `Pendant la lutte des classes, seules les classes de moins de ${MIN_MEMBERS} membres ou créées il y a moins de ${NEW_CLASS_HOURS} heures recrutent.`;
  }
  return null;
}

/** Why this player cannot join any class, or null. */
async function playerBlocker(tx: Tx, player: Player, grade: number): Promise<string | null> {
  if (player.school === "gu") return "Il faut appartenir à une école d'alchimie.";
  if (player.grade < grade) return `Il faut être au moins niveau ${grade}.`;
  const { rows: [taken] } = await tx.query<{ member: boolean; applied: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM class_members WHERE user_id = $1) AS member, EXISTS (SELECT 1 FROM class_applications WHERE user_id = $1) AS applied",
    [player.user_id],
  );
  if (taken.member) return "Vous êtes déjà dans une classe.";
  if (taken.applied) return "Vous avez déjà une candidature en attente.";
  if (player.no_class_until && player.no_class_until > new Date()) {
    return `Vous avez quitté votre classe pendant la lutte. Vous pourrez en rejoindre une autre le ${formatMoment(player.no_class_until)}.`;
  }
  return null;
}

/** The player's class, with their rights, or null. `lock` prevents two members from changing it at once. */
export async function findOwnClass(tx: Tx, player: Player, lock = false): Promise<{ schoolClass: SchoolClass; rights: Right[] } | null> {
  const { rows: [membership] } = await tx.query<{ class_id: number }>("SELECT class_id FROM class_members WHERE user_id = $1", [player.user_id]);
  if (!membership) return null;
  const { rows: [schoolClass] } = await tx.query<SchoolClass>(`SELECT * FROM classes WHERE id = $1${lock ? " FOR UPDATE" : ""}`, [membership.class_id]);
  // Read again once the class is locked: a delegate may have changed these rights in the meantime.
  const { rows: [current] } = await tx.query<{ rights: Right[] }>("SELECT rights FROM class_members WHERE user_id = $1", [player.user_id]);
  return schoolClass && current ? { schoolClass, rights: current.rights } : null;
}

export async function ownClass(tx: Tx, player: Player, right?: Right): Promise<SchoolClass> {
  const own = await findOwnClass(tx, player, true);
  if (!own) throw new HttpError(409, "Vous n'êtes dans aucune classe.");
  if (right && !hasRight(own.rights, right)) throw new HttpError(403, `Il faut être ${RIGHTS[right].name.toLowerCase()} pour cela.`);
  return own.schoolClass;
}

async function findClass(tx: Tx, id: number, lock = false): Promise<SchoolClass> {
  const { rows } = await tx.query<SchoolClass>(`SELECT * FROM classes WHERE id = $1${lock ? " FOR UPDATE" : ""}`, [id]);
  if (!rows[0]) throw new HttpError(404, "Cette classe n'existe pas.");
  return rows[0];
}

export const findMember = (members: Member[], username: string): Member => {
  const member = members.find((m) => m.username.toLowerCase() === username.toLowerCase());
  if (!member) throw new HttpError(404, "Ce joueur n'est pas dans votre classe.");
  return member;
};

/** What the menu needs to know. */
export async function classOf(tx: Db | Tx, userId: number): Promise<{ id: number; name: string } | null> {
  const { rows } = await tx.query<{ id: number; name: string }>("SELECT id, name FROM classes JOIN class_members ON class_id = id WHERE user_id = $1", [userId]);
  return rows[0] ?? null;
}

/** Closes the player's application and gives them back their kubors. */
export async function closeApplication(tx: Tx, player: Player): Promise<boolean> {
  const { rowCount } = await tx.query("DELETE FROM class_applications WHERE user_id = $1", [player.user_id]);
  if (rowCount) await change(tx, player.user_id, { gold: APPLICATION_COST }, "class:refund");
  return Boolean(rowCount);
}

/** Removes the player from their class. The last person to leave dissolves it. */
async function leaveClass(tx: Tx, player: Player): Promise<void> {
  const schoolClass = await ownClass(tx, player);
  const others = (await readMembers(tx, schoolClass.id)).filter((m) => m.user_id !== player.user_id);
  if (others.length === 0) {
    await tx.query("DELETE FROM classes WHERE id = $1", [schoolClass.id]);
    return;
  }
  if (!others.some((m) => m.rights.includes("delegate"))) throw new HttpError(409, "Une classe doit toujours avoir un délégué. Nommez-en un autre avant de partir.");
  await tx.query("DELETE FROM class_members WHERE user_id = $1", [player.user_id]);
  if (raceAt().running) await tx.query("UPDATE players SET no_class_until = $2 WHERE user_id = $1", [player.user_id, new Date(Date.now() + LEAVING_DELAY_DAYS * DAY_MS)]);
  await log(tx, schoolClass.id, player, "left");
}

/** Before deleting an account: the class keeps a delegate, the oldest member failing that. */
export async function forgetMember(tx: Tx, player: Player): Promise<void> {
  const own = await findOwnClass(tx, player, true);
  if (!own) return;
  const others = (await readMembers(tx, own.schoolClass.id)).filter((m) => m.user_id !== player.user_id);
  if (others.length > 0 && !others.some((m) => m.rights.includes("delegate"))) {
    await tx.query("UPDATE class_members SET rights = array_append(rights, 'delegate') WHERE user_id = $1", [others[0].user_id]);
  }
  await leaveClass(tx, player);
}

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
    if (!CLASS_NAME.test(name)) throw new HttpError(400, `Le nom compte de ${MIN_CLASS_NAME} à ${MAX_CLASS_NAME} caractères : lettres, chiffres, espaces, tirets et apostrophes.`);
    const id = await asPlayer(request, async (tx, player) => {
      requireVoice(player);
      const blocked = await playerBlocker(tx, player, CREATION_GRADE);
      if (blocked) throw new HttpError(409, blocked);
      const { rows: [created] } = await tx.query<{ id: number }>(
        "INSERT INTO classes (name, school, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id",
        [name, player.school, new Date()],
      );
      if (!created) throw new HttpError(409, "Une classe du même nom existe déjà.");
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
        schoolName: SCHOOLS[schoolClass.school],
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
    (player.school === schoolClass.school ? recruitingBlocker(schoolClass, members) : `Cette classe est réservée à l'école ${SCHOOLS[schoolClass.school]}.`);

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
    if (!closed) throw new HttpError(404, "Vous n'avez pas de candidature.");
  });

  app.get("/api/class", (request) =>
    asPlayer<OwnClass>(request, async (tx, player) => {
      const own = await findOwnClass(tx, player);
      if (!own) throw new HttpError(404, "Vous n'êtes dans aucune classe.");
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
        if (!applicant) throw new HttpError(404, "Cette candidature n'existe plus.");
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
        if (delegates === 0) throw new HttpError(409, "Une classe doit toujours avoir un délégué. Nommez-en un autre d'abord.");
        if (delegates > MAX_DELEGATES) throw new HttpError(409, `Une classe a ${MAX_DELEGATES} délégués au maximum.`);
        await tx.query("UPDATE class_members SET rights = $2 WHERE user_id = $1", [member.user_id, rights]);
        await log(tx, id, player, "rights", { target: member.user_id });
      });
    },
  );

  app.delete("/api/class/members/:username", { schema: { params: byName } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { id } = await ownClass(tx, player, "delegate");
      const member = findMember(await readMembers(tx, id), request.params.username);
      if (member.user_id === player.user_id) throw new HttpError(409, "Pour partir vous-même, quittez la classe.");
      if (member.rights.includes("delegate")) throw new HttpError(409, "Retirez-lui d'abord le rôle de délégué.");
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
