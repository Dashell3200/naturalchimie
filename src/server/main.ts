import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { connect, migrate } from "./db.ts";

const config = loadConfig(process.env);
const db = connect(config.databaseUrl);
await migrate(db);
const app = await buildApp(db, config, { logger: true });
await app.listen({ host: config.host, port: config.port });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close();
    await db.end();
  });
}
