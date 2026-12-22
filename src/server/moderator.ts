/** Nomme un modérateur, ou lui retire ce rôle : node src/server/moderator.ts <pseudo> [non] */
import { loadConfig } from "./config.ts";
import { connect } from "./db.ts";

const [username, answer] = process.argv.slice(2);
if (!username) throw new Error("usage : npm run moderator -- <pseudo> [non]");
const db = connect(loadConfig(process.env).databaseUrl);
const { rowCount } = await db.query("UPDATE users SET moderator = $2 WHERE lower(username) = lower($1)", [username, answer !== "non"]);
console.log(rowCount ? `${username} ${answer === "non" ? "n'est plus" : "est"} modérateur.` : `Aucun joueur ne s'appelle ${username}.`);
await db.end();
