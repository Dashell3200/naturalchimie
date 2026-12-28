/** Forums: the Grande place one, one per school and one per class. */
import { placeName, reputationName, schoolName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { owns } from "../player/belongings.ts";
import { classOf } from "../classes/classes.ts";
import type { Tx } from "../../core/db.ts";
import { HttpError } from "../../core/errors.ts";
import { requireColor, spendSmileys } from "./forumPerks.ts";
import { isModerator, requireVoice } from "./moderation.ts";
import { readReputations, reputationRank, type Reputations } from "../world/schools.ts";
import { count } from "../player/counters.ts";
import type { Player } from "../player/player.ts";

export const TOPICS_PER_PAGE = 20;
export const POSTS_PER_PAGE = 15;
const MAX_POSTS_PER_HOUR = 40;
/** A school opens its forum to those it likes this much: « A bras ouverts ». */
const FRIEND_RANK = 3;
/** The Boule à papote opens the forums from anywhere. */
const ANYWHERE = "papote";

type Forum = { id: string; name: Text; description: Text; place: string | null; school?: School };
// Places and descriptions from forumgroup.xml and the game's help.
export const FORUMS: Forum[] = [
  { id: "general", name: say("events.forum.general.name"), description: say("events.forum.general.description"), place: "agoraa" },
  ...([["gm", "gmsch"], ["ap", "aphall"], ["sk", "sktupu"], ["jz", "jzboy"]] as [School, string][]).map(([school, place]) => ({
    id: school, school, place, name: say("events.forum.school.name", { school: schoolName(school) }), description: say("events.forum.school.description", { school: schoolName(school) }),
  })),
  { id: "class", name: say("events.forum.class.name"), description: say("events.forum.class.description"), place: null },
];
/** Forum found in a place, for the kingdom page. */
export const forumAt = (place: string) => FORUMS.find((f) => f.place === place)?.id ?? null;

type Visitor = { moderator: boolean; anywhere: boolean; schoolClass: { id: number; name: string } | null; reputations: Reputations };
export async function visit(tx: Tx, player: Player): Promise<Visitor> {
  return {
    moderator: await isModerator(tx, player.user_id),
    anywhere: await owns(tx, player.user_id, ANYWHERE),
    schoolClass: await classOf(tx, player.user_id),
    reputations: await readReputations(tx, player.user_id),
  };
}

/** Why the player cannot read this forum, and why they cannot write in it. null: they can. */
export function accessTo(forum: Forum, player: Player, visitor: Visitor): { read: Text | null; write: Text | null } {
  if (forum.id === "class") {
    const blocked = visitor.schoolClass ? null : say("errors.forumClass");
    return { read: blocked, write: blocked };
  }
  if (visitor.moderator) return { read: null, write: null };
  const away = visitor.anywhere || player.place_id === forum.place ? null : say("errors.forumAway", { place: placeName(forum.place!) });
  const { school } = forum;
  if (!school || player.school === school) return { read: away, write: away };
  const isFriend = reputationRank(visitor.reputations[school]) >= FRIEND_RANK;
  return {
    read: isFriend ? away : say("errors.forumFriends", { rank: reputationName(FRIEND_RANK) }),
    write: say("errors.forumPupils", { school: schoolName(school) }),
  };
}

export type Topic = { id: number; forum: string; class_id: number | null; title: string; pinned: boolean; locked: boolean };

export async function enter(tx: Tx, player: Player, id: string) {
  const forum = FORUMS.find((f) => f.id === id);
  if (!forum) throw new HttpError(404, say("errors.unknownForum"));
  const visitor = await visit(tx, player);
  const access = accessTo(forum, player, visitor);
  if (access.read) throw new HttpError(403, access.read);
  return { forum, visitor, access, classId: forum.id === "class" ? visitor.schoolClass!.id : null };
}
export async function findTopic(tx: Tx, player: Player, id: number) {
  const { rows: [topic] } = await tx.query<Topic>("SELECT * FROM topics WHERE id = $1", [id]);
  if (!topic) throw new HttpError(404, say("errors.goneTopic"));
  const place = await enter(tx, player, topic.forum);
  if (topic.class_id !== place.classId) throw new HttpError(404, say("errors.goneTopic"));
  return { topic, ...place };
}
export async function findPost(tx: Tx, player: Player, id: number) {
  const { rows: [post] } = await tx.query<{ id: number; topic_id: number; user_id: number | null }>("SELECT id, topic_id, user_id FROM posts WHERE id = $1 AND removed_by IS NULL", [id]);
  if (!post) throw new HttpError(404, say("errors.goneMessage"));
  return { post, ...(await findTopic(tx, player, post.topic_id)) };
}

/** Posts a reply. Special smileys are spent, and the ink must still be valid. */
export async function write(tx: Tx, player: Player, topicId: number, body: string, color: string | null): Promise<void> {
  requireVoice(player);
  const { rows: [{ recent }] } = await tx.query<{ recent: string }>("SELECT count(*) AS recent FROM posts WHERE user_id = $1 AND created_at > now() - interval '1 hour'", [player.user_id]);
  if (Number(recent) >= MAX_POSTS_PER_HOUR) throw new HttpError(429, say("errors.tooManyPosts"));
  if (color !== null) {
    await requireColor(tx, player.user_id, color);
  }
  await spendSmileys(tx, player, body);
  await tx.query("INSERT INTO posts (topic_id, user_id, body, color) VALUES ($1, $2, $3, $4)", [topicId, player.user_id, body.trim(), color]);
  await count(tx, player.user_id, { msg: 1 });
  await tx.query("UPDATE topics SET last_post_at = now() WHERE id = $1", [topicId]);
}

/** A thread is read if it has been read since its last message, on its own or with the whole forum. `user`: parameter number. */
export const READS = (user: number) => `LEFT JOIN topic_reads tr ON tr.topic_id = t.id AND tr.user_id = $${user} LEFT JOIN forum_reads fr ON fr.forum = t.forum AND fr.user_id = $${user}`;
export const UNREAD = "last_post_at > coalesce(greatest(tr.read_at, fr.read_at), '-infinity')";
