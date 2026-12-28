/** Appoints a moderator, or removes that role: npm run moderator -- <username> [remove] */
import { loadConfig } from "./core/config.ts";
import { connect } from "./core/db.ts";

const [username, answer] = process.argv.slice(2);
if (!username) throw new Error("usage: npm run moderator -- <username> [remove]");
const db = connect(loadConfig().databaseUrl);
const { rowCount } = await db.query("UPDATE users SET moderator = $2 WHERE lower(username) = lower($1)", [username, answer !== "remove"]);
console.log(rowCount ? `${username} ${answer === "remove" ? "is no longer" : "is now"} a moderator.` : `No player is called ${username}.`);
await db.end();
