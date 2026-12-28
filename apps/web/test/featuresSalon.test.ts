import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { ErrorApi } from "../src/api/cliente";
import {
  esRolAdministrador,
  invalidarSalonPorRol,
  manejarErrorNoAutorizado,
  SalonEscritorio,
  SalonMovil,
} from "../src/features/salon";

function crearCachePoblada() {
  const qc = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, retry: false } },
  });
  qc.setQueryData(["auth", "yo"], { usuario: { id: "u1", rol: "mesero" } });
  qc.setQueryData(["configuracion"], { nombreRestaurante: "Restaurante" });
  qc.setQueryData(["mesas"], { mesas: [] });
  qc.setQueryData(["pendientes"], { pedidos: [] });
  qc.setQueryData(["cuenta", "c1"], { cuenta: null });
  qc.setQueryData(["productos"], { productos: [] });
  qc.setQueryData(["ventas", "2026-12-23"], { total: 0, pagos: [] });
  qc.setQueryData(["admin", "mesas"], { mesas: [] });
  return qc;
}

describe("features/salon: caché por rol y manejo de autorización", () => {
  test("invalidarSalonPorRol como mesero invalida solo consultas de salón y no ventas ni admin", () => {
    const qc = crearCachePoblada();
    expect(esRolAdministrador("mesero")).toBe(false);

    invalidarSalonPorRol(qc, "mesero");

    expect(qc.getQueryState(["mesas"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["pendientes"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["cuenta", "c1"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["productos"])?.isInvalidated).toBe(true);

    expect(qc.getQueryState(["ventas", "2026-12-23"])?.isInvalidated).toBe(
      false,
    );
    expect(qc.getQueryState(["admin", "mesas"])?.isInvalidated).toBe(false);
    expect(qc.getQueryState(["auth", "yo"])?.isInvalidated).toBe(false);
    expect(qc.getQueryState(["configuracion"])?.isInvalidated).toBe(false);
  });

  test("invalidarSalonPorRol como administrador invalida salón, ventas y mesas de administración", () => {
    const qc = crearCachePoblada();
    expect(esRolAdministrador("administrador")).toBe(true);

    invalidarSalonPorRol(qc, "administrador");

    expect(qc.getQueryState(["mesas"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["pendientes"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["cuenta", "c1"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["productos"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["ventas", "2026-12-23"])?.isInvalidated).toBe(
      true,
    );
    expect(qc.getQueryState(["admin", "mesas"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["auth", "yo"])?.isInvalidated).toBe(false);
    expect(qc.getQueryState(["configuracion"])?.isInvalidated).toBe(false);
  });

  test("manejarErrorNoAutorizado cierra sesión solo en 401", () => {
    let salidas = 0;
    const alSalir = () => {
      salidas += 1;
    };

    expect(
      manejarErrorNoAutorizado(new ErrorApi(403, "Prohibido"), alSalir),
    ).toBe(false);
    expect(
      manejarErrorNoAutorizado(new ErrorApi(409, "Conflicto"), alSalir),
    ).toBe(false);
    expect(
      manejarErrorNoAutorizado(
        new ErrorApi(0, "Sin conexión", "SIN_CONEXION"),
        alSalir,
      ),
    ).toBe(false);
    expect(manejarErrorNoAutorizado(new Error("otro"), alSalir)).toBe(false);
    expect(salidas).toBe(0);

    expect(
      manejarErrorNoAutorizado(new ErrorApi(401, "Expirada"), alSalir),
    ).toBe(true);
    expect(salidas).toBe(1);
  });
});

function listarArchivosTs(dir: string): string[] {
  const resultado: string[] = [];
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    const ruta = join(dir, entrada.name);
    if (entrada.isDirectory()) {
      resultado.push(...listarArchivosTs(ruta));
    } else if (entrada.name.endsWith(".ts") || entrada.name.endsWith(".tsx")) {
      resultado.push(ruta);
    }
  }
  return resultado;
}

describe("features/salon: límites de módulos y estructura unificada", () => {
  const webSrc = join(import.meta.dir, "..", "src");

  test("features/salon exporta SalonMovil y SalonEscritorio", () => {
    expect(typeof SalonMovil).toBe("function");
    expect(typeof SalonEscritorio).toBe("function");
  });

  test("admin no depende de mesero ni mesero de admin", () => {
    const archivosAdmin = listarArchivosTs(join(webSrc, "features", "admin"));
    const archivosMesero = listarArchivosTs(join(webSrc, "features", "mesero"));

    for (const archivo of archivosAdmin) {
      const contenido = readFileSync(archivo, "utf8");
      expect(contenido).not.toMatch(/from\s+["'][^"']*\/mesero(?:\/|["'])/);
    }

    for (const archivo of archivosMesero) {
      const contenido = readFileSync(archivo, "utf8");
      expect(contenido).not.toMatch(/from\s+["'][^"']*\/admin(?:\/|["'])/);
    }
  });

  test("estructura por funcionalidad unificada bajo features, shared, api y assets", () => {
    expect(existsSync(join(webSrc, "components"))).toBe(false);
    expect(existsSync(join(webSrc, "admin"))).toBe(false);
    expect(existsSync(join(webSrc, "mesero"))).toBe(false);
    expect(existsSync(join(webSrc, "features", "admin", "AppAdmin.tsx"))).toBe(
      true,
    );
    expect(
      existsSync(join(webSrc, "features", "mesero", "AppMesero.tsx")),
    ).toBe(true);
    expect(existsSync(join(webSrc, "shared", "componentes", "index.ts"))).toBe(
      true,
    );
    expect(
      existsSync(
        join(webSrc, "features", "salon", "componentes", "TarjetaMesa.tsx"),
      ),
    ).toBe(true);
    expect(
      existsSync(
        join(webSrc, "features", "salon", "componentes", "TarjetaPedido.tsx"),
      ),
    ).toBe(true);
  });
});
