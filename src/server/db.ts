import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

// Les identifiants et les compteurs restent très en dessous de 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export const connect = (connectionString: string): Db => new pg.Pool({ connectionString });

export async function transaction<T>(db: Db, run: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.connect();
  try {
    await tx.query("BEGIN");
    const result = await run(tx);
    await tx.query("COMMIT");
    return result;
  } catch (error) {
    await tx.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    tx.release();
  }
}

export async function migrate(db: Db): Promise<void> {
  const dir = join(import.meta.dirname, "../../migrations");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  await transaction(db, async (tx) => {
    // Deux serveurs lancés ensemble ne doivent pas migrer en même temps.
    await tx.query("SELECT pg_advisory_xact_lock(727274)");
    await tx.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const { rows } = await tx.query<{ name: string }>("SELECT name FROM migrations");
    const applied = new Set(rows.map((r) => r.name));
    for (const name of files.filter((f) => !applied.has(f))) {
      await tx.query(await readFile(join(dir, name), "utf8"));
      await tx.query("INSERT INTO migrations (name) VALUES ($1)", [name]);
    }
  });
}
