import path from "node:path";
import type { Subprocess } from "bun";
import {
  construirEntornoAislado,
  detenerProceso,
  esErrorInterrupcion,
  iniciarPostgresTemporal,
  type InstanciaPostgresTemporal,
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
  const controlador = new AbortController();
  let interrumpido = false;
  let pg: InstanciaPostgresTemporal | null = null;
  let hijo: Subprocess | null = null;

  const solicitarCierre = () => {
    interrumpido = true;
    controlador.abort();
    if (hijo) {
      void detenerProceso(hijo);
    }
  };

  for (const senal of ["SIGINT", "SIGTERM"] as const) {
    process.on(senal, solicitarCierre);
  }

  try {
    pg = await iniciarPostgresTemporal({
      prefijo: "test",
      baseDatos: "mesa_pos_test",
      usuario: "mesa_pos_test",
      clave: "mesa_pos_test",
      signal: controlador.signal,
    });

    const envTest = construirEntornoTest(pg.url, process.env);
    const argumentos =
      argsExtra.length > 0 ? argsExtra : RUTAS_PRUEBAS_POR_DEFECTO;

    hijo = Bun.spawn(
      ["bun", "--no-env-file", "test", "--timeout", "30000", ...argumentos],
      {
        cwd: RAIZ_REPO,
        env: envTest,
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      },
    );

    const codigo = await hijo.exited;
    if (interrumpido) return 130;
    return codigo;
  } catch (err) {
    if (interrumpido || esErrorInterrupcion(err)) {
      return 130;
    }
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  } finally {
    if (hijo) {
      await detenerProceso(hijo);
    }
    if (pg) {
      await pg.detener();
    }
    for (const senal of ["SIGINT", "SIGTERM"] as const) {
      process.off(senal, solicitarCierre);
    }
  }
}

if (import.meta.main) {
  const codigo = await ejecutarPruebas(process.argv.slice(2));
  process.exit(codigo);
}
