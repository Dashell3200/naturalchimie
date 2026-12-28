import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Game, GameConfig } from "../engine/game.ts";
import { ACTIONS, replay } from "../engine/replay.ts";
import { belongingImage, belongings } from "./belongings.ts";
import { extraElement, goldenElements } from "./classRace.ts";
import { classOf } from "./classes.ts";
import type { ServerConfig } from "./config.ts";
import { remindBeginner } from "./owl.ts";
import { cupPerks, cupWeek, isCupPlay, REPUTATION_BONUS } from "./cup.ts";
import { transaction, type Db, type Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { avatarOf, wornFace } from "./face.ts";
import { CTHULHU, readFacts } from "./facts.ts";
import { lockPlayer } from "./asPlayer.ts";
import { count, reach, readTitles, titleName } from "./counters.ts";
import { maxEnergy } from "./energy.ts";
import { claimGifts } from "./giftDelivery.ts";
import { reread, type Player } from "./player.ts";
import { addQuantities, type Quantities } from "../quantities.ts";
import { currentQuest, isDone, nextSteps, questPlay, recordPlay, scoreTarget, settleQuest, type ActiveQuest, type PlayReport } from "./quests.ts";
import { change, readBelt, readInventory } from "./wallet.ts";
import { countUnread } from "./messages.ts";
import { isModerator } from "./moderation.ts";
import { allowsBelt, closedReason, findPlace, gameConfig, placeName, RULES_VERSION, type PlayChanges } from "./places.ts";
import { drawGains, elementsWon, gradeName, prepareGrade, schoolGift, SPIRIT_EFFECTS, xpNeeded, type Gains } from "./progress.ts";
import { categoryName, rankList } from "./ranks.ts";
import { recipeById } from "./recipes.ts";
import { changeReputation, readReputations, reputationGains, reputationList, SCHOOLS, type School } from "./schools.ts";
import { seasonChanges } from "./seasons.ts";
import { thankSponsor } from "./sponsors.ts";

const MAX_ACTIONS = 20_000;
/** L'Aurificateur Portatif Alchimique : un score à battre un peu au-dessus de la moyenne, et des kubors en plus. Ces deux nombres sont choisis pour ce remake. */
const GOLD_MAKER = { belonging: "apa", ratio: 1.1, bonus: 0.5 };

type PlayRow = {
  id: number;
  place_id: string;
  config: GameConfig;
  seed: string;
  actions: string;
  status: "active" | "finished" | "abandoned";
  score: number | null;
  level: number | null;
  gains: Gains | null;
  quest: string | null;
  quest_goal: number | null;
  quest_report: PlayReport | null;
  cup_week: number | null;
  gold_score: number | null;
};

const publicPlay = (p: PlayRow) => ({
  id: p.id,
  place: placeName(p.place_id),
  placeId: p.place_id,
  config: p.config,
  seed: p.seed,
  actions: p.actions,
  status: p.status,
  score: p.score,
  level: p.level,
  gains: p.gains,
  questReport: p.quest_report,
  isCup: p.cup_week !== null,
  goldScore: p.gold_score,
});

const activePlay = async (db: Db | Tx, userId: number) =>
  (await db.query<PlayRow>("SELECT * FROM plays WHERE user_id = $1 AND status = 'active'", [userId])).rows[0];

const tally = (items: (string | null)[]): Quantities => {
  const quantities: Quantities = {};
  for (const item of items) if (item) quantities[item] = (quantities[item] ?? 0) + 1;
  return quantities;
};
const negate = (quantities: Quantities): Quantities => Object.fromEntries(Object.entries(quantities).map(([item, n]) => [item, -n]));

/** Sort de l'inventaire les objets de la ceinture ; ceux qui ne servent pas reviennent à la fin de la partie. */
async function takeBelt(tx: Tx, player: Player, changes: PlayChanges[], isCup: boolean, cause: string): Promise<string[]> {
  if (!isCup && !beltAllowed(player.place_id, changes)) return [];
  const stock = await readInventory(tx, player.user_id);
  const taken = (await readBelt(tx, player)).filter((item): item is string => item !== null && (stock[item] = (stock[item] ?? 0) - 1) >= 0);
  await change(tx, player.user_id, negate(tally(taken)), cause);
  return taken;
}

const returnBelt = async (tx: Tx, userId: number, play: PlayRow, game: Game) => {
  if (!play.config.lentBelt) await change(tx, userId, tally(game.state.belt), `belt:${play.id}`);
};

/** Compteurs de titres : objets magiques sortis de la ceinture et éléments rapportés. */
const OBJECT_COUNTERS: Record<string, string> = {
  Dynamit: "adyn", "Grenade(0)": "agren", "Grenade(1)": "agren", "Grenade(2)": "agrte", MentorHand: "apick", Patchinko: "apick",
  Dollyxir: "adolly", RazKroll: "araz", Wombat: "awomb", Skater: "apelu", Slide: "aslid",
};
const GAIN_COUNTERS: Record<string, string> = {
  "Elt(11)": "eor", "Elt(15)": "eabys", "Elt(19)": "emag", "Elt(23)": "eprim", "Elt(27)": "evort", Pumpkin: "pumpk", NowelBall: "xmbn",
};
const kindOf = (item: string) => item.replace(/\(.*/, "");
async function countPlay(tx: Tx, userId: number, play: PlayRow, { state }: Game, gains: Gains) {
  const counts: Quantities = { skat: state.broken.skats, block: state.broken.blocks };
  const add = (counter: string | undefined, n: number) => counter && (counts[counter] = (counts[counter] ?? 0) + n);
  for (const item of play.config.lentBelt ? [] : play.config.belt.filter((_, i) => state.belt[i] === null)) {
    add("obj", 1);
    add(OBJECT_COUNTERS[item] ?? OBJECT_COUNTERS[kindOf(item)], 1);
  }
  for (const [item, n] of Object.entries(gains.items)) add(GAIN_COUNTERS[item] ?? GAIN_COUNTERS[kindOf(item)], n);
  await count(tx, userId, counts);
  if (state.best < state.config.chain.length) return;
  const { rows: [{ places }] } = await tx.query<{ places: number }>(
    "SELECT count(DISTINCT place_id)::int AS places FROM (SELECT place_id FROM plays WHERE user_id = $1 AND status = 'finished' AND level = $2 UNION SELECT $3) AS revealed",
    [userId, state.config.chain.length, play.place_id],
  );
  await reach(tx, userId, "chaine", places);
}

/** Une quête peut prêter sa propre ceinture, ou décider si celle du joueur est permise. */
const beltAllowed = (place: string, changes: PlayChanges[]) =>
  !changes.some((c) => c.lentBelt) && (changes.findLast((c) => c.belt !== undefined)?.belt ?? allowsBelt(place));

/** Ce que la fête en cours et la quête suivie changent à la prochaine partie. */
function nextPlay(player: Player, active: ActiveQuest | null) {
  const quest = questPlay(active, player.place_id);
  return { quest, changes: [...seasonChanges(findPlace(player.place_id)), ...(quest ? [quest.changes] : [])] };
}

export function registerPlays(
  app: FastifyInstance,
  db: Db,
  config: ServerConfig,
  requireUser: (request: FastifyRequest) => Promise<number>,
) {
  const idParam = { type: "object", properties: { id: { type: "integer", minimum: 1 } } };

  const lockPlay = async (tx: Tx, userId: number, id: number) => {
    const { rows } = await tx.query<PlayRow>("SELECT * FROM plays WHERE id = $1 AND user_id = $2 FOR UPDATE", [id, userId]);
    if (!rows[0]) throw new HttpError(404, "Partie introuvable.");
    return rows[0];
  };

  app.get("/api/me", async (request) => {
    const userId = await requireUser(request);
    const { player, active, notices, playBlocked, haunted, energyMax, schoolClass, schoolRecipe } = await transaction(db, async (tx) => {
      const before = await lockPlayer(tx, userId, config.dailyTokens);
      const gifts = await claimGifts(tx, before);
      const settled = await settleQuest(tx, before);
      const player = await reread(tx, before);
      const facts = await readFacts(tx, player);
      const schoolRecipe = (player.grade_choice && (await schoolGift(tx, player, player.grade + 1))?.name) ?? null;
      return { player, schoolRecipe, ...settled, notices: [...gifts, ...settled.notices], energyMax: await maxEnergy(tx, userId), schoolClass: await classOf(tx, userId), playBlocked: closedReason(findPlace(player.place_id), facts), haunted: facts.belongings.has(CTHULHU) };
    });
    const next = nextPlay(player, active);
    const choice = player.grade_choice?.map((id) => recipeById.get(id)!);
    const { rows } = await db.query<{ username: string; face: number[] }>(`SELECT username, ${wornFace("players")} AS face FROM users JOIN players ON user_id = id WHERE id = $1`, [userId]);
    const play = await activePlay(db, userId);
    return {
      username: rows[0].username,
      unread: await countUnread(db, userId),
      moderator: await isModerator(db, userId),
      /** null si ce serveur n'a pas de mode admin. */
      admin: config.adminMode ? player.admin : null,
      avatar: avatarOf({ ...player, face: rows[0].face }),
      faceChosen: player.face_chosen,
      haunted,
      tokens: player.tokens,
      dailyTokens: config.dailyTokens,
      gold: player.gold,
      xp: player.xp,
      xpNeeded: xpNeeded(player.grade),
      grade: player.grade,
      gradeName: gradeName(player.grade),
      gradeUp: choice
        ? {
            name: gradeName(player.grade + 1),
            elements: elementsWon(player.grade + 1),
            more: elementsWon(player.grade + 1) - elementsWon(player.grade),
            recipes: choice.map(({ id, name, category, description }) => ({ id, name, category, categoryName: categoryName(category), description })),
            schoolRecipe,
          }
        : null,
      school: player.school === "gu" ? null : SCHOOLS[player.school],
      schoolClass,
      place: placeName(player.place_id),
      playBlocked,
      isCup: isCupPlay(player, next.quest !== null),
      /** Étape de la quête suivie qui se joue ici. */
      questGoal: next.quest && { title: next.quest.title, goal: next.quest.goal },
      quest: active && { name: active.story.name, ready: isDone(active), steps: nextSteps(active) },
      notices,
      energy: player.energy,
      maxEnergy: energyMax,
      activePlay: play ? publicPlay(play) : null,
    };
  });

  app.get("/api/me/export", async (request, reply) => {
    const userId = await requireUser(request);
    const one = async (sql: string) => (await db.query(sql, [userId])).rows;
    reply.header("content-disposition", 'attachment; filename="naturalchimie-donnees.json"');
    return {
      account: (await one("SELECT username, email, role, created_at FROM users WHERE id = $1"))[0],
      player: (await one("SELECT place_id, school, schools_left, energy, grade, xp, gold, tokens, belt_size, face, title FROM players WHERE user_id = $1"))[0],
      inventory: await one("SELECT item, quantity FROM inventory_items WHERE user_id = $1 AND quantity > 0 ORDER BY item"),
      belt: await one("SELECT position, item FROM belt_slots WHERE user_id = $1 ORDER BY position"),
      recipes: await one("SELECT recipe, known, uses FROM player_recipes WHERE user_id = $1 ORDER BY recipe"),
      ranks: await one("SELECT category, points FROM recipe_ranks WHERE user_id = $1 ORDER BY category"),
      reputations: await one("SELECT school, points FROM reputations WHERE user_id = $1 ORDER BY school"),
      belongings: await one("SELECT item, used_at FROM belongings WHERE user_id = $1 ORDER BY item"),
      quests: await one("SELECT quest, current, progress, accepted_at FROM player_quests WHERE user_id = $1 ORDER BY accepted_at"),
      questsDone: await one("SELECT quest, times, last_day FROM quests_done WHERE user_id = $1 ORDER BY quest"),
      purchases: await one("SELECT merchant, product, day, quantity FROM purchases WHERE user_id = $1 ORDER BY day"),
      schoolClass: (await one("SELECT name, rights, joined_at FROM class_members JOIN classes ON id = class_id WHERE user_id = $1"))[0] ?? null,
      classApplication: (await one("SELECT name, refused, a.created_at FROM class_applications a LEFT JOIN classes c ON c.id = class_id WHERE user_id = $1"))[0] ?? null,
      counters: await one("SELECT counter, value FROM counters WHERE user_id = $1 ORDER BY counter"),
      visitedPlaces: await one("SELECT place_id FROM visited_places WHERE user_id = $1 ORDER BY place_id"),
      photos: await one("SELECT taken_at, won_on::text FROM christmas_photos WHERE user_id = $1 ORDER BY id"),
      effects: await one("SELECT effect, expires_at FROM player_effects WHERE user_id = $1"),
      forum: await one("SELECT kind, name, quantity, expires_at FROM forum_perks WHERE user_id = $1"),
      topicsAndPosts: await one("SELECT title AS topic, body, removed_by, posts.created_at FROM posts JOIN topics ON topics.id = topic_id WHERE user_id = $1 ORDER BY posts.id"),
      messages: await one(
        `SELECT s.username AS sender, r.username AS recipient, subject, body, m.created_at FROM messages m LEFT JOIN users s ON s.id = sender_id LEFT JOIN users r ON r.id = recipient_id
         WHERE (sender_id = $1 AND NOT sender_deleted) OR (recipient_id = $1 AND NOT recipient_deleted) ORDER BY m.id`,
      ),
      blocked: await one("SELECT username FROM player_blocks JOIN users ON id = blocked_id WHERE user_id = $1"),
      contacts: await one("SELECT username, added_at FROM contacts JOIN users ON id = contact_id WHERE user_id = $1 ORDER BY username"),
      press: await one("SELECT kind, title, body, days, status, refusal, published_on::text, created_at FROM press WHERE user_id = $1 ORDER BY id"),
      reports: await one("SELECT reason, created_at FROM reports WHERE reporter_id = $1 ORDER BY id"),
      ledger: await one("SELECT item, delta, cause, created_at FROM ledger WHERE user_id = $1 ORDER BY id"),
      sessions: await one("SELECT created_at, expires_at FROM sessions WHERE user_id = $1"),
      plays: await one("SELECT place_id, actions, status, score, level, gains, started_at, ended_at FROM plays WHERE user_id = $1 ORDER BY id"),
    };
  });

  app.post("/api/plays", async (request, reply) => {
    const userId = await requireUser(request);
    const play = await transaction(db, async (tx) => {
      const player = await lockPlayer(tx, userId, config.dailyTokens);
      // Un double clic retrouve la partie en cours et ne débite rien.
      const existing = await activePlay(tx, userId);
      if (existing) return existing;
      const blocker = closedReason(findPlace(player.place_id), await readFacts(tx, player));
      if (blocker) throw new HttpError(409, blocker);
      if (player.tokens < 1) throw new HttpError(409, "Vous n'avez plus de pyram. Revenez demain !");
      const { rows: [{ id }] } = await tx.query<{ id: number }>("SELECT nextval(pg_get_serial_sequence('plays', 'id')) AS id");
      await change(tx, userId, { tokens: -1 }, `play:${id}`);
      const { quest, changes } = nextPlay(player, await currentQuest(tx, userId));
      const isCup = isCupPlay(player, quest !== null);
      const belt = await takeBelt(tx, player, changes, isCup, `belt:${id}`);
      const playConfig = gameConfig(player.place_id, belt, changes, quest?.goal);
      const hasGoldMaker = !playConfig.mode && (await tx.query("SELECT 1 FROM belongings WHERE user_id = $1 AND item = $2", [userId, GOLD_MAKER.belonging])).rowCount;
      const { rows } = await tx.query<PlayRow>(
        `INSERT INTO plays (id, user_id, place_id, rules_version, config, seed, quest, quest_goal, cup_week, cup_school, gold_score)
         OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [
          id, userId, player.place_id, RULES_VERSION, playConfig, randomBytes(16).toString("hex"),
          quest?.quest ?? null, quest?.index ?? null, isCup ? cupWeek() : null, isCup ? player.school : null,
          hasGoldMaker ? await scoreTarget(tx, userId, GOLD_MAKER.ratio) : null,
        ],
      );
      return rows[0];
    });
    return reply.code(201).send(publicPlay(play));
  });

  /** Ferme la partie et donne ses gains, une seule fois : la ligne de la partie est verrouillée. */
  const finish = async (tx: Tx, userId: number, play: PlayRow, actions: string, game: Game) => {
    const player = await lockPlayer(tx, userId, config.dailyTokens);
    const { rows: [spirit] } = await tx.query<{ bonus: number }>(
      "SELECT count(*) AS bonus FROM player_effects WHERE user_id = $1 AND effect = ANY($2) AND expires_at > now()",
      [userId, SPIRIT_EFFECTS],
    );
    const report = play.quest ? await recordPlay(tx, userId, play.quest, play.quest_goal!, game.state) : null;
    const gains = drawGains(game.state, report?.items ?? {}, player, play.place_id, Math.min(1, spirit.bonus) + (await extraElement(tx, player)), {
      counts: play.cup_week !== null,
      bonus: (await cupPerks(tx, player)).has("best") ? REPUTATION_BONUS : 1,
    });
    if (play.gold_score !== null && game.state.score >= play.gold_score) {
      gains.golden = { gold: Math.round(gains.gold * GOLD_MAKER.bonus), items: await goldenElements(tx, player, play.config.chain.slice(0, game.state.best)) };
      gains.gold += gains.golden.gold;
      gains.items = addQuantities(gains.items, gains.golden.items);
    }
    await returnBelt(tx, userId, play, game);
    await change(tx, userId, { ...gains.items, xp: gains.xp, gold: gains.gold }, `gains:${play.id}`);
    await changeReputation(tx, userId, gains.reputation, `gains:${play.id}`);
    gains.standing = reputationGains(await readReputations(tx, userId), gains.reputation);
    await prepareGrade(tx, userId);
    await countPlay(tx, userId, play, game, gains);
    await thankSponsor(tx, userId);
    await remindBeginner(tx, player, (await currentQuest(tx, userId))?.quest.id ?? null);
    return tx.query<PlayRow>(
      // Une partie finie après la semaine de coupe arrive trop tard.
      `UPDATE plays SET actions = $2, status = 'finished', score = $3, level = $4, gains = $5, quest_report = $6, ended_at = now(),
         cup_week = CASE WHEN cup_week = $7 THEN cup_week END WHERE id = $1 RETURNING *`,
      [play.id, actions, game.state.score, game.state.best, gains, report, cupWeek()],
    );
  };

  /** Ajoute des actions. `from` est leur position, ce qui rend un nouvel envoi sans effet. */
  app.post<{ Params: { id: number }; Body: { from: number; actions: string } }>(
    "/api/plays/:id/actions",
    {
      schema: {
        params: idParam,
        body: {
          type: "object",
          required: ["from", "actions"],
          additionalProperties: false,
          properties: { from: { type: "integer", minimum: 0 }, actions: { type: "string", pattern: ACTIONS.source } },
        },
      },
    },
    async (request) => {
      const userId = await requireUser(request);
      const { from, actions } = request.body;
      return transaction(db, async (tx) => {
        const play = await lockPlay(tx, userId, request.params.id);
        const known = play.actions.slice(from, from + actions.length);
        if (from > play.actions.length || !actions.startsWith(known)) {
          throw new HttpError(409, "Cette partie a continué ailleurs. Rechargez la page.");
        }
        const all = play.actions.slice(0, from) + actions;
        if (all.length <= play.actions.length) return publicPlay(play);
        if (play.status !== "active") throw new HttpError(409, "Cette partie est terminée.");
        if (all.length > MAX_ACTIONS) throw new HttpError(422, "Partie trop longue.");

        let game;
        try {
          game = replay(play.config, play.seed, all);
        } catch {
          throw new HttpError(422, "Coup refusé par le serveur.");
        }
        const { rows } = game.state.over
          ? await finish(tx, userId, play, all, game)
          : await tx.query<PlayRow>("UPDATE plays SET actions = $2 WHERE id = $1 RETURNING *", [play.id, all]);
        return publicPlay(rows[0]);
      });
    },
  );

  app.post<{ Params: { id: number } }>("/api/plays/:id/abandon", { schema: { params: idParam } }, async (request) => {
    const userId = await requireUser(request);
    return transaction(db, async (tx) => {
      const play = await lockPlay(tx, userId, request.params.id);
      if (play.status !== "active") return publicPlay(play);
      await lockPlayer(tx, userId, config.dailyTokens);
      await returnBelt(tx, userId, play, replay(play.config, play.seed, play.actions));
      const { rows } = await tx.query<PlayRow>("UPDATE plays SET status = 'abandoned', ended_at = now() WHERE id = $1 RETURNING *", [play.id]);
      return publicPlay(rows[0]);
    });
  });

  app.get<{ Params: { username: string } }>("/api/players/:username", async (request) => {
    const { rows } = await db.query<{ id: number; username: string; grade: number; school: School; face: number[]; title: string | null; dedication: string | null }>(
      `SELECT id, username, grade, school, title, CASE WHEN muted_until > now() THEN NULL ELSE dedication END AS dedication, ${wornFace("players")} AS face FROM users JOIN players ON user_id = id WHERE lower(username) = lower($1)`,
      [request.params.username],
    );
    const user = rows[0];
    if (!user) throw new HttpError(404, "Ce joueur n'existe pas.");
    const [ranks, schoolClass, goals, owned] = await Promise.all([
      db.query<{ category: string; points: number }>("SELECT category, points FROM recipe_ranks WHERE user_id = $1", [user.id]),
      classOf(db, user.id),
      readTitles(db, user.id),
      db.query<{ item: string }>("SELECT item FROM belongings WHERE user_id = $1", [user.id]),
    ]);
    const has = new Set(owned.rows.map((r) => r.item));
    return {
      username: user.username,
      avatar: avatarOf(user),
      grade: user.grade,
      gradeName: gradeName(user.grade),
      elementsWon: elementsWon(user.grade),
      title: user.title && { id: user.title, name: titleName(user.title)! },
      goals,
      dedication: user.dedication,
      collection: belongings.filter((b) => has.has(b.id)).map((b) => ({ ...b, image: belongingImage(b.id) })),
      schoolId: user.school,
      school: user.school === "gu" ? null : SCHOOLS[user.school],
      schoolClass,
      reputations: reputationList(await readReputations(db, user.id)),
      ranks: rankList(ranks.rows),
    };
  });
}
