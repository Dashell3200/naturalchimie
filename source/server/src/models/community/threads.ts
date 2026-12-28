/** Private messages: the threads of Eternaltwin, where the player is known by their name in the game. */
import type { Person } from "@naturalchimie/common/contract.ts";
import { playersAmong } from "../player/accounts.ts";
import type { Db } from "../../core/db.ts";
import type { Member } from "../../core/eternaltwin.ts";

/** Gives members the name they have in the game, for those who play it. */
export async function introduce(db: Db, members: (Member | null)[]): Promise<(member: Member) => Person> {
  const players = await playersAmong(db, members.flatMap((member) => member?.id ?? []));
  return ({ id, name }) => ({ name: players.get(id) ?? name, plays: players.has(id) });
}
