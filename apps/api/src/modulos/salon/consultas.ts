import type {
  AlertaAnulacionComanda,
  CuentaDetalle,
  EstadoComanda,
  MesaSalon,
  PedidoPendiente,
} from "@mesa-pos/contracts";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
} from "@mesa-pos/database/orm";
import {
  comandas,
  cuentas,
  detallePedido,
  mesas,
  pedidos,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { resumen, type Cuenta } from "./cuenta";
import { cargarCuentaDominio } from "./idempotencia";

export async function listarSalon(db: Database): Promise<MesaSalon[]> {
  const mesasActivas = await db
    .select()
    .from(mesas)
    .where(eq(mesas.activa, true))
    .orderBy(asc(mesas.numero));

  const abiertas = await db
    .select()
    .from(cuentas)
    .where(eq(cuentas.abierta, true));

  const cuentaIds = abiertas.map((c) => c.id);
  const pedidosAbiertos = cuentaIds.length
    ? await db
        .select()
        .from(pedidos)
        .where(inArray(pedidos.cuentaId, cuentaIds))
        .orderBy(asc(pedidos.numero))
    : [];

  const pedidoIds = pedidosAbiertos.map((p) => p.id);
  const detalles = pedidoIds.length
    ? await db
        .select()
        .from(detallePedido)
        .where(inArray(detallePedido.pedidoId, pedidoIds))
    : [];

  const detallesPorPedido = new Map<string, typeof detalles>();
  for (const d of detalles) {
    const lista = detallesPorPedido.get(d.pedidoId) ?? [];
    lista.push(d);
    detallesPorPedido.set(d.pedidoId, lista);
  }

  const pedidosPorCuenta = new Map<string, typeof pedidosAbiertos>();
  for (const p of pedidosAbiertos) {
    const lista = pedidosPorCuenta.get(p.cuentaId) ?? [];
    lista.push(p);
    pedidosPorCuenta.set(p.cuentaId, lista);
  }

  const cuentaPorMesa = new Map(abiertas.map((c) => [c.mesaId, c]));

  return mesasActivas.map((mesa) => {
    const c = cuentaPorMesa.get(mesa.id);
    if (!c) {
      return {
        mesaId: mesa.id,
        numero: mesa.numero,
        nombre: mesa.nombre ?? null,
        cuentaId: null,
        version: 0,
        estado: "libre" as const,
        pendientes: 0,
        total: 0,
        abiertaEn: null,
        esperaDesde: null,
      };
    }
    const ps = pedidosPorCuenta.get(c.id) ?? [];
    let esperaDesde: string | null = null;
    for (const p of ps) {
      if (p.estado === "pendiente") {
        const iso = p.enviadoEn.toISOString();
        if (!esperaDesde || iso < esperaDesde) esperaDesde = iso;
      }
    }
    const cuentaDom: Cuenta = {
      id: c.id,
      mesa: mesa.numero,
      version: c.version,
      pedidos: ps.map((p) => ({
        id: p.id,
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
    };
    const res = resumen(cuentaDom);
    return {
      mesaId: mesa.id,
      numero: mesa.numero,
      nombre: mesa.nombre ?? null,
      cuentaId: c.id,
      version: c.version,
      estado: res.estado,
      pendientes: res.pendientes,
      total: res.total,
      abiertaEn: c.abiertaEn.toISOString(),
      esperaDesde,
    };
  });
}

const MENSAJE_RESERVA_VENCIDA =
  "Sin confirmación de impresión; verificar en cocina";
const ESTADOS_ALERTA_COMANDA: readonly EstadoComanda[] = [
  "pendiente",
  "reservada",
  "incierta",
];

function estadoEfectivoComanda(
  comanda:
    | {
        estado: EstadoComanda;
        reservadaHasta: Date | null;
        ultimoError: string | null;
      }
    | null
    | undefined,
  ahora: Date,
): { estado: EstadoComanda; error: string | null } {
  if (!comanda) return { estado: "pendiente", error: null };
  const vencida =
    comanda.estado === "reservada" &&
    comanda.reservadaHasta !== null &&
    comanda.reservadaHasta <= ahora;
  if (vencida) {
    return { estado: "incierta", error: MENSAJE_RESERVA_VENCIDA };
  }
  return { estado: comanda.estado, error: comanda.ultimoError ?? null };
}

export async function listarAlertasAnulacion(
  db: Pick<Database, "select">,
  ahora = new Date(),
  pedidoIds?: readonly string[],
): Promise<AlertaAnulacionComanda[]> {
  if (pedidoIds && pedidoIds.length === 0) return [];
  const filas = await db
    .select({
      id: comandas.id,
      pedidoId: comandas.pedidoId,
      numeroPedido: pedidos.numero,
      mesaId: mesas.id,
      mesaNumero: mesas.numero,
      mesaNombre: mesas.nombre,
      anulacion: comandas.anulacion,
      estado: comandas.estado,
      reservadaHasta: comandas.reservadaHasta,
      ultimoError: comandas.ultimoError,
      creadoEn: comandas.creadoEn,
    })
    .from(comandas)
    .innerJoin(pedidos, eq(comandas.pedidoId, pedidos.id))
    .innerJoin(cuentas, eq(pedidos.cuentaId, cuentas.id))
    .innerJoin(mesas, eq(cuentas.mesaId, mesas.id))
    .where(
      and(
        isNotNull(comandas.anulacion),
        inArray(comandas.estado, ESTADOS_ALERTA_COMANDA),
        pedidoIds ? inArray(comandas.pedidoId, [...pedidoIds]) : undefined,
      ),
    )
    .orderBy(asc(comandas.creadoEn));

  const alertas: AlertaAnulacionComanda[] = [];
  for (const fila of filas) {
    if (!fila.anulacion) continue;
    const efectivo = estadoEfectivoComanda(fila, ahora);
    if (efectivo.estado === "impresa" || efectivo.estado === "cancelada") {
      continue;
    }
    alertas.push({
      id: fila.id,
      pedidoId: fila.pedidoId,
      numeroPedido: fila.numeroPedido,
      mesaId: fila.mesaId,
      mesaNumero: fila.mesaNumero,
      mesaNombre: fila.mesaNombre ?? null,
      tipo: fila.anulacion.tipo,
      estado: efectivo.estado,
      ultimoError: efectivo.error,
      creadoEn: fila.creadoEn.toISOString(),
      lineas: fila.anulacion.lineas.map(({ nombre, cantidad, nota }) => ({
        nombre,
        cantidad,
        nota,
      })),
    });
  }
  return alertas;
}

export async function listarPendientes(
  db: Database,
  ahora = new Date(),
): Promise<PedidoPendiente[]> {
  const filas = await db
    .select({
      pedido: pedidos,
      cuentaVersion: cuentas.version,
      mesaId: mesas.id,
      mesaNumero: mesas.numero,
      mesaNombre: mesas.nombre,
      autorNombre: usuarios.nombre,
      comandaId: comandas.id,
      comandaEstado: comandas.estado,
      comandaReservadaHasta: comandas.reservadaHasta,
      comandaError: comandas.ultimoError,
    })
    .from(pedidos)
    .innerJoin(cuentas, eq(pedidos.cuentaId, cuentas.id))
    .innerJoin(mesas, eq(cuentas.mesaId, mesas.id))
    .innerJoin(usuarios, eq(pedidos.enviadoPor, usuarios.id))
    .leftJoin(
      comandas,
      and(eq(comandas.pedidoId, pedidos.id), isNull(comandas.anulacion)),
    )
    .where(and(eq(cuentas.abierta, true), eq(pedidos.estado, "pendiente")))
    .orderBy(asc(pedidos.enviadoEn));

  const pedidoIds = filas.map((f) => f.pedido.id);
  const [detalles, alertasAnulacion] = pedidoIds.length
    ? await Promise.all([
        db
          .select()
          .from(detallePedido)
          .where(inArray(detallePedido.pedidoId, pedidoIds)),
        listarAlertasAnulacion(db, ahora, pedidoIds),
      ])
    : [[], []];

  const porPedido = new Map<string, typeof detalles>();
  for (const d of detalles) {
    const lista = porPedido.get(d.pedidoId) ?? [];
    lista.push(d);
    porPedido.set(d.pedidoId, lista);
  }

  const alertasPorPedido = new Map<string, AlertaAnulacionComanda[]>();
  for (const a of alertasAnulacion) {
    const lista = alertasPorPedido.get(a.pedidoId) ?? [];
    lista.push(a);
    alertasPorPedido.set(a.pedidoId, lista);
  }

  return filas.map((f) => {
    const lineas = (porPedido.get(f.pedido.id) ?? []).map((d) => ({
      lineaId: d.id,
      productoId: d.productoId,
      nombre: d.nombreProducto,
      precio: d.precioUnitario,
      cantidad: d.cantidad,
      nota: d.nota ?? undefined,
    }));
    const importe = lineas.reduce((s, l) => s + l.precio * l.cantidad, 0);
    const efectivo = estadoEfectivoComanda(
      f.comandaEstado
        ? {
            estado: f.comandaEstado,
            reservadaHasta: f.comandaReservadaHasta,
            ultimoError: f.comandaError,
          }
        : null,
      ahora,
    );
    return {
      id: f.pedido.id,
      numero: f.pedido.numero,
      cuentaId: f.pedido.cuentaId,
      cuentaVersion: f.cuentaVersion,
      mesaId: f.mesaId,
      mesaNumero: f.mesaNumero,
      mesaNombre: f.mesaNombre ?? null,
      enviadoEn: f.pedido.enviadoEn.toISOString(),
      enviadoPor: { id: f.pedido.enviadoPor, nombre: f.autorNombre },
      comandaId: f.comandaId ?? null,
      comandaEstado: efectivo.estado,
      comandaError: efectivo.error,
      anulacionesComanda: alertasPorPedido.get(f.pedido.id) ?? [],
      importe,
      lineas,
    };
  });
}

export async function obtenerCuenta(
  db: Database,
  cuentaId: string,
  ahora = new Date(),
): Promise<CuentaDetalle | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        cuenta: cuentas,
        mesaNumero: mesas.numero,
        mesaNombre: mesas.nombre,
      })
      .from(cuentas)
      .innerJoin(mesas, eq(cuentas.mesaId, mesas.id))
      .where(eq(cuentas.id, cuentaId));

    if (!row) return null;
    const cuenta = await cargarCuentaDominio(tx, row.cuenta, row.mesaNumero);

    const pedidoIds = cuenta.pedidos.map((p) => p.id);
    const comandasRows = pedidoIds.length
      ? await tx
          .select({
            id: comandas.id,
            pedidoId: comandas.pedidoId,
            estado: comandas.estado,
            reservadaHasta: comandas.reservadaHasta,
            ultimoError: comandas.ultimoError,
          })
          .from(comandas)
          .where(
            and(
              inArray(comandas.pedidoId, pedidoIds),
              isNull(comandas.anulacion),
            ),
          )
      : [];
    const alertasAnulacion = pedidoIds.length
      ? await listarAlertasAnulacion(tx, ahora, pedidoIds)
      : [];

    const autorIds = new Set<string>();
    for (const p of cuenta.pedidos) {
      autorIds.add(p.enviado.autor);
      if (p.resolucion) autorIds.add(p.resolucion.autor);
    }
    if (cuenta.pago) autorIds.add(cuenta.pago.autor);

    const nombresRows = autorIds.size
      ? await tx
          .select({ id: usuarios.id, nombre: usuarios.nombre })
          .from(usuarios)
          .where(inArray(usuarios.id, [...autorIds]))
      : [];
    const nombres = new Map(nombresRows.map((u) => [u.id, u.nombre]));
    const comandaPorPedido = new Map(comandasRows.map((c) => [c.pedidoId, c]));
    const alertasPorPedido = new Map<string, AlertaAnulacionComanda[]>();
    for (const a of alertasAnulacion) {
      const lista = alertasPorPedido.get(a.pedidoId) ?? [];
      lista.push(a);
      alertasPorPedido.set(a.pedidoId, lista);
    }

    return {
      id: cuenta.id,
      mesa: cuenta.mesa,
      mesaNombre: row.mesaNombre ?? null,
      version: cuenta.version,
      abierta: row.cuenta.abierta,
      abiertaEn: row.cuenta.abiertaEn.toISOString(),
      resumen: resumen(cuenta),
      pedidos: cuenta.pedidos.map((p) => {
        const cmd = comandaPorPedido.get(p.id);
        const efectivo = estadoEfectivoComanda(cmd, ahora);
        return {
          id: p.id,
          numero: p.numero ?? 0,
          comandaId: cmd?.id ?? null,
          comandaEstado: efectivo.estado,
          comandaError: efectivo.error,
          anulacionesComanda: alertasPorPedido.get(p.id) ?? [],
          enviado: {
            autor: p.enviado.autor,
            fecha: p.enviado.fecha,
            nombre: nombres.get(p.enviado.autor) ?? "",
          },
          lineas: p.lineas.map((l) => ({
            lineaId: l.lineaId!,
            productoId: l.productoId,
            cantidad: l.cantidad,
            ...(l.nota !== undefined ? { nota: l.nota } : {}),
            nombre: l.nombre,
            precio: l.precio,
          })),
          resolucion: p.resolucion
            ? {
                tipo: p.resolucion.tipo,
                autor: p.resolucion.autor,
                fecha: p.resolucion.fecha,
                nombre: nombres.get(p.resolucion.autor) ?? "",
              }
            : undefined,
        };
      }),
      pago: cuenta.pago
        ? {
            autor: cuenta.pago.autor,
            fecha: cuenta.pago.fecha,
            medio: cuenta.pago.medio,
            importe: cuenta.pago.importe,
            nombre: nombres.get(cuenta.pago.autor) ?? "",
          }
        : undefined,
    };
  });
}
