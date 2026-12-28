import { once } from "node:events";
import { createServer, type Server } from "node:net";
import os from "node:os";
import path from "node:path";
import { CREDENCIALES_DEV } from "../packages/contracts/src/credenciales";
import {
  construirEntornoAislado,
  detenerProceso,
  ErrorInterrupcion,
  esErrorInterrupcion,
  parsearPuertoOpcional,
} from "./postgres-temporal";

export const RAIZ_REPO = path.resolve(import.meta.dir, "..");
export const PROYECTO_COMPOSE_DEV = "mesa-pos-dev";
export const PUERTO_POSTGRES_DEV_DEFECTO = 5434;
export const BASE_RUN_DEV = [
  "bun",
  "--no-env-file",
  "run",
  "--no-orphans",
  "--silent",
] as const;

const COMPOSE_ARGS = {
  up: ["up", "-d", "--wait", "db"],
  stop: ["stop", "db"],
  down: ["down"],
  port: ["port", "db", "5432"],
} as const;

export function comandoComposePostgresDev(accion: keyof typeof COMPOSE_ARGS) {
  return [
    "docker",
    "compose",
    "-f",
    "compose.yml",
    "-p",
    PROYECTO_COMPOSE_DEV,
    ...COMPOSE_ARGS[accion],
  ];
}

export function comandoDbScript(script: "migrate" | "seed") {
  return [...BASE_RUN_DEV, "--cwd", "packages/database", script];
}

export function configurarPostgresDev(
  puerto?: number,
  env: NodeJS.ProcessEnv = process.env,
) {
  const port =
    puerto ??
    parsearPuertoOpcional(
      env.POSTGRES_PORT,
      PUERTO_POSTGRES_DEV_DEFECTO,
      "POSTGRES_PORT",
    );
  const db = env.POSTGRES_DB?.trim() || "mesa_pos";
  const user = env.POSTGRES_USER?.trim() || "mesa_pos";
  const pass = env.POSTGRES_PASSWORD || CREDENCIALES_DEV.POSTGRES_PASSWORD;
  const enc = encodeURIComponent;
  return {
    puerto: port,
    url: `postgresql://${enc(user)}:${enc(pass)}@127.0.0.1:${port}/${enc(db)}`,
    env: construirEntornoAislado(
      {
        POSTGRES_DB: db,
        POSTGRES_USER: user,
        POSTGRES_PASSWORD: pass,
        POSTGRES_PORT: String(port),
      },
      env,
    ),
  };
}

export function construirEntornoMigrateDev(
  databaseUrl: string,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const zona = baseEnv.TZ_LOCAL?.trim() || "America/Santiago";
  return construirEntornoAislado(
    {
      NODE_ENV: "development",
      DATABASE_URL: databaseUrl,
      TZ: zona,
      TZ_LOCAL: zona,
    },
    baseEnv,
  );
}

export function construirEntornoSeedDev(
  databaseUrl: string,
  baseEnv: NodeJS.ProcessEnv = process.env,
  puertoSimuladorTcp?: number,
): Record<string, string> {
  const papel = baseEnv.IMPRESORA_PAPEL?.trim() || "80";
  if (papel !== "58" && papel !== "80") {
    throw new Error("IMPRESORA_PAPEL debe ser 58 u 80");
  }
  const tcp =
    puertoSimuladorTcp ??
    parsearPuertoOpcional(
      baseEnv.SIMULADOR_TCP_PORT,
      9100,
      "SIMULADOR_TCP_PORT",
    );
  return {
    ...construirEntornoMigrateDev(databaseUrl, baseEnv),
    PIN_PEPPER: baseEnv.PIN_PEPPER ?? "",
    SEED_NOMBRE_RESTAURANTE: baseEnv.SEED_NOMBRE_RESTAURANTE ?? "",
    SEED_ADMIN_USER: baseEnv.SEED_ADMIN_USER ?? "",
    SEED_ADMIN_NOMBRE: baseEnv.SEED_ADMIN_NOMBRE ?? "",
    SEED_ADMIN_PASSWORD: baseEnv.SEED_ADMIN_PASSWORD ?? "",
    SEED_MESERO_NOMBRE: baseEnv.SEED_MESERO_NOMBRE ?? "",
    SEED_MESERO_PIN: baseEnv.SEED_MESERO_PIN ?? "",
    SEED_IMPRESORA_HOST: "127.0.0.1",
    SEED_IMPRESORA_PUERTO: String(tcp),
    SEED_IMPRESORA_PAPEL: papel,
  };
}

