import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ErrorApi,
  esCodigoPg,
  esErrorUnicoPg,
} from "../src/compartido/errores";
import { formatearErrorHttp } from "../src/http/errores";

function listarTs(dir: string): string[] {
  const resultado: string[] = [];
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    const ruta = join(dir, entrada.name);
    if (entrada.isDirectory()) {
      resultado.push(...listarTs(ruta));
    } else if (entrada.name.endsWith(".ts")) {
      resultado.push(ruta);
    }
  }
  return resultado;
}

describe("Arquitectura modular de apps/api/src", () => {
  const apiSrc = join(import.meta.dir, "..", "src");

  test("ErrorApi compartido y helpers PostgreSQL se formatean correctamente a HTTP", () => {
    const err = new ErrorApi(409, "Conflicto de prueba", "CONFLICTO_TEST");
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("ErrorApi");

    const set1: { status?: number | string } = {};
    expect(formatearErrorHttp("UNKNOWN", err, set1)).toEqual({
      error: "Conflicto de prueba",
      codigo: "CONFLICTO_TEST",
    });
    expect(set1.status).toBe(409);

    const set2: { status?: number | string } = {};
    expect(
      formatearErrorHttp("UNKNOWN", new ErrorApi(404, "Sin datos"), set2),
    ).toEqual({
      error: "Sin datos",
    });
    expect(set2.status).toBe(404);

    const set3: { status?: number | string } = {};
    expect(formatearErrorHttp("VALIDATION", new Error("bad"), set3)).toEqual({
      error: "Datos inválidos",
      codigo: "DATOS_INVALIDOS",
    });
    expect(set3.status).toBe(400);

    const set4: { status?: number | string } = {};
    expect(
      formatearErrorHttp("UNKNOWN", { cause: { code: "22P02" } }, set4),
    ).toEqual({
      error: "Identificador inválido",
      codigo: "ID_INVALIDO",
    });
    expect(set4.status).toBe(400);

    expect(esCodigoPg({ code: "23505" }, "23505")).toBe(true);
    expect(esCodigoPg({ cause: { code: "23505" } }, "23505")).toBe(true);
    expect(esErrorUnicoPg({ code: "23505" })).toBe(true);
    expect(esErrorUnicoPg({ code: "22P02" })).toBe(false);
    expect(esErrorUnicoPg(null)).toBe(false);
  });

  test("agrupa rutas y dominios en modulos/{auth,salon,admin,impresion} y ubica compartido sin directorios legados", () => {
    for (const modulo of ["auth", "salon", "admin", "impresion"]) {
      expect(existsSync(join(apiSrc, "modulos", modulo, "index.ts"))).toBe(
        true,
      );
      expect(existsSync(join(apiSrc, "modulos", modulo, "rutas.ts"))).toBe(
        true,
      );
    }

    expect(existsSync(join(apiSrc, "compartido", "errores.ts"))).toBe(true);
    expect(existsSync(join(apiSrc, "compartido", "seguridad.ts"))).toBe(true);

    for (const legado of [
      "rutas",
      "auth",
      "salon",
      "admin",
      "impresion",
      join("http", "seguridad.ts"),
    ]) {
      expect(existsSync(join(apiSrc, legado))).toBe(false);
    }
  });

  test("compartido, http y los demás módulos no importan errores desde salon", () => {
    const gruposSinErrorSalon = [
      join(apiSrc, "compartido"),
      join(apiSrc, "http"),
      join(apiSrc, "modulos", "auth"),
      join(apiSrc, "modulos", "admin"),
      join(apiSrc, "modulos", "impresion"),
    ];

    for (const dir of gruposSinErrorSalon) {
      for (const archivo of listarTs(dir)) {
        const contenido = readFileSync(archivo, "utf8");
        expect(contenido).not.toMatch(/ErrorSalon/);
        expect(contenido).not.toMatch(/from\s+["'][^"']*salon/);
      }
    }

    const idempotencia = readFileSync(
      join(apiSrc, "modulos", "salon", "idempotencia.ts"),
      "utf8",
    );
    expect(idempotencia).not.toMatch(/class\s+ErrorSalon/);
    expect(idempotencia).toMatch(
      /from\s+["']\.\.\/\.\.\/compartido\/errores["']/,
    );
  });
});
