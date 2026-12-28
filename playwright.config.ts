import { defineConfig } from "@playwright/test";

const PUERTO_API = Number(process.env.E2E_PORT || 27301);
const BASE_URL = process.env.E2E_BASE_URL || `http://127.0.0.1:${PUERTO_API}`;
const DATABASE_URL =
  process.env.E2E_DATABASE_URL ||
  "postgresql://mesa_pos_e2e:mesa_pos_e2e@127.0.0.1:27432/mesa_pos_e2e_test";
const TZ_LOCAL = process.env.E2E_TZ_LOCAL || "America/Santiago";
const IMPRESORA_TOKEN =
  process.env.E2E_IMPRESORA_TOKEN || "e2e-impresora-token";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_BROWSER_PATH || undefined,
    },
  },
  webServer: {
    command:
      "bun run build:web && bun --no-env-file packages/database/src/migrate.ts && bun --no-env-file packages/database/src/seed.ts && bun --no-env-file apps/api/src/index.ts",
    url: `${BASE_URL}/api/salud`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      NODE_ENV: "development",
      HOST: "127.0.0.1",
      PORT: String(PUERTO_API),
      DATABASE_URL,
      TEST_DATABASE_URL: "",
      POSTGRES_DB: "",
      POSTGRES_USER: "",
      POSTGRES_PASSWORD: "",
      POSTGRES_PORT: "",
      PGHOST: "",
      PGPORT: "",
      PGDATABASE: "",
      PGUSER: "",
      PGPASSWORD: "",
      COOKIE_SECURE: "false",
      TRUST_PROXY: "false",
      ALLOWED_ORIGINS: "",
      PIN_PEPPER: "",
      TZ: TZ_LOCAL,
      TZ_LOCAL,
      IMPRESORA_TOKEN,
      IMPRESORA_PERMITIR_LOOPBACK: "true",
      SEED_IMPRESORA_HOST: "",
      SEED_IMPRESORA_PUERTO: "",
      SEED_IMPRESORA_PAPEL: "",
      WEB_DIST_DIR: "apps/web/dist",
      SEED_NOMBRE_RESTAURANTE: "Mesa POS E2E",
      SEED_ADMIN_USER: process.env.E2E_ADMIN_USER || "admin",
      SEED_ADMIN_NOMBRE: "",
      SEED_ADMIN_PASSWORD: process.env.E2E_ADMIN_PASSWORD || "admin1234",
      SEED_MESERO_NOMBRE: "",
      SEED_MESERO_PIN: process.env.E2E_MESERO_PIN || "1111",
    },
  },
});
