import { describe, expect, test } from "bun:test";
import { type AddressInfo, createServer } from "node:net";
import { validarEntornoDbPruebas } from "../packages/database/src/test-db";
import { construirEntornoDev, resolverPuertosDev } from "./dev";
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

describe("Utilidades de entorno desechable y aislamiento", () => {
  test("construirArgsDockerPostgres configura contenedor tmpfs desechable en loopback", () => {
    const args = construirArgsDockerPostgres({
      contenedor: "mesa-pos-dev-1-abcd",
      prefijo: "dev",
      puerto: 54321,
      baseDatos: "mesa_pos_dev",
      usuario: "mesa_pos_dev",
      clave: "mesa_pos_dev",
    });

    expect(args).toContain("--rm");
    expect(args).toContain("--tmpfs");
    expect(args).toContain("/var/lib/postgresql/data:rw,noexec,nosuid");
    expect(args).toContain("127.0.0.1:54321:5432");
    expect(args).toContain(IMAGEN_POSTGRES_TEMPORAL);
    expect(args).not.toContain("-v");
    expect(args).not.toContain("mesa-pos-data");
  });

  test("construirEntornoDev neutraliza variables heredadas de producción, BD e impresora real", () => {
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
    expect(env.IMPRESORA_TOKEN).toBe("impresion_dev_token");
    expect(env.IMPRESORA_SOLO_LOOPBACK).toBe("true");
    expect(env.IMPRESORA_PERMITIR_LOOPBACK).toBe("");
    expect(env.COOKIE_SECURE).toBe("false");
    expect(env.TRUST_PROXY).toBe("false");
    expect(env.ALLOWED_ORIGINS).toBe("");
    expect(env.PIN_PEPPER).toBe("");
    expect(env.WEB_DIST_DIR).toBe("");
    expect(env.SEED_ADMIN_PASSWORD).toBe("");
    expect(env.SEED_MESERO_PIN).toBe("");
    expect(env.VITE_PORT).toBe("5173");
    expect(env.VITE_API_TARGET).toBe("http://127.0.0.1:3001");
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
      web: 5173,
      api: 3001,
      simuladorHttp: 9180,
      simuladorTcp: 9100,
    });

    expect(
      resolverPuertosDev({
        DEV_WEB_PORT: "15173",
        DEV_API_PORT: "13001",
        DEV_SIMULADOR_HTTP_PORT: "19180",
        DEV_SIMULADOR_TCP_PORT: "19100",
      }),
    ).toEqual({
      web: 15173,
      api: 13001,
      simuladorHttp: 19180,
      simuladorTcp: 19100,
    });

    expect(() => resolverPuertosDev({ DEV_API_PORT: "0" })).toThrow(
      /DEV_API_PORT/,
    );
    expect(() => resolverPuertosDev({ DEV_WEB_PORT: "70000" })).toThrow(
      /DEV_WEB_PORT/,
    );
    expect(() =>
      resolverPuertosDev({ DEV_API_PORT: "5173", DEV_WEB_PORT: "5173" }),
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
