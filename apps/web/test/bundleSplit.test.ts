import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { theme } from "../src/theme";

const SRC_DIR = path.join(import.meta.dir, "..", "src");

describe("división del bundle inicial y configuración de tema", () => {
  test("theme conserva defaultProps y styles sin importar componentes Mantine en runtime", async () => {
    expect(theme.components?.Button?.defaultProps).toEqual({ size: "md" });
    expect(theme.components?.ActionIcon?.defaultProps).toEqual({ size: 48 });
    expect(theme.components?.TextInput?.defaultProps).toEqual({ size: "md" });
    expect(theme.components?.PasswordInput?.defaultProps).toEqual({
      size: "md",
    });
    expect(theme.components?.Badge?.defaultProps).toEqual({
      tt: "none",
      size: "lg",
    });
    expect(theme.components?.Modal?.defaultProps).toMatchObject({
      centered: true,
      radius: "lg",
      padding: "lg",
      size: "sm",
    });

    const fuente = await readFile(path.join(SRC_DIR, "theme.ts"), "utf8");
    const bloqueImport = fuente.match(
      /import\s*\{([\s\S]*?)\}\s*from\s*["']@mantine\/core["']/,
    );
    expect(bloqueImport).not.toBeNull();
    const especs = (bloqueImport?.[1] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const importsRuntime = especs.filter((s) => !s.startsWith("type "));
    expect(importsRuntime).toEqual(["createTheme"]);
  });

  test("App y pantallas de login evitan el barrel shared/componentes para no arrastrar Modal ni EstadoCarga", async () => {
    const rutas = [
      path.join(SRC_DIR, "App.tsx"),
      path.join(SRC_DIR, "features", "admin", "LoginAdmin.tsx"),
      path.join(SRC_DIR, "features", "mesero", "LoginMesero.tsx"),
    ];

    for (const ruta of rutas) {
      const fuente = await readFile(ruta, "utf8");
      expect(fuente).not.toMatch(
        /from\s*["'](?:\.\.?|@)\/shared\/componentes["']/,
      );
    }
  });

  test("build:web fuerza NODE_ENV=production sin subir chunkSizeWarningLimit", async () => {
    const pkg = JSON.parse(
      await readFile(path.join(import.meta.dir, "..", "package.json"), "utf8"),
    ) as { scripts?: { build?: string } };
    expect(pkg.scripts?.build).toContain("NODE_ENV=production vite build");

    const viteCfg = await readFile(
      path.join(import.meta.dir, "..", "vite.config.ts"),
      "utf8",
    );
    expect(viteCfg).not.toContain("chunkSizeWarningLimit");
  });
});
