import { describe, expect, test } from "bun:test";
import type { MesaSalon, Producto } from "../src/api/cliente";
import {
  filtrarProductos,
  ordenarMesas,
  resumenMesas,
} from "../src/features/salon/salon";

function mesa(
  parcial: Partial<MesaSalon> & { mesaId: string; numero: number },
): MesaSalon {
  return {
    nombre: null,
    cuentaId: null,
    version: 0,
    estado: "libre",
    pendientes: 0,
    total: 0,
    abiertaEn: null,
    esperaDesde: null,
    ...parcial,
  };
}

describe("utilidades compartidas de salón", () => {
  test("ordena por prioridad (por_entregar más antigua -> por_cobrar -> libre) y luego por número", () => {
    const lista: MesaSalon[] = [
      mesa({ mesaId: "m4", numero: 4, estado: "libre" }),
      mesa({ mesaId: "m2", numero: 2, estado: "por_cobrar", total: 5000 }),
      mesa({
        mesaId: "m3",
        numero: 3,
        estado: "por_entregar",
        esperaDesde: "2026-12-23T12:10:00.000Z",
      }),
      mesa({
        mesaId: "m1",
        numero: 1,
        estado: "por_entregar",
        esperaDesde: "2026-12-23T12:05:00.000Z",
      }),
    ];

    expect(ordenarMesas(lista).map((m) => m.mesaId)).toEqual([
      "m1",
      "m3",
      "m2",
      "m4",
    ]);
    expect(resumenMesas(lista)).toEqual({
      porEntregar: 2,
      porCobrar: 1,
      libres: 1,
    });
  });

  test("filtra productos ignorando tildes y mayúsculas", () => {
    const productos: Producto[] = [
      { id: "p1", nombre: "Café espresso", precio: 2000, activo: true },
      { id: "p2", nombre: "Empanada de pino", precio: 2500, activo: true },
    ];
    expect(filtrarProductos(productos, "cafe").map((p) => p.id)).toEqual([
      "p1",
    ]);
    expect(filtrarProductos(productos, "").length).toBe(2);
  });
});
