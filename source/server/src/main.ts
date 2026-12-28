import { buildApp } from "./app.ts";
import { loadConfig } from "./core/config.ts";
import { connect, migrate } from "./core/db.ts";
import { connectEternaltwin } from "./core/eternaltwin.ts";
import { keepSending } from "./models/player/statistics.ts";

const config = loadConfig();
const db = connect(config.databaseUrl);
await migrate(db);
const app = await buildApp(db, config);
await app.listen({ host: config.host, port: config.port });
const stopSending = config.eternaltwin && keepSending(db, connectEternaltwin(config.eternaltwin, config.origin), (error) => app.log.warn(error));

let stopped: Promise<void> | undefined;
export const stop = () => (stopped ??= Promise.resolve(stopSending?.()).then(() => app.close()).then(() => db.end()));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, stop);
