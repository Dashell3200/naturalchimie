/** Launches the game on this computer, with its own database: nothing other than Node.js needs installing. */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { build, preview } from "vite";

/** Outside the project: the trial accounts survive the download of a new version. */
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

/** A window closed abruptly can leave the database running. This file gives its process (line 1) and its port (line 4). */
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
    // The same letter ordering on all systems, accents included.
    initdbFlags: ["--encoding=UTF8", "--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8"],
    onLog: (message) => errors.push(String(message)),
    onError: (message) => errors.push(String(message)),
  });
  try {
    if (!existsSync(join(DATA, "PG_VERSION"))) {
      console.log("Création de la base de données…");
      rmSync(DATA, { recursive: true, force: true }); // leftover of an interrupted creation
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
const site = { root: join(import.meta.dirname, "../client"), logLevel: "error" } as const;
// The settings of .env, if there is one: with an Eternaltwin server, both ways to sign in can be tried.
const settings = join(import.meta.dirname, "../.env");
if (existsSync(settings)) process.loadEnvFile(settings);
if (!process.env.OAUTH_CLIENT_SECRET) process.env.VITE_PASSWORD_ONLY = "1";
// Accounts with a password exist in this mode only.
await build({ ...site, mode: "development" });
const database = await startDatabase();
if (!(await run(database.port, "postgres", "SELECT 1 FROM pg_database WHERE datname = 'naturalchimie'")).rowCount) {
  await run(database.port, "postgres", "CREATE DATABASE naturalchimie");
}

const apiPort = await freePort(3100, "127.0.0.1");
const url = `http://${onNetwork ? host : "localhost"}:${port}`;
// Enough pyrams to try for a long time, unless chosen otherwise.
process.env.DAILY_TOKENS ??= "50";
process.env.ADMIN_MODE ??= "1";
Object.assign(process.env, { DATABASE_URL: urlOf(database.port, "naturalchimie"), HOST: "127.0.0.1", PORT: String(apiPort), PUBLIC_ORIGIN: url, TRUST_PROXY: "1", LOG: "0" });
// The build has just set the first one to « production ».
Object.assign(process.env, { NODE_ENV: "development", PASSWORD_LOGIN: "1" });
const { stop } = await import("../server/src/main.ts");
const pages = await preview({ ...site, preview: { host, port, strictPort: true, proxy: { "/api": { target: `http://127.0.0.1:${apiPort}`, xfwd: true } } } });
// The first account created moderates, so that articles and reports can be tried too.
await run(database.port, "naturalchimie", "UPDATE users SET moderator = true WHERE id = (SELECT min(id) FROM users)");

console.log(`\n  Naturalchimie est prêt : ${url}\n${onNetwork ? "  Ouvrez cette adresse sur un téléphone relié au même Wi-Fi.\n" : ""}  Gardez cette fenêtre ouverte pendant que vous jouez. Pour arrêter : Ctrl+C.\n  Vos comptes d'essai sont dans ${HOME}\n`);
openBrowser(url);

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    await pages.close();
    await stop();
    await database.stop();
    process.exit(0);
  });
}
