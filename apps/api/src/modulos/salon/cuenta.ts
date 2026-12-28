import {
  esMedioPago,
  LIMITES_CONTRATO,
  type CantidadAnulada,
  type EstadoResolucionPedido,
  type FechaIso,
  type MedioPago,
  type ResumenCuenta,
  type RolUsuario,
} from "@mesa-pos/contracts";

export type Actor = Readonly<{ id: string; rol: RolUsuario }>;
export type Producto = Readonly<{ nombre: string; precio: number }>;
export type Seleccion = Readonly<{
  productoId: string;
  cantidad: number;
  nota?: string;
}>;

export const CODIGOS_ERROR_CUENTA = [
  "IMPORTE_FUERA_DE_RANGO",
  "VERSION_DESACTUALIZADA",
  "CUENTA_CERRADA",
  "COBRO_NO_PERMITIDO",
  "MEDIO_INVALIDO",
  "PEDIDO_INVALIDO",
  "LINEA_INVALIDA",
  "SIN_PERMISO_ANULAR",
  "PEDIDO_NO_PENDIENTE",
  "SELECCION_ANULACION_INVALIDA",
  "CANTIDAD_ANULAR_INVALIDA",
  "LINEA_NO_PERTENECE_PEDIDO",
] as const;

export type CodigoErrorCuenta = (typeof CODIGOS_ERROR_CUENTA)[number];

export class ErrorCuenta extends Error {
  constructor(
    readonly codigo: CodigoErrorCuenta,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = "ErrorCuenta";
  }
}
type Registro = Readonly<{ autor: string; fecha: FechaIso }>;
type Pedido = Readonly<{
  id: string;
  numero?: number;
  enviado: Registro;
  lineas: readonly (Seleccion & Producto & { lineaId?: string })[];
  resolucion?: Registro & { tipo: EstadoResolucionPedido };
}>;
export type Cuenta = Readonly<{
  id: string;
  mesa: number;
  version: number;
  pedidos: readonly Pedido[];
  pago?: Registro & {
    medio: MedioPago;
    importe: number;
  };
}>;

export function resumen(cuenta: Cuenta): ResumenCuenta {
  let total = 0;
  let pendientes = 0;
  for (const pedido of cuenta.pedidos) {
    if (pedido.resolucion?.tipo === "anulado") continue;
    if (!pedido.resolucion) pendientes++;
    for (const linea of pedido.lineas) total += linea.cantidad * linea.precio;
  }
  if (!Number.isSafeInteger(total) || total > LIMITES_CONTRATO.importeMax)
    throw new ErrorCuenta("IMPORTE_FUERA_DE_RANGO", "Importe fuera de rango");
  const estado =
    cuenta.pago || total === 0
      ? "libre"
      : pendientes
        ? "por_entregar"
        : "por_cobrar";
  return { estado, pendientes, total };
}

export type Accion =
  | { tipo: "enviar"; pedidoId: string; lineas: readonly Seleccion[] }
  | {
      tipo: "entregar" | "anular";
      pedidoId: string;
      lineas?: CantidadAnulada[];
    }
  | {
      tipo: "cobrar";
      medio: NonNullable<Cuenta["pago"]>["medio"];
      importe: number;
    };