export function parsearPuertoPublicadoDbDev(salida: string): number | null {
  for (const linea of salida.split(/\r?\n/)) {
    const match = /^127\.0\.0\.1:(\d+)$/.exec(linea.trim());
    if (match) {
      const puerto = Number(match[1]);
      if (puerto >= 1 && puerto <= 65535) return puerto;
    }
  }
  return null;
}

export function validarDbDevActivaEnPuerto(
  puertoPublicado: number | null,
  puertoEsperado: number,
): void {
  if (puertoPublicado === null) {
    throw new Error(
      `PostgreSQL de desarrollo (${PROYECTO_COMPOSE_DEV}) no está activo en 127.0.0.1. Ejecuta "bun run db:up" primero.`,
    );
  }
  if (puertoPublicado !== puertoEsperado) {
    throw new Error(
      `PostgreSQL de desarrollo (${PROYECTO_COMPOSE_DEV}) escucha en 127.0.0.1:${puertoPublicado}, no en POSTGRES_PORT=${puertoEsperado}. Operación cancelada.`,
    );
  }
}

export async function consultarPuertoDbDev(env: Record<string, string>) {
  const proc = Bun.spawn(comandoComposePostgresDev("port"), {
    cwd: RAIZ_REPO,
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  });
  const [codigo, stdout] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
  ]);
  return codigo === 0 ? parsearPuertoPublicadoDbDev(stdout) : null;
}

export async function ejecutarPaso(
  nombre: string,
  cmd: string[],
  env: Record<string, string>,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new ErrorInterrupcion();
  const proc = Bun.spawn(cmd, {
    cwd: RAIZ_REPO,
    env,
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });
  const onAbort = () => void detenerProceso(proc, 2000);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const codigo = await proc.exited;
    if (signal?.aborted) throw new ErrorInterrupcion();
    if (codigo !== 0) throw new Error(`${nombre} falló con código ${codigo}.`);
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function reservarProyecto(nombre = PROYECTO_COMPOSE_DEV) {
  // El bloqueo se comparte entre worktrees, incluso si usan puertos diferentes.
  const ruta =
    process.platform === "linux"
      ? `\0${nombre}`
      : process.platform === "win32"
        ? `\\\\.\\pipe\\${nombre}`
        : path.join(os.tmpdir(), `${nombre}.sock`);
  const server = createServer((socket) => socket.destroy());
  try {
    server.listen(ruta);
    await once(server, "listening");
    return server;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EADDRINUSE") {
      throw new Error(
        `${nombre} ya está en uso. Cierra el otro proceso antes de continuar.`,
      );
    }
    throw err;
  }
}

export async function ejecutarExclusivo(
  ejecutar: (signal: AbortSignal) => Promise<void>,
): Promise<number> {
  const ctrl = new AbortController();
  const abortar = () => ctrl.abort();
  process.on("SIGINT", abortar);
  process.on("SIGTERM", abortar);
  let reserva: Server | undefined;
  try {
    reserva = await reservarProyecto();
    await ejecutar(ctrl.signal);
    return 0;
  } catch (err) {
    if (ctrl.signal.aborted || esErrorInterrupcion(err)) return 130;
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  } finally {
    reserva?.close();
    process.off("SIGINT", abortar);
    process.off("SIGTERM", abortar);
  }
}

async function ejecutarCli(signal: AbortSignal) {
  const accion = process.argv[2];
  const pg = configurarPostgresDev();
  if (accion === "up" || accion === "down") {
    return ejecutarPaso(
      "PostgreSQL",
      comandoComposePostgresDev(accion),
      pg.env,
      signal,
    );
  }
  if (accion !== "migrate" && accion !== "seed") {
    throw new Error("Uso: bun scripts/db-dev.ts <up|down|migrate|seed>");
  }
  validarDbDevActivaEnPuerto(await consultarPuertoDbDev(pg.env), pg.puerto);
  const env =
    accion === "migrate"
      ? construirEntornoMigrateDev(pg.url)
      : construirEntornoSeedDev(pg.url);
  await ejecutarPaso(accion, comandoDbScript(accion), env, signal);
}

if (import.meta.main) process.exit(await ejecutarExclusivo(ejecutarCli));
