import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { MesaSalon, Producto } from "../../api/cliente";
import {
  cargarBorrador,
  generarClave,
  guardarBorrador,
  type BorradorMesa,
} from "../../shared/lib/borradores";

export type EstadoRonda = {
  origen: MesaSalon | null;
  borrador: BorradorMesa | null;
};

export type ControlEstadoRonda = {
  estado: EstadoRonda;
  setEstado: Dispatch<SetStateAction<EstadoRonda>>;
};

export const ESTADO_RONDA_VACIO: EstadoRonda = {
  origen: null,
  borrador: null,
};

export function mismaCuenta(origen: MesaSalon, actual: MesaSalon | null) {
  return (
    actual !== null &&
    origen.mesaId === actual.mesaId &&
    origen.cuentaId === actual.cuentaId &&
    origen.version === actual.version &&
    origen.total === actual.total &&
    origen.estado === actual.estado
  );
}

export function evaluarEstadoRonda(
  estado: EstadoRonda,
  mesa: MesaSalon | null,
  productos: readonly Producto[],
) {
  const { origen, borrador } = estado;
  const catalogo = new Map(
    productos.filter((p) => p.activo !== false).map((p) => [p.id, p]),
  );
  const lineasBorrador = Object.values(borrador?.lineas ?? {}).map((l) => {
    const producto = catalogo.get(l.productoId);
    return {
      ...l,
      nombre: l.nombre ?? producto?.nombre ?? "Producto retirado",
      precio: l.precio ?? producto?.precio ?? 0,
      disponible: Boolean(producto),
      modificado: Boolean(
        producto &&
          ((l.precio !== undefined && l.precio !== producto.precio) ||
            (l.nombre !== undefined && l.nombre !== producto.nombre)),
      ),
    };
  });
  const faltantes = lineasBorrador.filter((l) => !l.disponible);
  const cuentaCambio =
    !origen ||
    !mismaCuenta(origen, mesa) ||
    borrador?.cuentaId !== origen.cuentaId;
  const catalogoCambio = lineasBorrador.some((l) => l.modificado);
  const bloqueado = cuentaCambio || catalogoCambio || faltantes.length > 0;
  const totalBorrador = lineasBorrador.reduce(
    (s, l) => s + l.precio * l.cantidad,
    0,
  );
  return {
    catalogo,
    lineasBorrador,
    faltantes,
    cuentaCambio,
    catalogoCambio,
    bloqueado,
    totalBorrador,
  };
}

// La selección y el catálogo pueden actualizarse mientras se prepara la ronda.
// El pedido conserva la cuenta y los productos que vio el operador.
export function usePedido(
  usuarioId: string,
  mesa: MesaSalon | null,
  productos: Producto[],
  control?: ControlEstadoRonda,
) {
  const [estadoLocal, setEstadoLocal] =
    useState<EstadoRonda>(ESTADO_RONDA_VACIO);
  const estado = control ? control.estado : estadoLocal;
  const { origen, borrador } = estado;
  const setEstado = control ? control.setEstado : setEstadoLocal;

  const {
    catalogo,
    lineasBorrador,
    faltantes,
    cuentaCambio,
    catalogoCambio,
    bloqueado,
    totalBorrador,
  } = useMemo(
    () => evaluarEstadoRonda(estado, mesa, productos),
    [estado, mesa, productos],
  );

  function setBorrador(valor: SetStateAction<BorradorMesa | null>) {
    setEstado((prev) => ({
      ...prev,
      borrador: typeof valor === "function" ? valor(prev.borrador) : valor,
    }));
  }

  function iniciar(m: MesaSalon) {
    setEstado({
      origen: m,
      borrador: cargarBorrador(usuarioId, m.mesaId, m.cuentaId),
    });
  }

  function actualizar(lineas: BorradorMesa["lineas"], destino = origen) {
    if (!destino) return;
    const nuevo = { clave: generarClave(), cuentaId: destino.cuentaId, lineas };
    setEstado((prev) => ({ ...prev, origen: destino, borrador: nuevo }));
    guardarBorrador(usuarioId, destino.mesaId, nuevo);
  }

  function cambiarCantidad(productoId: string, delta: number) {
    if (!borrador) return;
    const lineas = { ...borrador.lineas };
    const producto = catalogo.get(productoId);
    const anterior = lineas[productoId];
    const cantidad = (anterior?.cantidad ?? 0) + delta;
    if (cantidad < 1) delete lineas[productoId];
    else if (producto)
      lineas[productoId] = {
        productoId,
        cantidad,
        nota: anterior?.nota ?? "",
        nombre: anterior?.nombre ?? producto.nombre,
        precio: anterior?.precio ?? producto.precio,
      };
    actualizar(lineas);
  }

  function cambiarNota(productoId: string, nota: string) {
    const linea = borrador?.lineas[productoId];
    if (!linea || !borrador) return;
    actualizar({ ...borrador.lineas, [productoId]: { ...linea, nota } });
  }

  function revisarCambios() {
    if (
      !mesa ||
      mesa.mesaId !== origen?.mesaId ||
      !borrador ||
      faltantes.length
    )
      return;
    const lineas = { ...borrador.lineas };
    for (const linea of Object.values(lineas)) {
      const p = catalogo.get(linea.productoId);
      if (p) lineas[p.id] = { ...linea, nombre: p.nombre, precio: p.precio };
    }
    actualizar(lineas, mesa);
  }

  return {
    iniciar,
    origen,
    borrador,
    setBorrador,
    cambiarNota,
    cambiarCantidad,
    lineasBorrador,
    totalBorrador,
    faltantes,
    cuentaCambio,
    catalogoCambio,
    bloqueado,
    revisarCambios,
  };
}
