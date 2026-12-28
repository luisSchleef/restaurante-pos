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
  ejecutarPaso,
  PUERTO_POSTGRES_DEV_DEFECTO,
  RAIZ_REPO,
  validarDbDevActivaEnPuerto,
} from "./db-dev";
import {
  detenerProceso,
  ErrorInterrupcion,
  esErrorInterrupcion,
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

async function ejecutarDev(): Promise<number> {
  const puertos = resolverPuertosDev(process.env);
  const ctrl = new AbortController();
  let interrumpido = false;
  const cerrar = () => {
    interrumpido = true;
    ctrl.abort();
  };
  process.on("SIGINT", cerrar);
  process.on("SIGTERM", cerrar);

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
        ctrl.signal,
      );
    }

    const envDev = construirEntornoDev(pg.url, puertos, process.env);
    await ejecutarPaso(
      "Migraciones",
      comandoDbScript("migrate"),
      envDev,
      ctrl.signal,
    );
    await ejecutarPaso(
      "Datos iniciales",
      comandoDbScript("seed"),
      envDev,
      ctrl.signal,
    );

    const cmds = construirComandosDev(
      puertos,
      envDev.SEED_IMPRESORA_PAPEL ?? "80",
    );
    const lanzar = (
      nombre: string,
      cmd: string[],
      cwd = RAIZ_REPO,
      env = envDev,
    ) => {
      const proc = Bun.spawn(cmd, {
        cwd,
        env,
        stdin: "ignore",
        stdout: "inherit",
        stderr: "inherit",
      });
      hijos.push({ nombre, proc });
      return proc;
    };

    dirSimulador = mkdtempSync(path.join(os.tmpdir(), "mesa-pos-simulador-"));
    const envSim = {
      ...envDev,
      PATH: `${path.join(RAIZ_REPO, "node_modules/.bin")}${path.delimiter}${envDev.PATH ?? ""}`,
    };

    for (const srv of [
      {
        nombre: "Simulador ESC/POS",
        cmd: cmds.simulador,
        url: `http://127.0.0.1:${puertos.simuladorHttp}/api/printers/cocina`,
        cwd: dirSimulador,
        env: envSim,
      },
      {
        nombre: "API",
        cmd: cmds.api,
        url: `http://127.0.0.1:${puertos.api}/api/salud`,
      },
      {
        nombre: "Web (Vite)",
        cmd: cmds.web,
        url: `http://127.0.0.1:${puertos.web}/`,
      },
    ]) {
      const proceso = lanzar(srv.nombre, srv.cmd, srv.cwd, srv.env);
      await esperarHttpDisponible(srv.url, {
        nombre: srv.nombre,
        signal: ctrl.signal,
        proceso,
      });
    }

    const impresion = lanzar("Conector de impresión", cmds.impresion);
    await Promise.race([
      impresion.exited.then((c) => {
        if (!ctrl.signal.aborted)
          throw new Error(
            `Conector de impresión terminó al iniciar (código ${c}).`,
          );
      }),
      Bun.sleep(300),
    ]);
    if (ctrl.signal.aborted) throw new ErrorInterrupcion();

    console.log(
      `\nListo (loopback): Web http://127.0.0.1:${puertos.web} | Impresora http://127.0.0.1:${puertos.simuladorHttp}/ | API http://127.0.0.1:${puertos.api} | DB 127.0.0.1:${puertos.postgres}\n`,
    );

    type Salida =
      | { tipo: "abort" }
      | { tipo: "hijo"; nombre: string; codigo: number; senal: string | null };
    const resultado = await Promise.race<Salida>([
      new Promise((res) => {
        if (ctrl.signal.aborted) res({ tipo: "abort" });
        else
          ctrl.signal.addEventListener("abort", () => res({ tipo: "abort" }), {
            once: true,
          });
      }),
      ...hijos.map(({ nombre, proc }) =>
        proc.exited.then<Salida>((codigo) => ({
          tipo: "hijo",
          nombre,
          codigo,
          senal: proc.signalCode !== null ? String(proc.signalCode) : null,
        })),
      ),
    ]);

    if (resultado.tipo === "abort" || interrumpido) return 0;
    if (resultado.senal === "SIGINT" || resultado.codigo === 130) {
      await Bun.sleep(50);
      if (interrumpido) return 0;
    }
    const detalle = resultado.senal
      ? `señal ${resultado.senal}`
      : `código ${resultado.codigo}`;
    console.error(
      `${resultado.nombre} terminó inesperadamente (${detalle}). Cerrando...`,
    );
    return resultado.codigo !== 0 ? resultado.codigo : 1;
  } catch (err) {
    if (interrumpido || esErrorInterrupcion(err)) return 0;
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  } finally {
    await Promise.all(
      [...hijos].reverse().map(({ proc }) => detenerProceso(proc)),
    );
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
    process.off("SIGINT", cerrar);
    process.off("SIGTERM", cerrar);
  }
}

if (import.meta.main) process.exit(await ejecutarDev());
