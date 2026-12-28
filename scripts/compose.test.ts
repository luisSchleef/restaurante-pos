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
  profiles?: string[];
  ports?: ComposePort[];
  volumes?: Array<{ source?: string; target?: string }>;
  environment?: Record<string, string | null>;
};

type ComposeConfig = {
  name?: string;
  services: Record<string, ComposeService>;
  volumes?: Record<string, unknown>;
};

function resolverComposeConfig(envFileContenido: string): ComposeConfig {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mesa-pos-compose-test-"));
  try {
    copyFileSync(
      path.join(RAIZ_REPO, "compose.yml"),
      path.join(dir, "compose.yml"),
    );
    writeFileSync(path.join(dir, ".env"), envFileContenido);
    const args = [
      "docker",
      "compose",
      "--profile",
      "impresion",
      "config",
      "--format",
      "json",
    ];

    const proc = Bun.spawnSync(args, {
      cwd: dir,
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: process.env.HOME ?? os.homedir(),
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

describe("Docker Compose de producción", () => {
  test("la API y el conector usan la misma imagen de la versión elegida", () => {
    const imagen = "ghcr.io/luisschleef/mesa-pos:v1.2.3";
    const { services } = resolverComposeConfig(`APP_IMAGE=${imagen}`);
    expect(services.app?.image).toBe(imagen);
    expect(services.impresion?.image).toBe(imagen);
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

    const cfg = resolverComposeConfig(envProd);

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
