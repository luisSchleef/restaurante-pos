import { fileURLToPath } from "node:url";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "./schema";

export * from "./pin";
export * from "./schema";
export type Database = NodePgDatabase<typeof schema>;

const migrationsFolder = fileURLToPath(
  new URL("../migrations", import.meta.url),
);

export function crearDb(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error("Define DATABASE_URL en el entorno");
  const pool = new Pool({ connectionString });
  const db = drizzle(pool, { schema });
  return {
    db,
    pool,
    cerrar: () => pool.end(),
  };
}

export async function migrar(db: Database) {
  await migrate(db, { migrationsFolder });
}
