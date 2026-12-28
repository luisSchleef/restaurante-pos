import type { QueryClient } from "@tanstack/react-query";
import type { MesaSalon, Producto } from "../../api/cliente";
import { normalizar } from "../../shared/lib/formato";

export function ordenarMesas(mesas: readonly MesaSalon[]): MesaSalon[] {
  const rango = (m: MesaSalon) =>
    m.estado === "por_entregar" ? 0 : m.estado === "por_cobrar" ? 1 : 2;
  return [...mesas].sort((a, b) => {
    const dr = rango(a) - rango(b);
    if (dr !== 0) return dr;
    if (a.estado === "por_entregar" && b.estado === "por_entregar") {
      const da = Date.parse(a.esperaDesde ?? "") || 0;
      const db = Date.parse(b.esperaDesde ?? "") || 0;
      if (da !== db) return da - db;
    }
    return a.numero - b.numero;
  });
}

export function resumenMesas(mesas: readonly MesaSalon[]) {
  let porEntregar = 0;
  let porCobrar = 0;
  let libres = 0;
  for (const m of mesas) {
    if (m.estado === "por_entregar") porEntregar += 1;
    else if (m.estado === "por_cobrar") porCobrar += 1;
    else libres += 1;
  }
  return { porEntregar, porCobrar, libres };
}

export function filtrarProductos(
  productos: readonly Producto[],
  busqueda: string,
): Producto[] {
  const q = normalizar(busqueda.trim());
  if (!q) return [...productos];
  return productos.filter((p) => normalizar(p.nombre).includes(q));
}

export function invalidarConsultasSalon(qc: QueryClient, incluirAdmin = false) {
  void qc.invalidateQueries({ queryKey: ["mesas"] });
  void qc.invalidateQueries({ queryKey: ["pendientes"] });
  void qc.invalidateQueries({ queryKey: ["cuenta"] });
  void qc.invalidateQueries({ queryKey: ["productos"] });
  if (incluirAdmin) {
    void qc.invalidateQueries({ queryKey: ["ventas"] });
    void qc.invalidateQueries({ queryKey: ["admin", "mesas"] });
  }
}
