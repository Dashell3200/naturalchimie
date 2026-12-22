/** Lance le jeu sur cet ordinateur, avec sa propre base de données : rien d'autre que Node.js n'est à installer. */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { build } from "vite";

/** Hors du projet : les comptes d'essai survivent au téléchargement d'une nouvelle version. */
const HOME = process.env.ESSAI_DOSSIER ?? join(homedir(), "naturalchimie-essai");
const DATA = join(HOME, "base");
const PASSWORD = "naturalchimie";
const onNetwork = process.argv.includes("--reseau");

const isFree = (port: number, host: string) =>
  new Promise<boolean>((resolve) => {
    const probe = createServer().once("error", () => resolve(false));
    probe.listen(port, host, () => probe.close(() => resolve(true)));
  });
async function freePort(from: number, host: string): Promise<number> {
  for (let port = from; port < from + 50; port++) if (await isFree(port, host)) return port;
  throw new Error(`Aucun port libre à partir de ${from}.`);
}
const urlOf = (port: number, database: string) => `postgres://postgres:${PASSWORD}@127.0.0.1:${port}/${database}`;
async function run(port: number, database: string, sql: string) {
  const client = new pg.Client({ connectionString: urlOf(port, database), connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    return await client.query(sql);
  } finally {
    await client.end().catch(() => {});
  }
}

/** Une fenêtre fermée brutalement peut laisser la base allumée. Ce fichier donne son processus (ligne 1) et son port (ligne 4). */
async function findRunning() {
  const lock = join(DATA, "postmaster.pid");
  if (!existsSync(lock)) return null;
  const lines = readFileSync(lock, "utf8").split("\n");
  const port = Number(lines[3]);
  const stop = async () => void process.kill(Number(lines[0]), "SIGINT");
  return run(port, "postgres", "SELECT 1").then(() => ({ port, stop }), () => null);
}

async function startDatabase(): Promise<{ port: number; stop: () => Promise<void> }> {
  const running = await findRunning();
  if (running) return running;
  const port = await freePort(54320, "127.0.0.1");
  const errors: string[] = [];
  const postgres = new EmbeddedPostgres({
    databaseDir: DATA,
    port,
    password: PASSWORD,
    persistent: true,
    // Le même classement des lettres sur tous les systèmes, accents compris.
    initdbFlags: ["--encoding=UTF8", "--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8"],
    onLog: (message) => errors.push(String(message)),
    onError: (message) => errors.push(String(message)),
  });
  try {
    if (!existsSync(join(DATA, "PG_VERSION"))) {
      console.log("Création de la base de données…");
      rmSync(DATA, { recursive: true, force: true }); // reste d'une création interrompue
      await postgres.initialise();
    }
    await postgres.start();
  } catch (error) {
    throw new Error(`La base de données n'a pas démarré.\n${errors.slice(-10).join("\n")}\n${error ?? ""}`);
  }
  return { port, stop: () => postgres.stop() };
}

function openBrowser(url: string) {
  const [command, ...args] =
    process.platform === "win32" ? ["cmd", "/c", "start", "", url] : process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
  spawn(command, args, { stdio: "ignore", detached: true }).once("error", () => {}).unref();
}

const localAddress = () =>
  Object.values(networkInterfaces()).flatMap((list) => list ?? []).find((a) => a.family === "IPv4" && !a.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))?.address;

const host = onNetwork ? localAddress() : "127.0.0.1";
if (!host) throw new Error("Aucun réseau local trouvé : connectez cet ordinateur au Wi-Fi.");
const port = await freePort(3000, host);

console.log("Préparation du site…");
await build({ logLevel: "error" });
const database = await startDatabase();
if (!(await run(database.port, "postgres", "SELECT 1 FROM pg_database WHERE datname = 'naturalchimie'")).rowCount) {
  await run(database.port, "postgres", "CREATE DATABASE naturalchimie");
}

const url = `http://${onNetwork ? host : "localhost"}:${port}`;
// Assez de pyrams pour essayer longtemps, sauf choix contraire.
process.env.DAILY_TOKENS ??= "50";
process.env.ADMIN_MODE ??= "1";
Object.assign(process.env, { DATABASE_URL: urlOf(database.port, "naturalchimie"), HOST: host, PORT: String(port), PUBLIC_ORIGIN: url, LOG: "0" });
const { stop } = await import("../src/server/main.ts");
// Le premier compte créé modère, pour essayer aussi les articles et les signalements.
await run(database.port, "naturalchimie", "UPDATE users SET moderator = true WHERE id = (SELECT min(id) FROM users)");

console.log(`\n  Naturalchimie est prêt : ${url}\n${onNetwork ? "  Ouvrez cette adresse sur un téléphone relié au même Wi-Fi.\n" : ""}  Gardez cette fenêtre ouverte pendant que vous jouez. Pour arrêter : Ctrl+C.\n  Vos comptes d'essai sont dans ${HOME}\n`);
openBrowser(url);

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    await stop();
    await database.stop();
    process.exit(0);
  });
}
