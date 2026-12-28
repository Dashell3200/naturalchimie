import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

// Ids and counters stay far below 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export const connect = (connectionString: string): Db => new pg.Pool({ connectionString });

const DEADLOCK = "40P01";
/** Two transactions that wait for each other: PostgreSQL cancels one, which then starts again. `run` must change nothing outside the database. */
export async function transaction<T>(db: Db, run: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await attempt(db, run);
  } catch (error) {
    if ((error as { code?: string }).code !== DEADLOCK) throw error;
    return attempt(db, run);
  }
}

async function attempt<T>(db: Db, run: (tx: Tx) => Promise<T>): Promise<T> {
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
    // Two servers started together must not migrate at the same time.
    await tx.query("SELECT pg_advisory_xact_lock(727274)");
    await tx.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const { rows } = await tx.query<{ name: string }>("SELECT name FROM migrations");
    const applied = new Set(rows.map((r) => r.name));
    const unknown = rows.find(({ name }) => !files.includes(name));
    if (unknown) throw new Error(`This database was made by another version of the game (${unknown.name}): empty it, or run that version`);
    for (const name of files.filter((f) => !applied.has(f))) {
      await tx.query(await readFile(join(dir, name), "utf8"));
      await tx.query("INSERT INTO migrations (name) VALUES ($1)", [name]);
    }
  });
}
