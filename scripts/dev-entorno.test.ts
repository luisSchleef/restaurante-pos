import { describe, expect, test } from "bun:test";
import { type AddressInfo, createServer } from "node:net";
import { validarEntornoDbPruebas } from "../packages/database/src/test-db";
import {
  comandoComposePostgresDev,
  comandoDbScript,
  configurarPostgresDev,
  construirEntornoMigrateDev,
  construirEntornoSeedDev,
  parsearPuertoPublicadoDbDev,
  PROYECTO_COMPOSE_DEV,
  reservarProyecto,
  validarDbDevActivaEnPuerto,
} from "./db-dev";
import {
  construirComandosDev,
  construirEntornoDev,
  decidirArranqueDbDev,
  resolverPuertosDev,
} from "./dev";
import {
  construirArgsDockerPostgres,
  IMAGEN_POSTGRES_TEMPORAL,
  reservarPuertoLoopback,
  verificarPuertoLibre,
} from "./postgres-temporal";
import { construirEntornoTest } from "./test";
import { construirEntornoE2e } from "./test-e2e";

const ENTORNO_PRODUCCION_CONTAMINADO: NodeJS.ProcessEnv = {
  PATH: "/usr/bin:/bin",
  HOME: "/home/tester",
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://prod:secreto@db.prod.local:5432/mesa_pos",
  TEST_DATABASE_URL: "postgresql://prod:secreto@db.prod.local:5432/prod_test",
  E2E_DATABASE_URL: "postgresql://prod:secreto@db.prod.local:5432/e2e_prod",
  POSTGRES_DB: "mesa_pos_test",
  POSTGRES_USER: "prod",
  POSTGRES_PASSWORD: "secreto",
  POSTGRES_PORT: "5433",
  WEB_PORT: "8080",
  API_PORT: "8081",
  PGHOST: "db.prod.local",
  PGPORT: "5432",
  PGDATABASE: "mesa_pos",
  PGUSER: "prod",
  PGPASSWORD: "secreto",
  IMPRESORA_TOKEN: "token-prod-real",
  PIN_PEPPER: "pepper-produccion-muy-secreto",
  COOKIE_SECURE: "true",
  TRUST_PROXY: "true",
  ALLOWED_ORIGINS: "https://mesa.ejemplo.com",
  WEB_DIST_DIR: "/app/apps/web/dist",
  SEED_ADMIN_PASSWORD: "clave-real-produccion",
  SEED_MESERO_PIN: "9876",
  SEED_IMPRESORA_HOST: "192.168.1.50",
  SEED_IMPRESORA_PUERTO: "9101",
  SEED_IMPRESORA_PAPEL: "58",
  COMPOSE_PROFILES: "impresion",
};

