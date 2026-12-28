/** The players' access tokens, to act in their name on Eternaltwin. A copy of the database alone does not give them. */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { Tx } from "../../core/db.ts";
import type { Grant, Scope } from "../../core/eternaltwin.ts";

const CIPHER = "aes-256-gcm";
const IV = 12;
const TAG = 16;

export type PlayerTokens = ReturnType<typeof playerTokens>;
export function playerTokens(clientSecret: string) {
  const key = Buffer.from(hkdfSync("sha256", clientSecret, "", "naturalchimie player tokens", 32));
  /** The player's number is sealed with the token: moved to another player's row, it no longer opens. */
  const seal = (userId: number, token: string) => {
    const iv = randomBytes(IV);
    const cipher = createCipheriv(CIPHER, key, iv, { authTagLength: TAG }).setAAD(Buffer.from(String(userId)));
    return Buffer.concat([iv, cipher.update(token, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
  };
  const open = (userId: number, sealed: string) => {
    const bytes = Buffer.from(sealed, "base64");
    const decipher = createDecipheriv(CIPHER, key, bytes.subarray(0, IV), { authTagLength: TAG }).setAAD(Buffer.from(String(userId))).setAuthTag(bytes.subarray(-TAG));
    return Buffer.concat([decipher.update(bytes.subarray(IV, -TAG)), decipher.final()]).toString("utf8");
  };
  return {
    async keep(tx: Tx, userId: number, grant: Grant | null): Promise<void> {
      await tx.query("UPDATE identities SET access_token = $2 WHERE provider = 'eternaltwin' AND user_id = $1", [userId, grant && seal(userId, JSON.stringify(grant))]);
    },
    /** null if the player has not allowed this. */
    async read(tx: Tx, userId: number, scope: Scope): Promise<string | null> {
      const { rows: [row] } = await tx.query<{ access_token: string | null }>("SELECT access_token FROM identities WHERE provider = 'eternaltwin' AND user_id = $1", [userId]);
      if (!row?.access_token) return null;
      try {
        const { token, scopes } = JSON.parse(open(userId, row.access_token)) as Grant;
        return scopes.includes(scope) ? token : null;
      } catch {
        return null; // sealed with a former client secret: the next sign-in replaces it
      }
    },
  };
}
