import { randomBytes } from "node:crypto";
import { type AddressInfo, createServer } from "node:net";
import type { Subprocess } from "bun";

export const IMAGEN_POSTGRES_TEMPORAL = "postgres:16-alpine";

export const VARIABLES_AISLADAS_POR_DEFECTO: Readonly<Record<string, string>> =
  {
    NODE_ENV: "",
    DATABASE_URL: "",
    TEST_DATABASE_URL: "",
    E2E_DATABASE_URL: "",
    E2E_BASE_URL: "",
    E2E_PORT: "",
    E2E_TZ_LOCAL: "",
    E2E_IMPRESORA_TOKEN: "",
    E2E_ADMIN_USER: "",
    E2E_ADMIN_PASSWORD: "",
    E2E_MESERO_PIN: "",
    POSTGRES_DB: "",
    POSTGRES_USER: "",
    POSTGRES_PASSWORD: "",
    POSTGRES_PORT: "",
    POSTGRES_MAINTENANCE_DB: "",
    PGHOST: "",
    PGHOSTADDR: "",
    PGPORT: "",
    PGDATABASE: "",
    PGUSER: "",
    PGPASSWORD: "",
    PGPASSFILE: "",
    PGSERVICE: "",
    PGSERVICEFILE: "",
    PGOPTIONS: "",
    PGSSLMODE: "",
    IMPRESORA_TOKEN: "",
    IMPRESORA_SOLO_LOOPBACK: "",
    IMPRESORA_PERMITIR_LOOPBACK: "",
    IMPRESION_INTERVALO_MS: "",
    IMPRESION_API_URL: "",
    API_URL: "",
    PIN_PEPPER: "",
    HOST: "",
    PORT: "",
    BIND_HOST: "",
    HOST_PORT: "",
    COOKIE_SECURE: "",
    TRUST_PROXY: "",
    ALLOWED_ORIGINS: "",
    WEB_DIST_DIR: "",
    TZ: "",
    TZ_LOCAL: "",
    VITE_PORT: "",
    VITE_API_TARGET: "",
    SEED_NOMBRE_RESTAURANTE: "",
    SEED_ADMIN_USER: "",
    SEED_ADMIN_NOMBRE: "",
    SEED_ADMIN_PASSWORD: "",
    SEED_MESERO_NOMBRE: "",
    SEED_MESERO_PIN: "",
    SEED_IMPRESORA_HOST: "",
    SEED_IMPRESORA_PUERTO: "",
    SEED_IMPRESORA_PAPEL: "",
    COMPOSE_PROFILES: "",
    COMPOSE_PROJECT_NAME: "",
    SIMULADOR_HTTP_PORT: "",
    SIMULADOR_TCP_PORT: "",
  };

export class ErrorInterrupcion extends Error {
  constructor(mensaje = "Operación interrumpida") {
    super(mensaje);
    this.name = "ErrorInterrupcion";
  }
}

export function esErrorInterrupcion(err: unknown): boolean {
  return err instanceof ErrorInterrupcion;
}

export function construirEntornoAislado(
  sobrescribir: Readonly<Record<string, string>>,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const resultado: Record<string, string> = {};
  for (const [clave, valor] of Object.entries(baseEnv)) {
    if (valor !== undefined) {
      resultado[clave] = valor;
    }
  }
  Object.assign(resultado, VARIABLES_AISLADAS_POR_DEFECTO, sobrescribir);
  return resultado;
}

export function parsearPuertoOpcional(
  valor: string | undefined,
  defecto: number,
  nombreVar: string,
): number {
  const limpio = valor?.trim();
  if (!limpio) return defecto;
  const numero = Number(limpio);
  if (!/^\d+$/.test(limpio) || numero < 1 || numero > 65535) {
    throw new Error(`${nombreVar} debe ser un puerto TCP entre 1 y 65535`);
  }
  return numero;
}

