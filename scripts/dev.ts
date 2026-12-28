import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Subprocess } from "bun";
import { CREDENCIALES_DEV } from "../packages/contracts/src/credenciales";
import {
  BASE_RUN_DEV,
  comandoComposePostgresDev,
  comandoDbScript,
  configurarPostgresDev,
  construirEntornoSeedDev,
  consultarPuertoDbDev,
  ejecutarExclusivo,
  ejecutarPaso,
  PUERTO_POSTGRES_DEV_DEFECTO,
  RAIZ_REPO,
  validarDbDevActivaEnPuerto,
} from "./db-dev";
import {
  detenerProceso,
  esperarHttpDisponible,
  parsearPuertoOpcional,
  verificarPuertoLibre,
} from "./postgres-temporal";

export type PuertosDev = {
  postgres: number;
  web: number;
  api: number;
  simuladorHttp: number;
  simuladorTcp: number;
};

export function resolverPuertosDev(
  env: NodeJS.ProcessEnv = process.env,
): PuertosDev {
  const puertos: PuertosDev = {
    postgres: parsearPuertoOpcional(
      env.POSTGRES_PORT,
      PUERTO_POSTGRES_DEV_DEFECTO,
      "POSTGRES_PORT",
    ),
    web: parsearPuertoOpcional(env.WEB_PORT, 5173, "WEB_PORT"),
    api: parsearPuertoOpcional(env.API_PORT, 3001, "API_PORT"),
    simuladorHttp: parsearPuertoOpcional(
      env.SIMULADOR_HTTP_PORT,
      9180,
      "SIMULADOR_HTTP_PORT",
    ),
    simuladorTcp: parsearPuertoOpcional(
      env.SIMULADOR_TCP_PORT,
      9100,
      "SIMULADOR_TCP_PORT",
    ),
  };
  const vistos = new Map<number, string>();
  for (const [nombre, puerto] of Object.entries(puertos)) {
    const previo = vistos.get(puerto);
    if (previo) {
      throw new Error(
        `Los puertos de desarrollo no pueden repetirse (${previo} y ${nombre} usan ${puerto}).`,
      );
    }
    vistos.set(puerto, nombre);
  }
  return puertos;
}

export function decidirArranqueDbDev(
  puertoPublicado: number | null,
  puertoEsperado: number,
): "reusar" | "iniciar" {
  if (puertoPublicado === null) return "iniciar";
  validarDbDevActivaEnPuerto(puertoPublicado, puertoEsperado);
  return "reusar";
}

export function construirEntornoDev(
  databaseUrl: string,
  puertos: PuertosDev,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return {
    ...construirEntornoSeedDev(databaseUrl, baseEnv, puertos.simuladorTcp),
    HOST: "127.0.0.1",
    PORT: String(puertos.api),
    API_PORT: String(puertos.api),
    WEB_PORT: String(puertos.web),
    COOKIE_SECURE: "false",
    TRUST_PROXY: "false",
    IMPRESORA_TOKEN:
      baseEnv.IMPRESORA_TOKEN?.trim() || CREDENCIALES_DEV.IMPRESORA_TOKEN,
    IMPRESORA_SOLO_LOOPBACK: "true",
    IMPRESION_INTERVALO_MS: baseEnv.IMPRESION_INTERVALO_MS?.trim() || "1500",
    API_URL: `http://127.0.0.1:${puertos.api}`,
  };
}

export function construirComandosDev(puertos: PuertosDev, papel: string) {
  return {
    simulador: [
      ...BASE_RUN_DEV,
      "--bun",
      "escpos-emulator",
      "start",
      "--http",
      `127.0.0.1:${puertos.simuladorHttp}`,
      "--printer",
      `id=cocina,name=Cocina,host=127.0.0.1,port=${puertos.simuladorTcp},paper=${papel}`,
    ],
    api: [...BASE_RUN_DEV, "--cwd", "apps/api", "dev"],
    web: [...BASE_RUN_DEV, "--cwd", "apps/web", "dev"],
    impresion: [...BASE_RUN_DEV, "--cwd", "apps/impresion", "start"],
  };
}

