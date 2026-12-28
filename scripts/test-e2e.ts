import path from "node:path";
import { elegirNavegador } from "./navegador-e2e";
import type { Subprocess } from "bun";
import {
  construirEntornoAislado,
  detenerProceso,
  esErrorInterrupcion,
  iniciarPostgresTemporal,
  reservarPuertoLoopback,
  type InstanciaPostgresTemporal,
} from "./postgres-temporal";

const RAIZ_REPO = path.resolve(import.meta.dir, "..");

export function construirEntornoE2e(
  databaseUrl: string,
  puertoApi: number,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return construirEntornoAislado(
    {
      NODE_ENV: "development",
      E2E_PORT: String(puertoApi),
      E2E_BASE_URL: `http://127.0.0.1:${puertoApi}`,
      E2E_DATABASE_URL: databaseUrl,
      E2E_TZ_LOCAL: "America/Santiago",
      E2E_IMPRESORA_TOKEN: "e2e-impresora-token",
      E2E_ADMIN_USER: "admin",
      E2E_ADMIN_PASSWORD: "admin1234",
      E2E_MESERO_PIN: "1111",
      TZ: "America/Santiago",
      TZ_LOCAL: "America/Santiago",
    },
    baseEnv,
  );
}

async function ejecutarE2e(argsExtra: string[]): Promise<number> {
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
    const { chromium } = await import("@playwright/test");
    const navegador = await elegirNavegador(async (executablePath) => {
      const browser = await chromium.launch({ executablePath, timeout: 10000 });
      await browser.close();
    });
    console.log("Navegador E2E:", navegador ?? "Chromium de Playwright");
    const puertoApi = await reservarPuertoLoopback();
    pg = await iniciarPostgresTemporal({
      prefijo: "e2e",
      baseDatos: "mesa_pos_e2e_test",
      usuario: "mesa_pos_e2e",
      clave: "mesa_pos_e2e",
      signal: controlador.signal,
    });

    const envE2e = construirEntornoE2e(pg.url, puertoApi, process.env);

    envE2e.PLAYWRIGHT_BROWSER_PATH = navegador ?? "";
    hijo = Bun.spawn(["bunx", "--bun", "playwright", "test", ...argsExtra], {
      cwd: RAIZ_REPO,
      env: envE2e,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    });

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
  const codigo = await ejecutarE2e(process.argv.slice(2));
  process.exit(codigo);
}
