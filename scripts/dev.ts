import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Subprocess } from "bun";
import {
  construirEntornoAislado,
  detenerProceso,
  ErrorInterrupcion,
  esErrorInterrupcion,
  esperarHttpDisponible,
  iniciarPostgresTemporal,
  parsearPuertoOpcional,
  verificarPuertoLibre,
  type InstanciaPostgresTemporal,
} from "./postgres-temporal";

const RAIZ_REPO = path.resolve(import.meta.dir, "..");
const TOKEN_IMPRESION_DEV = "impresion_dev_token";
const ZONA_HORARIA_DEV = "America/Santiago";

export type PuertosDev = {
  web: number;
  api: number;
  simuladorHttp: number;
  simuladorTcp: number;
};

export function resolverPuertosDev(
  env: NodeJS.ProcessEnv = process.env,
): PuertosDev {
  const puertos: PuertosDev = {
    web: parsearPuertoOpcional(env.DEV_WEB_PORT, 5173, "DEV_WEB_PORT"),
    api: parsearPuertoOpcional(env.DEV_API_PORT, 3001, "DEV_API_PORT"),
    simuladorHttp: parsearPuertoOpcional(
      env.DEV_SIMULADOR_HTTP_PORT,
      9180,
      "DEV_SIMULADOR_HTTP_PORT",
    ),
    simuladorTcp: parsearPuertoOpcional(
      env.DEV_SIMULADOR_TCP_PORT,
      9100,
      "DEV_SIMULADOR_TCP_PORT",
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

export function construirEntornoDev(
  databaseUrl: string,
  puertos: PuertosDev,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return construirEntornoAislado(
    {
      NODE_ENV: "development",
      DATABASE_URL: databaseUrl,
      HOST: "127.0.0.1",
      PORT: String(puertos.api),
      COOKIE_SECURE: "false",
      TRUST_PROXY: "false",
      TZ: ZONA_HORARIA_DEV,
      TZ_LOCAL: ZONA_HORARIA_DEV,
      IMPRESORA_TOKEN: TOKEN_IMPRESION_DEV,
      IMPRESORA_SOLO_LOOPBACK: "true",
      SEED_IMPRESORA_HOST: "127.0.0.1",
      SEED_IMPRESORA_PUERTO: String(puertos.simuladorTcp),
      SEED_IMPRESORA_PAPEL: "80",
      IMPRESION_INTERVALO_MS: "1500",
      API_URL: `http://127.0.0.1:${puertos.api}`,
      VITE_PORT: String(puertos.web),
      VITE_API_TARGET: `http://127.0.0.1:${puertos.api}`,
    },
    baseEnv,
  );
}

async function ejecutarPaso(
  nombre: string,
  cmd: string[],
  env: Record<string, string>,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) {
    throw new ErrorInterrupcion();
  }
  const proc = Bun.spawn(cmd, {
    cwd: RAIZ_REPO,
    env,
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });

  const onAbort = () => {
    void detenerProceso(proc, 2000);
  };
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    const codigo = await proc.exited;
    if (signal.aborted) {
      throw new ErrorInterrupcion();
    }
    if (codigo !== 0) {
      throw new Error(`${nombre} falló con código ${codigo}.`);
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

type ServicioHijo = {
  nombre: string;
  proc: Subprocess;
};

async function ejecutarDev(): Promise<number> {
  const puertos = resolverPuertosDev(process.env);
  const controlador = new AbortController();
  let interrumpidoPorUsuario = false;

  const solicitarCierre = () => {
    interrumpidoPorUsuario = true;
    controlador.abort();
  };

  for (const senal of ["SIGINT", "SIGTERM"] as const) {
    process.on(senal, solicitarCierre);
  }

  let pg: InstanciaPostgresTemporal | null = null;
  let dirSimulador: string | null = null;
  const hijos: ServicioHijo[] = [];

  const limpiarTodo = async () => {
    await Promise.all(
      [...hijos].reverse().map(({ proc }) => detenerProceso(proc)),
    );
    if (pg) {
      await pg.detener();
      pg = null;
    }
    if (dirSimulador) {
      rmSync(dirSimulador, { recursive: true, force: true });
      dirSimulador = null;
    }
  };

  try {
    await verificarPuertoLibre(puertos.simuladorHttp, "visor simulador");
    await verificarPuertoLibre(puertos.simuladorTcp, "TCP simulador");
    await verificarPuertoLibre(puertos.api, "API");
    await verificarPuertoLibre(puertos.web, "Web Vite");

    console.log("Iniciando PostgreSQL 16 temporal (tmpfs en loopback)...");
    pg = await iniciarPostgresTemporal({
      prefijo: "dev",
      baseDatos: "mesa_pos_dev",
      usuario: "mesa_pos_dev",
      clave: "mesa_pos_dev",
      signal: controlador.signal,
    });

    const envDev = construirEntornoDev(pg.url, puertos, process.env);

    await ejecutarPaso(
      "Migraciones",
      ["bun", "--no-env-file", "packages/database/src/migrate.ts"],
      envDev,
      controlador.signal,
    );
    await ejecutarPaso(
      "Datos iniciales",
      ["bun", "--no-env-file", "packages/database/src/seed.ts"],
      envDev,
      controlador.signal,
    );

    const lanzar = (
      nombre: string,
      cmd: string[],
      cwd: string = RAIZ_REPO,
    ): Subprocess => {
      const proc = Bun.spawn(cmd, {
        cwd,
        env: envDev,
        stdin: "ignore",
        stdout: "inherit",
        stderr: "inherit",
      });
      hijos.push({ nombre, proc });
      return proc;
    };

    dirSimulador = mkdtempSync(path.join(os.tmpdir(), "mesa-pos-simulador-"));
    const simulador = lanzar(
      "Simulador ESC/POS",
      [
        "bun",
        "--no-env-file",
        path.join(
          RAIZ_REPO,
          "node_modules/escpos-printer-emulator/dist/cli.js",
        ),
        "start",
        "--http",
        `127.0.0.1:${puertos.simuladorHttp}`,
        "--printer",
        `id=cocina,name=Cocina,host=127.0.0.1,port=${puertos.simuladorTcp},paper=80`,
      ],
      dirSimulador,
    );
    await esperarHttpDisponible(
      `http://127.0.0.1:${puertos.simuladorHttp}/api/printers/cocina`,
      {
        nombre: "Simulador ESC/POS",
        signal: controlador.signal,
        proceso: simulador,
      },
    );

    const api = lanzar("API", [
      "bun",
      "--no-env-file",
      "--watch",
      "apps/api/src/index.ts",
    ]);
    await esperarHttpDisponible(`http://127.0.0.1:${puertos.api}/api/salud`, {
      nombre: "API",
      signal: controlador.signal,
      proceso: api,
    });

    const web = lanzar(
      "Web (Vite)",
      [
        "bun",
        "--no-env-file",
        "--bun",
        "node_modules/vite/bin/vite.js",
        "--host",
        "127.0.0.1",
        "--port",
        String(puertos.web),
        "--strictPort",
      ],
      path.join(RAIZ_REPO, "apps/web"),
    );
    await esperarHttpDisponible(`http://127.0.0.1:${puertos.web}/`, {
      nombre: "Web (Vite)",
      signal: controlador.signal,
      proceso: web,
    });

    const impresion = lanzar("Conector de impresión", [
      "bun",
      "--no-env-file",
      "apps/impresion/src/index.ts",
    ]);

    // Espera breve para detectar fallo inmediato del conector al arrancar
    await Promise.race([
      impresion.exited.then((codigo) => {
        if (!controlador.signal.aborted) {
          throw new Error(
            `Conector de impresión terminó al iniciar (código ${codigo}).`,
          );
        }
      }),
      Bun.sleep(300),
    ]);

    if (controlador.signal.aborted) {
      throw new ErrorInterrupcion();
    }

    console.log("");
    console.log("Entorno de desarrollo desechable listo (solo loopback):");
    console.log(
      `  Mesero:          http://127.0.0.1:${puertos.web}/mesero  (PIN 1111)`,
    );
    console.log(
      `  Administración:  http://127.0.0.1:${puertos.web}/admin   (admin / admin1234)`,
    );
    console.log(
      `  Visor impresora: http://127.0.0.1:${puertos.simuladorHttp}/`,
    );
    console.log(`  API:             http://127.0.0.1:${puertos.api}`);
    console.log(
      `  PostgreSQL tmp:  127.0.0.1:${pg.puerto} (contenedor ${pg.contenedor})`,
    );
    console.log(
      "Pulsa Ctrl+C para detener todos los servicios y descartar los datos temporales.",
    );
    console.log("");

    type ResultadoSalida =
      | { tipo: "interrupcion" }
      | {
          tipo: "hijo";
          nombre: string;
          codigo: number;
          senal: string | null;
        };

    const promesaAbort = new Promise<ResultadoSalida>((resolve) => {
      if (controlador.signal.aborted) {
        resolve({ tipo: "interrupcion" });
        return;
      }
      controlador.signal.addEventListener(
        "abort",
        () => resolve({ tipo: "interrupcion" }),
        { once: true },
      );
    });

    const promesasHijos = hijos.map(({ nombre, proc }) =>
      proc.exited.then<ResultadoSalida>((codigo) => ({
        tipo: "hijo",
        nombre,
        codigo,
        senal: proc.signalCode !== null ? String(proc.signalCode) : null,
      })),
    );

    const resultado = await Promise.race([promesaAbort, ...promesasHijos]);

    if (resultado.tipo === "interrupcion" || interrumpidoPorUsuario) {
      return 0;
    }

    // En Ctrl+C de terminal, el hijo puede recibir SIGINT milisegundos antes que el padre
    if (resultado.senal === "SIGINT" || resultado.codigo === 130) {
      await Bun.sleep(50);
      if (interrumpidoPorUsuario) {
        return 0;
      }
    }

    const detalle = resultado.senal
      ? `señal ${resultado.senal}`
      : `código ${resultado.codigo}`;
    console.error(
      `El servicio ${resultado.nombre} terminó inesperadamente (${detalle}). Cerrando el resto...`,
    );
    return resultado.codigo !== 0 ? resultado.codigo : 1;
  } catch (err) {
    if (interrumpidoPorUsuario || esErrorInterrupcion(err)) {
      return 0;
    }
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  } finally {
    await limpiarTodo();
    for (const senal of ["SIGINT", "SIGTERM"] as const) {
      process.off(senal, solicitarCierre);
    }
  }
}

if (import.meta.main) {
  const codigo = await ejecutarDev();
  process.exit(codigo);
}