async function ejecutarDev(signal: AbortSignal) {
  const puertos = resolverPuertosDev();
  const pg = configurarPostgresDev(puertos.postgres);
  let detenerDbAlSalir = false;
  let dirSimulador: string | null = null;
  const hijos: Array<{ nombre: string; proc: Subprocess }> = [];

  try {
    await verificarPuertoLibre(puertos.simuladorHttp, "visor simulador");
    await verificarPuertoLibre(puertos.simuladorTcp, "TCP simulador");
    await verificarPuertoLibre(puertos.api, "API");
    await verificarPuertoLibre(puertos.web, "Web Vite");

    if (
      decidirArranqueDbDev(
        await consultarPuertoDbDev(pg.env),
        puertos.postgres,
      ) === "iniciar"
    ) {
      detenerDbAlSalir = true;
      await ejecutarPaso(
        "PostgreSQL de desarrollo",
        comandoComposePostgresDev("up"),
        pg.env,
        signal,
      );
    }

    const envDev = construirEntornoDev(pg.url, puertos);
    for (const paso of ["migrate", "seed"] as const) {
      await ejecutarPaso(paso, comandoDbScript(paso), envDev, signal);
    }

    const cmds = construirComandosDev(
      puertos,
      envDev.SEED_IMPRESORA_PAPEL ?? "80",
    );
    dirSimulador = mkdtempSync(path.join(os.tmpdir(), "mesa-pos-simulador-"));
    const lanzar = async (
      nombre: string,
      cmd: string[],
      url?: string,
      cwd = RAIZ_REPO,
      env = envDev,
    ) => {
      signal.throwIfAborted();
      const proc = Bun.spawn(cmd, {
        cwd,
        env,
        stdin: "ignore",
        stdout: "inherit",
        stderr: "inherit",
      });
      hijos.push({ nombre, proc });
      if (url)
        await esperarHttpDisponible(url, { nombre, signal, proceso: proc });
    };

    const simulador = `http://127.0.0.1:${puertos.simuladorHttp}`;
    const web = `http://127.0.0.1:${puertos.web}`;
    await lanzar(
      "Simulador ESC/POS",
      cmds.simulador,
      `${simulador}/api/printers/cocina`,
      dirSimulador,
      {
        ...envDev,
        PATH: `${path.join(RAIZ_REPO, "node_modules/.bin")}${path.delimiter}${envDev.PATH ?? ""}`,
      },
    );
    await lanzar("API", cmds.api, `${envDev.API_URL}/api/salud`);
    await lanzar("Web", cmds.web, web);
    await lanzar("Conector de impresión", cmds.impresion);
    console.log(`Web ${web} | Simulador ${simulador}`);

    if (signal.aborted) return;
    const salida = await Promise.race([
      once(signal, "abort").then(() => undefined),
      ...hijos.map(({ nombre, proc }) =>
        proc.exited.then((codigo) => ({ nombre, codigo })),
      ),
    ]);
    if (salida && !signal.aborted) {
      throw new Error(
        `${salida.nombre} terminó inesperadamente (código ${salida.codigo}).`,
      );
    }
  } finally {
    await Promise.all(hijos.map(({ proc }) => detenerProceso(proc)));
    if (dirSimulador) rmSync(dirSimulador, { recursive: true, force: true });
    if (detenerDbAlSalir) {
      try {
        await ejecutarPaso(
          "Detener PostgreSQL",
          comandoComposePostgresDev("stop"),
          pg.env,
        );
      } catch (err) {
        console.error(err instanceof Error ? err.message : String(err));
      }
    }
  }
}

if (import.meta.main) process.exit(await ejecutarExclusivo(ejecutarDev));
