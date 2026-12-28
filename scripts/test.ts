import path from "node:path";
import {
  construirEntornoAislado,
  ejecutarConPostgresTemporal,
} from "./postgres-temporal";

const RAIZ_REPO = path.resolve(import.meta.dir, "..");
const RUTAS_PRUEBAS_POR_DEFECTO = [
  "apps/api/test",
  "apps/impresion/test",
  "apps/web/test",
  "scripts",
];

export function construirEntornoTest(
  testDatabaseUrl: string,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return construirEntornoAislado(
    {
      NODE_ENV: "test",
      TEST_DATABASE_URL: testDatabaseUrl,
      TZ: "America/Santiago",
      TZ_LOCAL: "America/Santiago",
    },
    baseEnv,
  );
}

async function ejecutarPruebas(argsExtra: string[]): Promise<number> {
  const argumentos =
    argsExtra.length > 0 ? argsExtra : RUTAS_PRUEBAS_POR_DEFECTO;

  return ejecutarConPostgresTemporal(
    {
      prefijo: "test",
      baseDatos: "mesa_pos_test",
      usuario: "mesa_pos_test",
      clave: "mesa_pos_test",
    },
    (pg) => ({
      cmd: [
        "bun",
        "--no-env-file",
        "test",
        "--timeout",
        "30000",
        ...argumentos,
      ],
      cwd: RAIZ_REPO,
      env: construirEntornoTest(pg.url, process.env),
    }),
  );
}

if (import.meta.main) {
  const codigo = await ejecutarPruebas(process.argv.slice(2));
  process.exit(codigo);
}
