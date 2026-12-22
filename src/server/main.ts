import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { connect, migrate } from "./db.ts";

const config = loadConfig(process.env);
const db = connect(config.databaseUrl);
await migrate(db);
const app = await buildApp(db, config, { logger: process.env.LOG !== "0" });
await app.listen({ host: config.host, port: config.port });

let stopped: Promise<void> | undefined;
export const stop = () => (stopped ??= app.close().then(() => db.end()));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, stop);
