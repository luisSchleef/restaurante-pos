import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as contratos from "@mesa-pos/contracts";
import {
  esEventoTiempoReal,
  esMedioPago,
  LIMITES_CONTRATO,
  parsearRespuestaErrorApi,
  validarDestinoImpresion,
  validarHostImpresion,
} from "@mesa-pos/contracts";

function listarTs(dir: string): string[] {
  const resultado: string[] = [];
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    const ruta = join(dir, entrada.name);
    if (entrada.isDirectory()) {
      resultado.push(...listarTs(ruta));
    } else if (entrada.name.endsWith(".ts") || entrada.name.endsWith(".tsx")) {
      resultado.push(ruta);
    }
  }
  return resultado;
}

describe("@mesa-pos/contracts: aislamiento, JSON y helpers runtime", () => {
  const raiz = join(import.meta.dir, "..", "..", "..");
  const contractsDir = join(raiz, "packages", "contracts");
  const webSrcDir = join(raiz, "apps", "web", "src");

  test("packages/contracts no declara dependencias de servidor ni de base de datos", () => {
    const pkg = JSON.parse(
      readFileSync(join(contractsDir, "package.json"), "utf8"),
    ) as {
      name: string;
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };

    expect(pkg.name).toBe("@mesa-pos/contracts");
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
    expect(Object.keys(pkg.peerDependencies ?? {})).toEqual([]);
  });

  test("packages/contracts no importa módulos de servidor, DB ni expone Date sin serializar", () => {
    const archivos = listarTs(join(contractsDir, "src"));
    expect(archivos.length).toBeGreaterThanOrEqual(7);

    for (const archivo of archivos) {
      const contenido = readFileSync(archivo, "utf8");
      expect(contenido).not.toMatch(
        /from\s+["'](?:@mesa-pos\/database|drizzle-orm|elysia|pg|bun|node:)/,
      );
      expect(contenido).not.toMatch(/\bDate\b/);
    }
  });

  test("apps/web no importa dependencias de servidor ni modelos de @mesa-pos/database", () => {
    const archivosWeb = listarTs(webSrcDir);
    expect(archivosWeb.length).toBeGreaterThan(0);

    for (const archivo of archivosWeb) {
      const contenido = readFileSync(archivo, "utf8");
      expect(contenido).not.toMatch(
        /from\s+["'](?:@mesa-pos\/database|drizzle-orm|elysia|pg)/,
      );
      expect(contenido).not.toMatch(/from\s+["'][^"']*apps\/api/);
    }
  });

  test("helpers runtime validan enums activos y respuestas de error JSON", () => {
    expect(esMedioPago("efectivo")).toBe(true);
    expect(esMedioPago("debito")).toBe(true);
    expect(esMedioPago("transferencia")).toBe(true);
    expect(esMedioPago("credito")).toBe(false);

    expect(esEventoTiempoReal("salon")).toBe(true);
    expect(esEventoTiempoReal("catalogo")).toBe(true);
    expect(esEventoTiempoReal("ventas")).toBe(true);
    expect(esEventoTiempoReal("configuracion")).toBe(true);
    expect(esEventoTiempoReal("impresion")).toBe(true);
    expect(esEventoTiempoReal("otro")).toBe(false);

    expect(validarHostImpresion("192.168.1.50", "lan")).toEqual({
      ok: true,
      host: "192.168.1.50",
    });
    expect(validarHostImpresion("10.0.0.25", "lan").ok).toBe(true);
    expect(validarHostImpresion("172.16.5.10", "lan").ok).toBe(true);
    expect(validarHostImpresion("172.31.255.1", "lan").ok).toBe(true);
    expect(validarHostImpresion("172.32.0.1", "lan").ok).toBe(false);
    expect(validarHostImpresion("127.0.0.1", "lan").ok).toBe(false);
    expect(validarHostImpresion("169.254.169.254", "lan").ok).toBe(false);
    expect(validarHostImpresion("8.8.8.8", "lan").ok).toBe(false);
    expect(validarHostImpresion("192.168.01.50", "lan").ok).toBe(false);
    expect(validarHostImpresion("impresora.local", "lan").ok).toBe(false);
    expect(validarHostImpresion("127.0.0.1", "solo_loopback").ok).toBe(true);
    expect(validarHostImpresion("192.168.1.50", "solo_loopback").ok).toBe(
      false,
    );
    expect(validarDestinoImpresion("192.168.1.50", 9100, "lan")).toEqual({
      ok: true,
      host: "192.168.1.50",
      puerto: 9100,
    });
    expect(validarDestinoImpresion("192.168.1.50", 0, "lan").ok).toBe(false);

    expect(
      parsearRespuestaErrorApi({ error: "No autorizado", codigo: "NO_AUTH" }),
    ).toEqual({ error: "No autorizado", codigo: "NO_AUTH" });
    expect(parsearRespuestaErrorApi({ error: "Fallo" })).toEqual({
      error: "Fallo",
    });
    expect(parsearRespuestaErrorApi({ codigo: "SIN_MENSAJE" })).toBeNull();
    expect(parsearRespuestaErrorApi(null)).toBeNull();

    expect(LIMITES_CONTRATO.pinLongitud).toBe(4);
    expect(LIMITES_CONTRATO.claveAdminMin).toBe(8);
    expect(LIMITES_CONTRATO.claveAdminMax).toBe(128);
    expect("esRolUsuario" in contratos).toBe(false);
    expect("esEstadoComanda" in contratos).toBe(false);
    expect("esResultadoReporteComanda" in contratos).toBe(false);
  });
});