describe("Entornos de desarrollo y pruebas", () => {
  test("solo un proceso puede reservar el proyecto hasta que se cierre", async () => {
    const nombre = `mesa-test-${process.pid}`;
    const reserva = await reservarProyecto(nombre);
    try {
      await expect(reservarProyecto(nombre)).rejects.toThrow("ya está en uso");
    } finally {
      await new Promise<void>((resolve) => reserva.close(() => resolve()));
    }
    const siguiente = await reservarProyecto(nombre);
    siguiente.close();
  });

  test("construirArgsDockerPostgres configura contenedor tmpfs desechable en loopback", () => {
    const args = construirArgsDockerPostgres({
      contenedor: "mesa-pos-test-1-abcd",
      prefijo: "test",
      puerto: 54321,
      baseDatos: "mesa_pos_test",
      usuario: "mesa_pos_test",
      clave: "mesa_pos_test",
    });

    expect(args).toContain("--rm");
    expect(args).toContain("--tmpfs");
    expect(args).toContain("/var/lib/postgresql/data:rw,noexec,nosuid");
    expect(args).toContain("127.0.0.1:54321:5432");
    expect(args).toContain(IMAGEN_POSTGRES_TEMPORAL);
    expect(args).not.toContain("-v");
    expect(args).not.toContain("mesa-pos-data");
  });

  test("PostgreSQL de desarrollo usa las credenciales locales e ignora destinos externos", () => {
    const pg = configurarPostgresDev(5434, {
      ...ENTORNO_PRODUCCION_CONTAMINADO,
      COMPOSE_PROJECT_NAME: "mesa-pos",
      POSTGRES_USER: "local",
      POSTGRES_PASSWORD: "clave@local",
      POSTGRES_DB: "restaurante",
    });
    expect(pg.url).toBe(
      "postgresql://local:clave%40local@127.0.0.1:5434/restaurante",
    );
    expect(pg.env.POSTGRES_PORT).toBe("5434");
    expect(pg.env.COMPOSE_PROJECT_NAME).toBe("");
    expect(pg.env.POSTGRES_PASSWORD).toBe("clave@local");
    expect(pg.env.DATABASE_URL).toBe("");

    const pgPorDefecto = configurarPostgresDev(undefined, {
      ...ENTORNO_PRODUCCION_CONTAMINADO,
      POSTGRES_PORT: "",
      POSTGRES_DB: "",
      POSTGRES_USER: "",
      POSTGRES_PASSWORD: "",
    });
    expect(pgPorDefecto.puerto).toBe(5434);
    expect(pgPorDefecto.env.POSTGRES_PORT).toBe("5434");
    expect(pgPorDefecto.env.COMPOSE_PROJECT_NAME).toBe("");
  });

  test("comandos db-dev usan proyecto mesa-pos-dev sin borrar volúmenes y aíslan migración/seed", () => {
    for (const accion of ["up", "stop", "down", "port"] as const) {
      const cmd = comandoComposePostgresDev(accion);
      expect(cmd).toContain("-p");
      expect(cmd).toContain(PROYECTO_COMPOSE_DEV);
      expect(cmd).not.toContain("-v");
      expect(cmd).not.toContain("--volumes");
    }

    // db:migrate no debe depender de IMPRESORA_PAPEL ni SIMULADOR_TCP_PORT
    const envMigrate = construirEntornoMigrateDev(
      "postgresql://mesa_pos:mesa_pos_dev@127.0.0.1:5434/mesa_pos",
      {
        ...ENTORNO_PRODUCCION_CONTAMINADO,
        IMPRESORA_PAPEL: "invalido",
        SIMULADOR_TCP_PORT: "invalido",
      },
    );
    expect(envMigrate.NODE_ENV).toBe("development");
    expect(envMigrate.DATABASE_URL).toBe(
      "postgresql://mesa_pos:mesa_pos_dev@127.0.0.1:5434/mesa_pos",
    );
    expect(envMigrate.PGHOST).toBe("");
    expect(envMigrate.SEED_IMPRESORA_HOST).toBe("");

    const envSeed = construirEntornoSeedDev(
      "postgresql://mesa_pos:mesa_pos_dev@127.0.0.1:5434/mesa_pos",
      ENTORNO_PRODUCCION_CONTAMINADO,
    );
    expect(envSeed.NODE_ENV).toBe("development");
    expect(envSeed.SEED_IMPRESORA_HOST).toBe("127.0.0.1");
    expect(envSeed.SEED_IMPRESORA_PUERTO).toBe("9100");
    expect(envSeed.SEED_IMPRESORA_PAPEL).toBe("80");
    expect(comandoDbScript("migrate")).toContain("--no-orphans");
    expect(comandoDbScript("seed")).toContain("--no-orphans");
  });

  test("bun run --no-orphans cierra procesos descendientes al terminar el padre", async () => {
    const proc = Bun.spawn(
      [
        "bun",
        "--no-env-file",
        "run",
        "--no-orphans",
        "--silent",
        "--cwd",
        "apps/impresion",
        "start",
      ],
      {
        env: {
          ...process.env,
          API_URL: "http://127.0.0.1:1",
          IMPRESORA_TOKEN: "test-token",
          IMPRESORA_SOLO_LOOPBACK: "true",
        },
        stdout: "ignore",
        stderr: "ignore",
      },
    );
    await Bun.sleep(150);
    proc.kill("SIGTERM");
    await proc.exited;
    const hijos = Bun.spawnSync([
      "ps",
      "-o",
      "pid=",
      "--ppid",
      String(proc.pid),
    ]);
    expect(hijos.stdout.toString().trim()).toBe("");
  });

  test("guarda de puerto publicado impide mutar otro servidor y preserva db:up en dev", () => {
    expect(parsearPuertoPublicadoDbDev("127.0.0.1:5434\n")).toBe(5434);
    expect(parsearPuertoPublicadoDbDev("0.0.0.0:5434\n")).toBeNull();
    expect(parsearPuertoPublicadoDbDev("")).toBeNull();

    expect(() => validarDbDevActivaEnPuerto(null, 5434)).toThrow(
      /no está activo/,
    );
    expect(() => validarDbDevActivaEnPuerto(5434, 5433)).toThrow(
      /POSTGRES_PORT=5433/,
    );
    expect(() => validarDbDevActivaEnPuerto(5434, 5434)).not.toThrow();

    expect(decidirArranqueDbDev(null, 5434)).toBe("iniciar");
    expect(decidirArranqueDbDev(5434, 5434)).toBe("reusar");
    expect(() => decidirArranqueDbDev(5434, 5433)).toThrow(
      /POSTGRES_PORT=5433/,
    );
  });

  test("construirComandosDev usa scripts de workspaces, --no-orphans y ejecutable público", () => {
    const comandos = construirComandosDev(resolverPuertosDev({}), "80");
    const todos = Object.values(comandos).flat();
    expect(todos.some((arg) => arg.includes("node_modules"))).toBe(false);
    for (const cmd of Object.values(comandos)) {
      expect(cmd).toContain("--no-orphans");
    }
    expect(comandos.simulador).toContain("escpos-emulator");
    expect(comandos.simulador).toContain("127.0.0.1:9180");
    expect(comandos.api).toEqual([
      "bun",
      "--no-env-file",
      "run",
      "--no-orphans",
      "--silent",
      "--cwd",
      "apps/api",
      "dev",
    ]);
    expect(comandos.web).toEqual([
      "bun",
      "--no-env-file",
      "run",
      "--no-orphans",
      "--silent",
      "--cwd",
      "apps/web",
      "dev",
    ]);
    expect(comandos.impresion).toEqual([
      "bun",
      "--no-env-file",
      "run",
      "--no-orphans",
      "--silent",
      "--cwd",
      "apps/impresion",
      "start",
    ]);
  });

  test("construirEntornoDev aísla la red y la base local e ignora destinos externos", () => {
    const puertos = resolverPuertosDev({});
    const env = construirEntornoDev(
      "postgresql://mesa_pos_dev:mesa_pos_dev@127.0.0.1:45123/mesa_pos_dev",
      puertos,
      ENTORNO_PRODUCCION_CONTAMINADO,
    );

    expect(env.PATH).toBe("/usr/bin:/bin");
    expect(env.NODE_ENV).toBe("development");
    expect(env.DATABASE_URL).toBe(
      "postgresql://mesa_pos_dev:mesa_pos_dev@127.0.0.1:45123/mesa_pos_dev",
    );
    expect(env.TEST_DATABASE_URL).toBe("");
    expect(env.POSTGRES_DB).toBe("");
    expect(env.PGHOST).toBe("");
    expect(env.PGDATABASE).toBe("");
    expect(env.HOST).toBe("127.0.0.1");
    expect(env.PORT).toBe("3001");
    expect(env.SEED_IMPRESORA_HOST).toBe("127.0.0.1");
    expect(env.SEED_IMPRESORA_PUERTO).toBe("9100");
    expect(env.SEED_IMPRESORA_PAPEL).toBe("80");
    expect(env.IMPRESORA_TOKEN).toBe("token-prod-real");
    expect(env.IMPRESORA_SOLO_LOOPBACK).toBe("true");
    expect(env.IMPRESORA_PERMITIR_LOOPBACK).toBe("");
    expect(env.COOKIE_SECURE).toBe("false");
    expect(env.TRUST_PROXY).toBe("false");
    expect(env.ALLOWED_ORIGINS).toBe("");
    expect(env.PIN_PEPPER).toBe("pepper-produccion-muy-secreto");
    expect(env.WEB_DIST_DIR).toBe("");
    expect(env.SEED_ADMIN_PASSWORD).toBe("clave-real-produccion");
    expect(env.SEED_MESERO_PIN).toBe("9876");
    expect(env.WEB_PORT).toBe("5173");
    expect(env.API_PORT).toBe("3001");
  });

  test("desarrollo usa los ajustes del entorno sin heredar destinos de producción", () => {
    const env = construirEntornoDev(
      "postgresql://localhost/dev",
      resolverPuertosDev({}),
      {
        ...ENTORNO_PRODUCCION_CONTAMINADO,
        TZ_LOCAL: "UTC",
        IMPRESORA_PAPEL: "58",
        IMPRESORA_TOKEN: "token-local",
        IMPRESION_INTERVALO_MS: "800",
        PIN_PEPPER: "pepper-local",
        SEED_NOMBRE_RESTAURANTE: "Local",
        SEED_ADMIN_USER: "local",
        SEED_ADMIN_NOMBRE: "Administrador local",
        SEED_ADMIN_PASSWORD: "clave-local",
        SEED_MESERO_NOMBRE: "Mesero local",
        SEED_MESERO_PIN: "4321",
      },
    );
    expect(env).toMatchObject({
      TZ: "UTC",
      TZ_LOCAL: "UTC",
      SEED_IMPRESORA_PAPEL: "58",
      IMPRESORA_TOKEN: "token-local",
      IMPRESION_INTERVALO_MS: "800",
      PIN_PEPPER: "pepper-local",
      SEED_NOMBRE_RESTAURANTE: "Local",
      SEED_ADMIN_USER: "local",
      SEED_ADMIN_NOMBRE: "Administrador local",
      SEED_ADMIN_PASSWORD: "clave-local",
      SEED_MESERO_NOMBRE: "Mesero local",
      SEED_MESERO_PIN: "4321",
      SEED_IMPRESORA_HOST: "127.0.0.1",
      IMPRESORA_SOLO_LOOPBACK: "true",
      DATABASE_URL: "postgresql://localhost/dev",
    });
  });

  test("desarrollo rechaza anchos de papel incompatibles con la impresora", () => {
    expect(() =>
      construirEntornoDev(
        "postgresql://localhost/dev",
        resolverPuertosDev({}),
        {
          IMPRESORA_PAPEL: "72",
        },
      ),
    ).toThrow(/IMPRESORA_PAPEL/);
  });

  test("construirEntornoTest aísla pruebas unitarias/integración y cumple guardas de DB de pruebas", () => {
    const urlTemporal =
      "postgresql://mesa_pos_test:mesa_pos_test@127.0.0.1:45234/mesa_pos_test";
    const env = construirEntornoTest(
      urlTemporal,
      ENTORNO_PRODUCCION_CONTAMINADO,
    );

    expect(env.NODE_ENV).toBe("test");
    expect(env.TEST_DATABASE_URL).toBe(urlTemporal);
    expect(env.WEB_PORT).toBe("");
    expect(env.API_PORT).toBe("");
    expect(env.DATABASE_URL).toBe("");
    expect(env.POSTGRES_DB).toBe("");
    expect(env.PGHOST).toBe("");
    expect(env.SEED_IMPRESORA_HOST).toBe("");
    expect(env.SEED_IMPRESORA_PUERTO).toBe("");
    expect(env.SEED_IMPRESORA_PAPEL).toBe("");
    expect(env.IMPRESORA_TOKEN).toBe("");

    const validacion = validarEntornoDbPruebas(env);
    expect(validacion.baseDatos).toBe("mesa_pos_test");
    expect(validacion.url).toBe(urlTemporal);
  });

  test("construirEntornoE2e aísla E2E frente a variables heredadas", () => {
    const urlTemporal =
      "postgresql://mesa_pos_e2e:mesa_pos_e2e@127.0.0.1:45345/mesa_pos_e2e_test";
    const env = construirEntornoE2e(
      urlTemporal,
      38901,
      ENTORNO_PRODUCCION_CONTAMINADO,
    );

    expect(env.E2E_DATABASE_URL).toBe(urlTemporal);
    expect(env.E2E_PORT).toBe("38901");
    expect(env.E2E_BASE_URL).toBe("http://127.0.0.1:38901");
    expect(env.DATABASE_URL).toBe("");
    expect(env.TEST_DATABASE_URL).toBe("");
    expect(env.SEED_IMPRESORA_HOST).toBe("");
    expect(env.SEED_IMPRESORA_PUERTO).toBe("");
    expect(env.SEED_IMPRESORA_PAPEL).toBe("");
    expect(env.PGHOST).toBe("");
    expect(env.ALLOWED_ORIGINS).toBe("");
    expect(env.PIN_PEPPER).toBe("");
  });

  test("resolverPuertosDev valida rangos y rechaza puertos repetidos", () => {
    expect(resolverPuertosDev({})).toEqual({
      postgres: 5434,
      web: 5173,
      api: 3001,
      simuladorHttp: 9180,
      simuladorTcp: 9100,
    });

    expect(
      resolverPuertosDev({
        POSTGRES_PORT: "15432",
        WEB_PORT: "15173",
        API_PORT: "13001",
        SIMULADOR_HTTP_PORT: "19180",
        SIMULADOR_TCP_PORT: "19100",
      }),
    ).toEqual({
      postgres: 15432,
      web: 15173,
      api: 13001,
      simuladorHttp: 19180,
      simuladorTcp: 19100,
    });

    expect(() => resolverPuertosDev({ API_PORT: "0" })).toThrow(/API_PORT/);
    expect(() => resolverPuertosDev({ WEB_PORT: "70000" })).toThrow(/WEB_PORT/);
    expect(() =>
      resolverPuertosDev({ API_PORT: "5173", WEB_PORT: "5173" }),
    ).toThrow(/no pueden repetirse/);
  });

  test("verificarPuertoLibre detecta puertos ocupados en loopback", async () => {
    const puertoLibre = await reservarPuertoLoopback();
    await expect(
      verificarPuertoLibre(puertoLibre, "prueba"),
    ).resolves.toBeUndefined();

    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    try {
      await expect(verificarPuertoLibre(port, "API")).rejects.toThrow(
        /ya está en uso/,
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