export async function reservarPuertoLoopback(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

export async function verificarPuertoLibre(
  puerto: number,
  etiqueta: string,
): Promise<void> {
  const server = createServer();
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(puerto, "127.0.0.1", () => resolve());
    });
  } catch (err) {
    const codigo =
      err && typeof err === "object" && "code" in err
        ? String(err.code)
        : "ERROR";
    if (codigo === "EADDRINUSE") {
      throw new Error(
        `El puerto 127.0.0.1:${puerto} (${etiqueta}) ya está en uso.`,
      );
    }
    throw err;
  } finally {
    await new Promise<void>((resolve) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
    });
  }
}

export type OpcionesArgsDockerPostgres = {
  contenedor: string;
  prefijo: string;
  puerto: number;
  baseDatos: string;
  usuario: string;
  clave: string;
  imagen?: string;
};

export function construirArgsDockerPostgres(
  opciones: OpcionesArgsDockerPostgres,
): string[] {
  const imagen = opciones.imagen ?? IMAGEN_POSTGRES_TEMPORAL;
  return [
    "run",
    "-d",
    "--rm",
    "--name",
    opciones.contenedor,
    "--label",
    "mesa-pos.temporal=true",
    "--label",
    `mesa-pos.entorno=${opciones.prefijo}`,
    "--tmpfs",
    "/var/lib/postgresql/data:rw,noexec,nosuid",
    "-p",
    `127.0.0.1:${opciones.puerto}:5432`,
    "-e",
    `POSTGRES_DB=${opciones.baseDatos}`,
    "-e",
    `POSTGRES_USER=${opciones.usuario}`,
    "-e",
    `POSTGRES_PASSWORD=${opciones.clave}`,
    imagen,
    "-c",
    "fsync=off",
    "-c",
    "synchronous_commit=off",
    "-c",
    "full_page_writes=off",
  ];
}

