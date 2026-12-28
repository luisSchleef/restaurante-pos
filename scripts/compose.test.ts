import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const RAIZ_REPO = path.resolve(import.meta.dir, "..");

type ComposePort = {
  host_ip?: string;
  published?: string | number;
  target?: number;
};

type ComposeService = {
  image?: string;
  build?: { target?: string };
  pull_policy?: string;
  restart?: string;
  network_mode?: string;
  networks?: Record<string, unknown>;
  profiles?: string[];
  ports?: ComposePort[];
  tmpfs?: string[];
  volumes?: Array<{ source?: string; target?: string }>;
  environment?: Record<string, string | null>;
};

type ComposeNetwork = {
  name?: string;
};

type ComposeConfig = {
  name?: string;
  services: Record<string, ComposeService>;
  networks?: Record<string, ComposeNetwork>;
  volumes?: Record<string, unknown>;
};

function resolverComposeConfig(opciones: {
  archivo: "compose.yml" | "compose.demo.yml";
  complemento?: "compose.demo.build.yml";
  envFileContenido?: string;
  envExtra?: Record<string, string>;
  perfiles?: string[];
}): ComposeConfig {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mesa-pos-compose-test-"));
  try {
    const args = ["docker", "compose"];
    for (const archivo of [opciones.archivo, opciones.complemento]) {
      if (!archivo) continue;
      copyFileSync(path.join(RAIZ_REPO, archivo), path.join(dir, archivo));
      args.push("-f", archivo);
    }
    if (opciones.envFileContenido !== undefined) {
      writeFileSync(path.join(dir, ".env"), opciones.envFileContenido, "utf8");
    }

    for (const perfil of opciones.perfiles ?? []) {
      args.push("--profile", perfil);
    }
    args.push("config", "--format", "json");

    const proc = Bun.spawnSync(args, {
      cwd: dir,
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: process.env.HOME ?? os.homedir(),
        ...(opciones.envExtra ?? {}),
      },
      stdout: "pipe",
      stderr: "pipe",
    });

    if (proc.exitCode !== 0) {
      throw new Error(
        `docker compose config falló (${proc.exitCode}): ${proc.stderr.toString()}`,
      );
    }

    return JSON.parse(proc.stdout.toString()) as ComposeConfig;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("Configuración Docker Compose (demo y producción)", () => {
  test("compose.demo.yml arranca aislado en loopback, con tmpfs y sin exponer PostgreSQL ni TCP 9100", () => {
    const cfg = resolverComposeConfig({ archivo: "compose.demo.yml" });

    expect(cfg.name).toBe("mesa-pos-demo");
    expect(cfg.volumes ?? {}).toEqual({});
    expect(Object.keys(cfg.networks ?? {})).toEqual(["demo"]);
    expect(cfg.networks?.demo?.name).toBe("mesa-pos-demo_demo");
    expect(Object.keys(cfg.services).sort()).toEqual([
      "demo-app",
      "demo-db",
      "demo-impresion",
      "demo-simulador",
    ]);

    const db = cfg.services["demo-db"]!;
    expect(db.ports ?? []).toEqual([]);
    expect(db.volumes ?? []).toEqual([]);
    expect(db.tmpfs).toContain("/var/lib/postgresql/data");
    expect(db.restart).toBe("no");
    expect(Object.keys(db.networks ?? {})).toEqual(["demo"]);

    const app = cfg.services["demo-app"]!;
    expect(app.image).toBe("ghcr.io/luisschleef/mesa-pos:latest");
    expect(app.build).toBeUndefined();
    expect(Object.keys(app.networks ?? {})).toEqual(["demo"]);
    expect(app.ports).toEqual([
      expect.objectContaining({
        host_ip: "127.0.0.1",
        published: "8096",
        target: 3001,
      }),
    ]);
    expect(app.environment?.NODE_ENV).toBe("development");
    expect(app.environment?.COOKIE_SECURE).toBe("false");
    expect(app.environment?.TRUST_PROXY).toBe("false");
    expect(app.environment?.IMPRESORA_SOLO_LOOPBACK).toBe("true");
    expect(app.environment?.SEED_ADMIN_USER).toBe("admin");
    expect(app.environment?.SEED_ADMIN_PASSWORD).toBe("admin1234");
    expect(app.environment?.SEED_MESERO_PIN).toBe("1111");
    expect(app.environment?.SEED_IMPRESORA_HOST).toBe("127.0.0.1");
    expect(app.environment?.SEED_IMPRESORA_PUERTO).toBe("9100");
    expect(app.environment?.SEED_IMPRESORA_PAPEL).toBe("80");

    const simulador = cfg.services["demo-simulador"]!;
    expect(simulador.image).toBe(
      "ghcr.io/luisschleef/mesa-pos-simulador:latest",
    );
    expect(simulador.build).toBeUndefined();
    expect(Object.keys(simulador.networks ?? {})).toEqual(["demo"]);
    expect(simulador.ports).toEqual([
      expect.objectContaining({
        host_ip: "127.0.0.1",
        published: "9180",
        target: 9180,
      }),
    ]);
    expect(simulador.tmpfs?.some((t) => t.startsWith("/tmp/simulador"))).toBe(
      true,
    );

    const impresion = cfg.services["demo-impresion"]!;
    expect(impresion.image).toBe(app.image);
    expect(impresion.build).toBeUndefined();
    expect(impresion.network_mode).toBe("service:demo-simulador");
    expect(impresion.ports ?? []).toEqual([]);
    expect(impresion.environment?.IMPRESORA_SOLO_LOOPBACK).toBe("true");
    expect(impresion.environment?.IMPRESORA_HOST).toBeUndefined();
    expect(impresion.environment?.IMPRESORA_PORT).toBeUndefined();
    expect(impresion.environment?.IMPRESORA_PAPEL).toBeUndefined();
    expect(impresion.environment?.API_URL).toBe("http://demo-app:3001");
  });

  test("la compilación local comparte la imagen de la API sin reemplazar las de GHCR", () => {
    const { services } = resolverComposeConfig({
      archivo: "compose.demo.yml",
      complemento: "compose.demo.build.yml",
    });
    expect(services["demo-app"]?.image).toBe("mesa-pos-demo:local");
    expect(services["demo-app"]?.build?.target).toBe("runtime");
    expect(services["demo-simulador"]?.image).toBe(
      "mesa-pos-demo-simulador:local",
    );
    expect(services["demo-simulador"]?.build).toBeDefined();
    expect(services["demo-impresion"]?.image).toBe(services["demo-app"]?.image);
    expect(services["demo-impresion"]?.build).toBeUndefined();
    expect(services["demo-impresion"]?.pull_policy).toBe("never");
  });

  test("una release usa la misma imagen para la API y el conector en ambos entornos", () => {
    const app = "ghcr.io/luisschleef/mesa-pos:v1.2.3";
    const simulador = "ghcr.io/luisschleef/mesa-pos-simulador:v1.2.3";
    const demo = resolverComposeConfig({
      archivo: "compose.demo.yml",
      envExtra: { DEMO_APP_IMAGE: app, DEMO_SIMULADOR_IMAGE: simulador },
    });
    expect(demo.services["demo-app"]?.image).toBe(app);
    expect(demo.services["demo-impresion"]?.image).toBe(app);
    expect(demo.services["demo-simulador"]?.image).toBe(simulador);

    const produccion = resolverComposeConfig({
      archivo: "compose.yml",
      envExtra: { APP_IMAGE: app },
      perfiles: ["impresion"],
    });
    expect(produccion.services.app?.image).toBe(app);
    expect(produccion.services.impresion?.image).toBe(app);
  });

  test("compose.demo.yml ignora secretos, destinos y parámetros de un .env de producción previo", () => {
    const envProduccion = [
      "APP_IMAGE=ghcr.io/luisschleef/mesa-pos:prod",
      "POSTGRES_DB=prod_db",
      "POSTGRES_USER=prod_user",
      "POSTGRES_PASSWORD=clave_prod_super_secreta",
      "POSTGRES_PORT=15433",
      "IMPRESORA_TOKEN=token_prod_real",
      "PIN_PEPPER=pepper_prod_muy_secreto_12345",
      "BIND_HOST=0.0.0.0",
      "HOST_PORT=18096",
      "ALLOWED_ORIGINS=https://mesa.produccion.cl",
      "TRUST_PROXY=true",
      "SEED_ADMIN_PASSWORD=clave_admin_real",
      "SEED_MESERO_PIN=9876",
      "SEED_IMPRESORA_HOST=192.168.1.50",
      "SEED_IMPRESORA_PUERTO=9101",
      "COMPOSE_PROFILES=impresion",
    ].join("\n");

    const cfg = resolverComposeConfig({
      archivo: "compose.demo.yml",
      envFileContenido: envProduccion,
    });

    const serializado = JSON.stringify(cfg);
    expect(serializado).not.toContain("mesa-pos:prod");
    expect(serializado).not.toContain("clave_prod_super_secreta");
    expect(serializado).not.toContain("token_prod_real");
    expect(serializado).not.toContain("pepper_prod_muy_secreto_12345");
    expect(serializado).not.toContain("mesa.produccion.cl");
    expect(serializado).not.toContain("clave_admin_real");
    expect(serializado).not.toContain("9876");
    expect(serializado).not.toContain("192.168.1.50");
    expect(serializado).not.toContain("mesa-pos-data");

    expect(cfg.name).toBe("mesa-pos-demo");
    expect(cfg.services["demo-app"]?.ports?.[0]?.host_ip).toBe("127.0.0.1");
    expect(cfg.services["demo-app"]?.ports?.[0]?.published).toBe("8096");
    expect(cfg.services["demo-app"]?.environment?.SEED_IMPRESORA_HOST).toBe(
      "127.0.0.1",
    );
  });

  test("compose.demo.yml usa una red lógica distinta de default incluso si .env fija COMPOSE_PROJECT_NAME=mesa-pos", () => {
    const cfg = resolverComposeConfig({
      archivo: "compose.demo.yml",
      envFileContenido: [
        "COMPOSE_PROJECT_NAME=mesa-pos",
        "POSTGRES_PASSWORD=clave_prod_super_secreta",
        "SEED_IMPRESORA_HOST=192.168.1.50",
      ].join("\n"),
    });

    expect(cfg.name).toBe("mesa-pos");
    expect(Object.keys(cfg.networks ?? {})).toEqual(["demo"]);
    expect(cfg.networks?.demo?.name).toBe("mesa-pos_demo");
    expect(cfg.networks?.demo?.name).not.toBe("mesa-pos_default");
    expect(cfg.networks).not.toHaveProperty("default");

    for (const nombre of ["demo-db", "demo-app", "demo-simulador"]) {
      expect(Object.keys(cfg.services[nombre]?.networks ?? {})).toEqual([
        "demo",
      ]);
    }
    expect(cfg.services["demo-impresion"]?.network_mode).toBe(
      "service:demo-simulador",
    );
    expect(cfg.services["demo-impresion"]?.networks).toBeUndefined();
    expect(cfg.volumes ?? {}).toEqual({});
  });

  test("compose.demo.yml admite acceso LAN explícito solo en web y visor mediante DEMO_BIND_HOST", () => {
    const cfg = resolverComposeConfig({
      archivo: "compose.demo.yml",
      envExtra: {
        DEMO_BIND_HOST: "0.0.0.0",
        DEMO_PORT: "18096",
        DEMO_SIMULADOR_PORT: "19180",
        DEMO_ALLOWED_ORIGINS: "http://homelab.local:18096",
      },
    });

    expect(cfg.services["demo-app"]?.ports).toEqual([
      expect.objectContaining({
        host_ip: "0.0.0.0",
        published: "18096",
        target: 3001,
      }),
    ]);
    expect(cfg.services["demo-app"]?.environment?.ALLOWED_ORIGINS).toBe(
      "http://homelab.local:18096",
    );
    expect(cfg.services["demo-simulador"]?.ports).toEqual([
      expect.objectContaining({
        host_ip: "0.0.0.0",
        published: "19180",
        target: 9180,
      }),
    ]);
    expect(cfg.services["demo-db"]?.ports ?? []).toEqual([]);
    expect(cfg.services["demo-impresion"]?.ports ?? []).toEqual([]);
  });

  test("compose.yml conserva proyecto, volumen persistente y perfil de impresión sin variables legacy", () => {
    const envProd = [
      "POSTGRES_PASSWORD=clave_hex_segura",
      "IMPRESORA_TOKEN=token_hex_seguro",
      "PIN_PEPPER=pepper_hex_seguro_1234",
      "ALLOWED_ORIGINS=https://mesa.ejemplo.com",
      "SEED_ADMIN_PASSWORD=admin_prod_seguro",
      "SEED_MESERO_PIN=4821",
    ].join("\n");

    const cfg = resolverComposeConfig({
      archivo: "compose.yml",
      envFileContenido: envProd,
      perfiles: ["impresion"],
    });

    expect(cfg.name).toBe("mesa-pos");
    expect(cfg.volumes).toHaveProperty("mesa-pos-data");
    expect(Object.keys(cfg.services).sort()).toEqual([
      "app",
      "db",
      "impresion",
    ]);

    expect(cfg.services.db?.ports).toEqual([
      expect.objectContaining({
        host_ip: "127.0.0.1",
        published: "5433",
        target: 5432,
      }),
    ]);
    expect(cfg.services.db?.volumes).toEqual([
      expect.objectContaining({
        source: "mesa-pos-data",
        target: "/var/lib/postgresql/data",
      }),
    ]);
    expect(cfg.services.app?.image).toBe("mesa-pos:latest");
    expect(cfg.services.app?.ports).toEqual([
      expect.objectContaining({
        host_ip: "127.0.0.1",
        published: "8096",
        target: 3001,
      }),
    ]);
    expect(cfg.services.app?.environment?.COOKIE_SECURE).toBeUndefined();
    expect(cfg.services.impresion?.profiles).toContain("impresion");
    expect(cfg.services.impresion?.environment?.API_URL).toBe(
      "http://app:3001",
    );
    expect(cfg.services.impresion?.environment?.IMPRESORA_HOST).toBeUndefined();
    expect(cfg.services.impresion?.environment?.IMPRESORA_PORT).toBeUndefined();
    expect(
      cfg.services.impresion?.environment?.IMPRESORA_PAPEL,
    ).toBeUndefined();
  });
});
