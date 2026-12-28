import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { connect, migrate } from "./db.ts";
import { connectEternaltwin } from "./eternaltwin.ts";
import { keepSending } from "./statistics.ts";

const config = loadConfig();
const db = connect(config.databaseUrl);
await migrate(db);
const app = await buildApp(db, config);
await app.listen({ host: config.host, port: config.port });
const stopSending = config.eternaltwin && keepSending(db, connectEternaltwin(config.eternaltwin, config.origin), (error) => app.log.warn(error));

let stopped: Promise<void> | undefined;
export const stop = () => (stopped ??= Promise.resolve(stopSending?.()).then(() => app.close()).then(() => db.end()));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, stop);
