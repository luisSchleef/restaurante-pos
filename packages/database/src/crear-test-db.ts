import { Client } from "pg";
import { validarEntornoDbPruebas, type EntornoDbPruebas } from "./test-db";

export async function crearBaseDatosPruebas(
  env: EntornoDbPruebas = process.env,
): Promise<{ baseDatos: string; creada: boolean }> {
  const { url, baseDatos } = validarEntornoDbPruebas(env);

  const adminUrl = new URL(url);
  const dbMantenimiento = env.POSTGRES_MAINTENANCE_DB?.trim() || "postgres";
  adminUrl.pathname = `/${encodeURIComponent(dbMantenimiento)}`;

  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const existe = await client.query<{ existe: number }>(
      "SELECT 1 AS existe FROM pg_database WHERE datname = $1",
      [baseDatos],
    );
    if ((existe.rowCount ?? 0) > 0) {
      return { baseDatos, creada: false };
    }
    await client.query(`CREATE DATABASE "${baseDatos}"`);
    return { baseDatos, creada: true };
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  const { baseDatos, creada } = await crearBaseDatosPruebas();
  console.log(
    creada
      ? `Base de datos de pruebas "${baseDatos}" creada.`
      : `Base de datos de pruebas "${baseDatos}" ya existe.`,
  );
}
