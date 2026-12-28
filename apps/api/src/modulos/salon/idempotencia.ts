import type {
  MedioPago,
  RespuestaCobrarCuenta,
  RespuestaEnviarPedido,
  RespuestaResolverPedido,
} from "@mesa-pos/contracts";
import { and, asc, eq, inArray } from "@mesa-pos/database/orm";
import {
  type cuentas,
  detallePedido,
  mesas,
  operaciones,
  pagos,
  pedidos,
  type Database,
} from "@mesa-pos/database";
import {
  ErrorApi,
  esErrorUnicoPg,
  type EstadoErrorHttp,
} from "../../compartido/errores";
import { ErrorCuenta, type CodigoErrorCuenta, type Cuenta } from "./cuenta";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type { MedioPago };

export type ResultadoOperacion =
  RespuestaEnviarPedido | RespuestaResolverPedido | RespuestaCobrarCuenta;

export function huellaDe(datos: unknown): string {
  return new Bun.CryptoHasher("sha256")
    .update(JSON.stringify(datos))
    .digest("hex");
}

const MAPA_ERROR_CUENTA: Record<
  CodigoErrorCuenta,
  { estadoHttp: EstadoErrorHttp; codigoApi: string }
> = {
  SIN_PERMISO_ANULAR: { estadoHttp: 403, codigoApi: "SIN_PERMISO" },
  VERSION_DESACTUALIZADA: { estadoHttp: 409, codigoApi: "CONFLICTO_ESTADO" },
  CUENTA_CERRADA: { estadoHttp: 409, codigoApi: "CONFLICTO_ESTADO" },
  COBRO_NO_PERMITIDO: { estadoHttp: 409, codigoApi: "CONFLICTO_ESTADO" },
  PEDIDO_NO_PENDIENTE: { estadoHttp: 409, codigoApi: "CONFLICTO_ESTADO" },
  IMPORTE_FUERA_DE_RANGO: { estadoHttp: 400, codigoApi: "DATOS_INVALIDOS" },
  MEDIO_INVALIDO: { estadoHttp: 400, codigoApi: "DATOS_INVALIDOS" },
  PEDIDO_INVALIDO: { estadoHttp: 400, codigoApi: "DATOS_INVALIDOS" },
  LINEA_INVALIDA: { estadoHttp: 400, codigoApi: "DATOS_INVALIDOS" },
  SELECCION_ANULACION_INVALIDA: {
    estadoHttp: 400,
    codigoApi: "DATOS_INVALIDOS",
  },
  CANTIDAD_ANULAR_INVALIDA: { estadoHttp: 400, codigoApi: "DATOS_INVALIDOS" },
  LINEA_NO_PERTENECE_PEDIDO: { estadoHttp: 400, codigoApi: "DATOS_INVALIDOS" },
};

export function mapearErrorCuenta(err: unknown): never {
  if (err instanceof ErrorApi) throw err;
  if (err instanceof ErrorCuenta) {
    const mapeo = MAPA_ERROR_CUENTA[err.codigo];
    throw new ErrorApi(mapeo.estadoHttp, err.message, mapeo.codigoApi);
  }
  throw err;
}

export async function revisarOperacion<T extends ResultadoOperacion>(
  tx: Tx,
  actorId: string,
  clave: string,
  huella: string,
): Promise<T | null> {
  if (!clave.trim()) {
    throw new ErrorApi(400, "Clave de operación requerida", "CLAVE_INVALIDA");
  }
  const [previa] = await tx
    .select()
    .from(operaciones)
    .where(and(eq(operaciones.actorId, actorId), eq(operaciones.clave, clave)));
  if (!previa) return null;
  if (previa.huella !== huella) {
    throw new ErrorApi(
      409,
      "Clave de operación reutilizada con distinto contenido",
      "CLAVE_CONFLICTO",
    );
  }
  return previa.respuesta as T;
}

export async function guardarOperacion(
  tx: Tx,
  actorId: string,
  clave: string,
  huella: string,
  estadoHttp: number,
  respuesta: ResultadoOperacion,
  creadoEn?: Date,
) {
  try {
    await tx.insert(operaciones).values({
      actorId,
      clave,
      huella,
      estadoHttp,
      respuesta,
      ...(creadoEn ? { creadoEn } : {}),
    });
  } catch (err) {
    if (esErrorUnicoPg(err)) {
      throw new ErrorApi(
        409,
        "Clave de operación reutilizada con distinto contenido",
        "CLAVE_CONFLICTO",
      );
    }
    throw err;
  }
}

export async function bloquearMesa(tx: Tx, mesaId: string) {
  const [mesa] = await tx
    .select()
    .from(mesas)
    .where(eq(mesas.id, mesaId))
    .for("update");
  if (!mesa) throw new ErrorApi(404, "Mesa no encontrada", "MESA_NO_EXISTE");
  return mesa;
}

export async function cargarCuentaDominio(
  tx: Tx,
  cuentaRow: typeof cuentas.$inferSelect,
  mesaNumero: number,
): Promise<Cuenta> {
  const pedidosRows = await tx
    .select()
    .from(pedidos)
    .where(eq(pedidos.cuentaId, cuentaRow.id))
    .orderBy(asc(pedidos.numero));

  const pedidoIds = pedidosRows.map((p) => p.id);
  const detallesRows = pedidoIds.length
    ? await tx
        .select()
        .from(detallePedido)
        .where(inArray(detallePedido.pedidoId, pedidoIds))
    : [];

  const detallesPorPedido = new Map<string, typeof detallesRows>();
  for (const det of detallesRows) {
    const lista = detallesPorPedido.get(det.pedidoId) ?? [];
    lista.push(det);
    detallesPorPedido.set(det.pedidoId, lista);
  }

  const [pagoRow] = await tx
    .select()
    .from(pagos)
    .where(eq(pagos.cuentaId, cuentaRow.id));

  return {
    id: cuentaRow.id,
    mesa: mesaNumero,
    version: cuentaRow.version,
    pedidos: pedidosRows.map((p) => ({
      id: p.id,
      numero: p.numero,
      enviado: { autor: p.enviadoPor, fecha: p.enviadoEn.toISOString() },
      lineas: (detallesPorPedido.get(p.id) ?? []).map((d) => ({
        lineaId: d.id,
        productoId: d.productoId,
        cantidad: d.cantidad,
        nota: d.nota ?? undefined,
        nombre: d.nombreProducto,
        precio: d.precioUnitario,
      })),
      resolucion:
        p.estado !== "pendiente" && p.resueltoPor && p.resueltoEn
          ? {
              tipo: p.estado,
              autor: p.resueltoPor,
              fecha: p.resueltoEn.toISOString(),
            }
          : undefined,
    })),
    pago: pagoRow
      ? {
          autor: pagoRow.cobradoPor,
          fecha: pagoRow.cobradoEn.toISOString(),
          medio: pagoRow.medio,
          importe: pagoRow.importe,
        }
      : undefined,
  };
}
