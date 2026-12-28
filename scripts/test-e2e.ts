import path from "node:path";
import {
  construirEntornoAislado,
  ejecutarConPostgresTemporal,
  reservarPuertoLoopback,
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
      PLAYWRIGHT_BROWSER_PATH: baseEnv.PLAYWRIGHT_BROWSER_PATH?.trim() ?? "",
      TZ: "America/Santiago",
      TZ_LOCAL: "America/Santiago",
    },
    baseEnv,
  );
}

async function ejecutarE2e(argsExtra: string[]): Promise<number> {
  const puertoApi = await reservarPuertoLoopback();

  return ejecutarConPostgresTemporal(
    {
      prefijo: "e2e",
      baseDatos: "mesa_pos_e2e_test",
      usuario: "mesa_pos_e2e",
      clave: "mesa_pos_e2e",
    },
    (pg) => {
      const env = construirEntornoE2e(pg.url, puertoApi, process.env);
      console.log(
        "Navegador E2E:",
        env.PLAYWRIGHT_BROWSER_PATH || "Chromium de Playwright",
      );
      return {
        cmd: ["bunx", "--bun", "playwright", "test", ...argsExtra],
        cwd: RAIZ_REPO,
        env,
      };
    },
  );
}

if (import.meta.main) {
  const codigo = await ejecutarE2e(process.argv.slice(2));
  process.exit(codigo);
}