export function aplicar(
  cuenta: Cuenta,
  versionVista: number,
  accion: Accion,
  actor: Actor,
  fecha: string,
  catalogo: ReadonlyMap<string, Producto>,
): Cuenta {
  if (versionVista !== cuenta.version)
    throw new ErrorCuenta(
      "VERSION_DESACTUALIZADA",
      "Revisar la cuenta actualizada",
    );
  const { estado, total } = resumen(cuenta);
  if (cuenta.pago || (estado === "libre" && cuenta.pedidos.length))
    throw new ErrorCuenta("CUENTA_CERRADA", "Cuenta cerrada");
  const registro = { autor: actor.id, fecha };
  const siguiente = { ...cuenta, version: cuenta.version + 1 };
  if (accion.tipo === "cobrar") {
    if (estado !== "por_cobrar" || accion.importe !== total)
      throw new ErrorCuenta("COBRO_NO_PERMITIDO", "Cobro no permitido");
    if (!esMedioPago(accion.medio))
      throw new ErrorCuenta("MEDIO_INVALIDO", "Medio inválido");
    return {
      ...siguiente,
      pago: { ...registro, medio: accion.medio, importe: total },
    };
  }
  const pedido = cuenta.pedidos.find((p) => p.id === accion.pedidoId);
  if (accion.tipo === "enviar") {
    if (pedido || !accion.pedidoId || !accion.lineas.length)
      throw new ErrorCuenta("PEDIDO_INVALIDO", "Pedido inválido");
    const lineas = accion.lineas.map(({ productoId, cantidad, nota }) => {
      const producto = catalogo.get(productoId);
      if (
        !producto ||
        !Number.isSafeInteger(producto.precio) ||
        producto.precio < 1 ||
        producto.precio > LIMITES_CONTRATO.precioMax ||
        !Number.isSafeInteger(cantidad) ||
        cantidad < 1 ||
        cantidad > LIMITES_CONTRATO.cantidadMax ||
        (nota !== undefined && nota.length > LIMITES_CONTRATO.notaMax)
      )
        throw new ErrorCuenta("LINEA_INVALIDA", "Línea inválida");
      return {
        productoId,
        cantidad,
        nota,
        nombre: producto.nombre,
        precio: producto.precio,
      };
    });
    const nuevo = {
      id: accion.pedidoId,
      numero: cuenta.pedidos.length + 1,
      enviado: registro,
      lineas,
    };
    const resultado = { ...siguiente, pedidos: [...cuenta.pedidos, nuevo] };
    resumen(resultado); // Validar el total antes de aceptar la ronda.
    return resultado;
  }
  if (accion.tipo === "anular" && actor.rol !== "mesero")
    throw new ErrorCuenta("SIN_PERMISO_ANULAR", "Sin permiso para anular");
  if (!pedido || pedido.resolucion)
    throw new ErrorCuenta("PEDIDO_NO_PENDIENTE", "Pedido no pendiente");
  if (accion.tipo === "anular" && accion.lineas) {
    const quitar = new Map(accion.lineas.map((l) => [l.lineaId, l.cantidad]));
    if (!quitar.size || quitar.size !== accion.lineas.length)
      throw new ErrorCuenta(
        "SELECCION_ANULACION_INVALIDA",
        "Selección vacía o repetida",
      );
    const lineas = pedido.lineas.flatMap((l) => {
      if (!l.lineaId || !quitar.has(l.lineaId)) return [l];
      const cantidad = quitar.get(l.lineaId)!;
      quitar.delete(l.lineaId);
      if (
        !Number.isSafeInteger(cantidad) ||
        cantidad < 1 ||
        cantidad > l.cantidad
      )
        throw new ErrorCuenta(
          "CANTIDAD_ANULAR_INVALIDA",
          "Cantidad a anular inválida",
        );
      return cantidad === l.cantidad
        ? []
        : [{ ...l, cantidad: l.cantidad - cantidad }];
    });
    if (quitar.size)
      throw new ErrorCuenta(
        "LINEA_NO_PERTENECE_PEDIDO",
        "La línea no pertenece al pedido",
      );
    if (lineas.length)
      return {
        ...siguiente,
        pedidos: cuenta.pedidos.map((p) =>
          p === pedido ? { ...p, lineas } : p,
        ),
      };
  }
  const resolucion: Pedido["resolucion"] = {
    ...registro,
    tipo: accion.tipo === "entregar" ? "entregado" : "anulado",
  };
  return {
    ...siguiente,
    pedidos: cuenta.pedidos.map((p) =>
      p === pedido ? { ...p, resolucion } : p,
    ),
  };
}
