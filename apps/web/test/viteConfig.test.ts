import { describe, expect, test } from "bun:test";
import path from "node:path";
import type { ConfigEnv, UserConfig } from "vite";
import viteConfig from "../vite.config";

const SRC_DIR = path.resolve(import.meta.dir, "..", "src");

function evaluarConfig(
  env: ConfigEnv,
  overrides: Record<"WEB_PORT" | "API_PORT", string | undefined>,
): UserConfig {
  const previoWeb = process.env.WEB_PORT;
  const previoApi = process.env.API_PORT;
  if (overrides.WEB_PORT === undefined) {
    delete process.env.WEB_PORT;
  } else {
    process.env.WEB_PORT = overrides.WEB_PORT;
  }
  if (overrides.API_PORT === undefined) {
    delete process.env.API_PORT;
  } else {
    process.env.API_PORT = overrides.API_PORT;
  }

  try {
    if (typeof viteConfig !== "function") {
      throw new Error("Se esperaba función de configuración Vite");
    }
    return viteConfig(env) as UserConfig;
  } finally {
    if (previoWeb === undefined) {
      delete process.env.WEB_PORT;
    } else {
      process.env.WEB_PORT = previoWeb;
    }
    if (previoApi === undefined) {
      delete process.env.API_PORT;
    } else {
      process.env.API_PORT = previoApi;
    }
  }
}

describe("vite.config.ts: comportamiento real en serve y build", () => {
  test("en serve aplica WEB_PORT y API_PORT con proxy loopback y alias @/", () => {
    const config = evaluarConfig(
      { command: "serve", mode: "development" },
      { WEB_PORT: "5190", API_PORT: "3020" },
    );

    expect(config.resolve?.alias).toEqual({ "@": SRC_DIR });
    expect(config.server).toEqual({
      host: "127.0.0.1",
      port: 5190,
      strictPort: true,
      proxy: {
        "/api": {
          target: "http://127.0.0.1:3020",
          changeOrigin: false,
        },
        "/ws": {
          target: "ws://127.0.0.1:3020",
          ws: true,
          changeOrigin: false,
        },
      },
    });
  });

  test("en serve usa valores predeterminados cuando WEB_PORT y API_PORT están vacíos", () => {
    const config = evaluarConfig(
      { command: "serve", mode: "development" },
      { WEB_PORT: "", API_PORT: "" },
    );

    expect(config.server?.port).toBe(5173);
    expect(config.server?.proxy).toEqual({
      "/api": {
        target: "http://127.0.0.1:3001",
        changeOrigin: false,
      },
      "/ws": {
        target: "ws://127.0.0.1:3001",
        ws: true,
        changeOrigin: false,
      },
    });
  });

  test("en serve rechaza puertos inválidos en WEB_PORT o API_PORT", () => {
    expect(() =>
      evaluarConfig(
        { command: "serve", mode: "development" },
        { WEB_PORT: "0", API_PORT: "3001" },
      ),
    ).toThrow(/WEB_PORT/);

    expect(() =>
      evaluarConfig(
        { command: "serve", mode: "development" },
        { WEB_PORT: "5173", API_PORT: "70000" },
      ),
    ).toThrow(/API_PORT/);

    expect(() =>
      evaluarConfig(
        { command: "serve", mode: "development" },
        { WEB_PORT: "abc", API_PORT: "3001" },
      ),
    ).toThrow(/WEB_PORT/);
  });

  test("en build ignora WEB_PORT y API_PORT inválidos y conserva el alias @/", () => {
    const config = evaluarConfig(
      { command: "build", mode: "production" },
      { WEB_PORT: "invalido", API_PORT: "99999" },
    );

    expect(config.resolve?.alias).toEqual({ "@": SRC_DIR });
    expect(config.server).toBeUndefined();
  });
});