export type OpcionesPostgresTemporal = {
  prefijo: "test" | "e2e";
  baseDatos: string;
  usuario?: string;
  clave?: string;
  puerto?: number;
  imagen?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type InstanciaPostgresTemporal = {
  readonly contenedor: string;
  readonly puerto: number;
  readonly baseDatos: string;
  readonly usuario: string;
  readonly clave: string;
  readonly url: string;
  detener: () => Promise<void>;
};

async function ejecutarDocker(
  args: string[],
): Promise<{ codigo: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["docker", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [codigo, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { codigo, stdout: stdout.trim(), stderr: stderr.trim() };
}

async function esperarConAbort(
  ms: number,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) {
    throw new ErrorInterrupcion();
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ErrorInterrupcion());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function iniciarPostgresTemporal(
  opciones: OpcionesPostgresTemporal,
): Promise<InstanciaPostgresTemporal> {
  if (opciones.signal?.aborted) {
    throw new ErrorInterrupcion();
  }

  const usuario = opciones.usuario ?? `mesa_pos_${opciones.prefijo}`;
  const clave = opciones.clave ?? `mesa_pos_${opciones.prefijo}`;
  const puerto = opciones.puerto ?? (await reservarPuertoLoopback());
  const sufijo = randomBytes(4).toString("hex");
  const contenedor = `mesa-pos-${opciones.prefijo}-${process.pid}-${sufijo}`;
  const timeoutMs = opciones.timeoutMs ?? 30_000;

  const args = construirArgsDockerPostgres({
    contenedor,
    prefijo: opciones.prefijo,
    puerto,
    baseDatos: opciones.baseDatos,
    usuario,
    clave,
    imagen: opciones.imagen,
  });

  const arranque = await ejecutarDocker(args);
  if (arranque.codigo !== 0) {
    const detalle = arranque.stderr || arranque.stdout || "error desconocido";
    throw new Error(
      `No se pudo iniciar PostgreSQL 16 temporal en Docker (verifica que Docker esté activo): ${detalle}`,
    );
  }

  let detenido = false;
  const detener = async () => {
    if (detenido) return;
    detenido = true;
    await ejecutarDocker(["rm", "-f", contenedor]).catch(() => undefined);
  };

  try {
    const limite = Date.now() + timeoutMs;
    while (true) {
      if (opciones.signal?.aborted) {
        throw new ErrorInterrupcion();
      }

      const listo = await ejecutarDocker([
        "exec",
        contenedor,
        "pg_isready",
        "-h",
        "127.0.0.1",
        "-U",
        usuario,
        "-d",
        opciones.baseDatos,
      ]);
      if (listo.codigo === 0) {
        break;
      }

      const estado = await ejecutarDocker([
        "inspect",
        "-f",
        "{{.State.Running}}",
        contenedor,
      ]);
      if (estado.codigo !== 0 || estado.stdout !== "true") {
        const logs = await ejecutarDocker(["logs", "--tail", "30", contenedor]);
        const detalle = logs.stderr || logs.stdout || "el contenedor se detuvo";
        throw new Error(
          `PostgreSQL 16 temporal terminó antes de estar listo: ${detalle}`,
        );
      }

      if (Date.now() >= limite) {
        throw new Error(
          `PostgreSQL 16 temporal no respondió en ${Math.round(timeoutMs / 1000)} s.`,
        );
      }

      await esperarConAbort(200, opciones.signal);
    }

    const url = `postgresql://${encodeURIComponent(usuario)}:${encodeURIComponent(clave)}@127.0.0.1:${puerto}/${encodeURIComponent(opciones.baseDatos)}`;
    return {
      contenedor,
      puerto,
      baseDatos: opciones.baseDatos,
      usuario,
      clave,
      url,
      detener,
    };
  } catch (err) {
    await detener();
    throw err;
  }
}

export async function esperarHttpDisponible(
  url: string,
  opciones: {
    nombre: string;
    timeoutMs?: number;
    signal?: AbortSignal;
    proceso?: Subprocess;
  },
): Promise<void> {
  const timeoutMs = opciones.timeoutMs ?? 30_000;
  const limite = Date.now() + timeoutMs;

  while (true) {
    if (opciones.signal?.aborted) {
      throw new ErrorInterrupcion();
    }

    if (
      opciones.proceso &&
      (opciones.proceso.exitCode !== null ||
        opciones.proceso.signalCode !== null)
    ) {
      const detalle =
        opciones.proceso.signalCode !== null
          ? `señal ${opciones.proceso.signalCode}`
          : `código ${opciones.proceso.exitCode}`;
      throw new Error(
        `${opciones.nombre} terminó antes de estar disponible (${detalle}).`,
      );
    }

    const respuesta = await fetch(url, {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (respuesta?.ok) {
      return;
    }

    if (Date.now() >= limite) {
      throw new Error(
        `${opciones.nombre} no respondió en ${url} tras ${Math.round(timeoutMs / 1000)} s.`,
      );
    }

    await esperarConAbort(200, opciones.signal);
  }
}

export async function detenerProceso(
  proc: Subprocess,
  timeoutMs = 5000,
): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return;
  }
  try {
    proc.kill("SIGTERM");
  } catch {
    return;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const salioATiempo = await Promise.race([
    proc.exited.then(() => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    }),
  ]);
  if (timer) clearTimeout(timer);

  if (!salioATiempo && proc.exitCode === null && proc.signalCode === null) {
    try {
      proc.kill("SIGKILL");
    } catch {
      // Ya terminó
    }
    await proc.exited.catch(() => undefined);
  }
}

export type ComandoConPostgres = {
  cmd: string[];
  env: Record<string, string>;
  cwd?: string;
};

export async function ejecutarConPostgresTemporal(
  opcionesPg: Omit<OpcionesPostgresTemporal, "signal">,
  prepararComando: (
    pg: InstanciaPostgresTemporal,
  ) => Promise<ComandoConPostgres> | ComandoConPostgres,
): Promise<number> {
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
      ...opcionesPg,
      signal: controlador.signal,
    });

    const comando = await prepararComando(pg);
    if (controlador.signal.aborted) {
      return 130;
    }

    hijo = Bun.spawn(comando.cmd, {
      cwd: comando.cwd,
      env: comando.env,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    });

    const codigo = await hijo.exited;
    return interrumpido ? 130 : codigo;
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
