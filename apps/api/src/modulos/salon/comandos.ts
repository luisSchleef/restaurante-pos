import type {
  CantidadAnulada,
  LineaPedidoEntrada,
  MedioPago,
  RespuestaCobrarCuenta,
  RespuestaEnviarPedido,
  RespuestaResolverPedido,
} from "@mesa-pos/contracts";
import { and, eq, inArray, isNull } from "@mesa-pos/database/orm";
import {
  comandas,
  cuentas,
  detallePedido,
  pagos,
  pedidos,
  productos,
  type Database,
} from "@mesa-pos/database";
import { ErrorApi } from "../../compartido/errores";
import {
  aplicar,
  resumen,
  type Actor,
  type Cuenta,
  type Producto,
} from "./cuenta";
import {
  bloquearMesa,
  cargarCuentaDominio,
  guardarOperacion,
  huellaDe,
  mapearErrorCuenta,
  revisarOperacion,
} from "./idempotencia";

export type LineaEntrada = Readonly<LineaPedidoEntrada>;

export async function enviarPedido(
  db: Database,
  params: {
    actor: Actor;
    clave: string;
    mesaId: string;
    cuentaEsperadaId: string | null;
    versionVista: number;
    lineas: readonly LineaEntrada[];
    ahora?: Date;
  },
): Promise<RespuestaEnviarPedido> {
  const huella = huellaDe({
    tipo: "enviar",
    mesaId: params.mesaId,
    cuentaEsperadaId: params.cuentaEsperadaId,
    versionVista: params.versionVista,
    lineas: params.lineas,
  });

  return db.transaction(async (tx) => {
    const mesa = await bloquearMesa(tx, params.mesaId);
    const previa = await revisarOperacion<RespuestaEnviarPedido>(
      tx,
      params.actor.id,
      params.clave,
      huella,
    );
    if (previa) return previa;

    if (!mesa.activa) {
      throw new ErrorApi(409, "Mesa desactivada", "MESA_INACTIVA");
    }

    const [abierta] = await tx
      .select()
      .from(cuentas)
      .where(and(eq(cuentas.mesaId, mesa.id), eq(cuentas.abierta, true)));

    if (abierta && params.cuentaEsperadaId !== abierta.id) {
      throw new ErrorApi(
        409,
        "Revisar la cuenta actualizada",
        "VERSION_DESACTUALIZADA",
      );
    }
    if (!abierta && params.cuentaEsperadaId !== null) {
      throw new ErrorApi(409, "Cuenta cerrada", "CUENTA_CERRADA");
    }

    const productoIds = [...new Set(params.lineas.map((l) => l.productoId))];
    const productosRows = productoIds.length
      ? await tx
          .select()
          .from(productos)
          .where(inArray(productos.id, productoIds))
      : [];

    const catalogo = new Map<string, Producto>();
    for (const p of productosRows) {
      if (p.activo) catalogo.set(p.id, { nombre: p.nombre, precio: p.precio });
    }

    for (const linea of params.lineas) {
      const prod = catalogo.get(linea.productoId);
      if (!prod) {
        throw new ErrorApi(400, "Producto no disponible", "PRODUCTO_INVALIDO");
      }
      if (
        linea.precioVisto !== undefined &&
        linea.precioVisto !== prod.precio
      ) {
        throw new ErrorApi(
          409,
          "El precio cambió, revisa el pedido",
          "PRECIO_ACTUALIZADO",
        );
      }
    }

    const ahora = params.ahora ?? new Date();
    const cuentaActual: Cuenta = abierta
      ? await cargarCuentaDominio(tx, abierta, mesa.numero)
      : { id: crypto.randomUUID(), mesa: mesa.numero, version: 0, pedidos: [] };

    const pedidoId = crypto.randomUUID();
    let siguiente: Cuenta;
    try {
      siguiente = aplicar(
        cuentaActual,
        params.versionVista,
        {
          tipo: "enviar",
          pedidoId,
          lineas: params.lineas.map(({ productoId, cantidad, nota }) => ({
            productoId,
            cantidad,
            nota,
          })),
        },
        params.actor,
        ahora.toISOString(),
        catalogo,
      );
    } catch (err) {
      mapearErrorCuenta(err);
    }

    if (!abierta) {
      await tx.insert(cuentas).values({
        id: siguiente.id,
        mesaId: mesa.id,
        version: siguiente.version,
        abierta: true,
        abiertaEn: ahora,
      });
    } else {
      await tx
        .update(cuentas)
        .set({ version: siguiente.version })
        .where(eq(cuentas.id, siguiente.id));
    }

    const nuevoPedido = siguiente.pedidos[siguiente.pedidos.length - 1]!;
    await tx.insert(pedidos).values({
      id: pedidoId,
      cuentaId: siguiente.id,
      numero: siguiente.pedidos.length,
      enviadoPor: params.actor.id,
      enviadoEn: ahora,
      estado: "pendiente",
    });

    await tx.insert(detallePedido).values(
      nuevoPedido.lineas.map((l) => ({
        pedidoId,
        productoId: l.productoId,
        nombreProducto: l.nombre,
        precioUnitario: l.precio,
        cantidad: l.cantidad,
        nota: l.nota ?? null,
      })),
    );

    await tx.insert(comandas).values({
      pedidoId,
      estado: "pendiente",
      creadoEn: ahora,
      actualizadoEn: ahora,
    });

    const resultado: RespuestaEnviarPedido = {
      cuentaId: siguiente.id,
      pedidoId,
      version: siguiente.version,
      resumen: resumen(siguiente),
    };
    await guardarOperacion(
      tx,
      params.actor.id,
      params.clave,
      huella,
      201,
      resultado,
      ahora,
    );
    return resultado;
  });
}

export async function resolverPedido(
  db: Database,
  params: {
    actor: Actor;
    clave: string;
    pedidoId: string;
    tipo: "entregar" | "anular";
    lineas?: CantidadAnulada[];
    versionVista: number;
    ahora?: Date;
  },
): Promise<RespuestaResolverPedido> {
  const huella = huellaDe({
    tipo: params.tipo,
    pedidoId: params.pedidoId,
    lineas: params.lineas,
    versionVista: params.versionVista,
  });

  return db.transaction(async (tx) => {
    const [ref] = await tx
      .select({
        cuentaId: pedidos.cuentaId,
        mesaId: cuentas.mesaId,
      })
      .from(pedidos)
      .innerJoin(cuentas, eq(pedidos.cuentaId, cuentas.id))
      .where(eq(pedidos.id, params.pedidoId));

    if (!ref) {
      throw new ErrorApi(404, "Pedido no encontrado", "PEDIDO_NO_EXISTE");
    }

    const mesa = await bloquearMesa(tx, ref.mesaId);
    const previa = await revisarOperacion<RespuestaResolverPedido>(
      tx,
      params.actor.id,
      params.clave,
      huella,
    );
    if (previa) return previa;

    const [cuentaRow] = await tx
      .select()
      .from(cuentas)
      .where(eq(cuentas.id, ref.cuentaId));
    if (!cuentaRow?.abierta) {
      throw new ErrorApi(409, "Cuenta cerrada", "CUENTA_CERRADA");
    }

    const ahora = params.ahora ?? new Date();
    const cuentaActual = await cargarCuentaDominio(tx, cuentaRow, mesa.numero);
    let siguiente: Cuenta;
    try {
      siguiente = aplicar(
        cuentaActual,
        params.versionVista,
        { tipo: params.tipo, pedidoId: params.pedidoId, lineas: params.lineas },
        params.actor,
        ahora.toISOString(),
        new Map(),
      );
    } catch (err) {
      mapearErrorCuenta(err);
    }

    const actualizado = siguiente.pedidos.find(
      (p) => p.id === params.pedidoId,
    )!;
    if (actualizado.resolucion) {
      await tx
        .update(pedidos)
        .set({
          estado: actualizado.resolucion.tipo,
          resueltoPor: params.actor.id,
          resueltoEn: ahora,
        })
        .where(eq(pedidos.id, params.pedidoId));
    }

    if (params.tipo === "anular") {
      const total = Boolean(actualizado.resolucion);
      const original = cuentaActual.pedidos.find(
        (p) => p.id === params.pedidoId,
      )!;
      // Serializa cambios con el worker mientras toma el snapshot de líneas para cocina.
      const [ticket] = await tx
        .select()
        .from(comandas)
        .where(
          and(
            eq(comandas.pedidoId, params.pedidoId),
            isNull(comandas.anulacion),
          ),
        )
        .for("update");
      if (!ticket)
        throw new ErrorApi(
          409,
          "Falta la comanda del pedido",
          "COMANDA_NO_EXISTE",
        );
      const restantes = new Map(
        actualizado.lineas.map((l) => [l.lineaId, l.cantidad]),
      );
      const lineas = [];
      for (const l of original.lineas) {
        const lineaId = l.lineaId!;
        const quedan = total ? 0 : (restantes.get(lineaId) ?? 0);
        if (quedan === l.cantidad) continue;
        lineas.push({
          ...l,
          lineaId,
          nota: l.nota ?? null,
          cantidad: l.cantidad - quedan,
        });
        // Conserva legible la ronda anulada total; los cambios parciales guardan snapshot en la comanda.
        if (!total) {
          if (quedan)
            await tx
              .update(detallePedido)
              .set({ cantidad: quedan })
              .where(eq(detallePedido.id, lineaId));
          else
            await tx.delete(detallePedido).where(eq(detallePedido.id, lineaId));
        }
      }
      if (total && ticket.estado === "pendiente")
        await tx
          .update(comandas)
          .set({ estado: "cancelada", actualizadoEn: ahora })
          .where(eq(comandas.id, ticket.id));
      const enCola =
        ticket.estado === "pendiente" && (!total || !ticket.esCopia);
      const originalEnVuelo =
        ticket.estado === "reservada" &&
        (!ticket.reservadaHasta || ticket.reservadaHasta > ahora) &&
        (!total || !ticket.esCopia);
      await tx.insert(comandas).values({
        pedidoId: params.pedidoId,
        creadoEn: ahora,
        actualizadoEn: ahora,
        estado: enCola ? "cancelada" : "pendiente",
        esperaOriginal: originalEnVuelo,
        anulacion: {
          tipo: total ? "total" : "parcial",
          autor: params.actor.id,
          lineas,
        },
      });
    }

    const res = resumen(siguiente);
    const cerrarSinVenta = res.estado === "libre";
    await tx
      .update(cuentas)
      .set(
        cerrarSinVenta
          ? { version: siguiente.version, abierta: false, cerradaEn: ahora }
          : { version: siguiente.version },
      )
      .where(eq(cuentas.id, siguiente.id));

    const resultado: RespuestaResolverPedido = {
      cuentaId: siguiente.id,
      pedidoId: params.pedidoId,
      version: siguiente.version,
      resumen: res,
    };
    await guardarOperacion(
      tx,
      params.actor.id,
      params.clave,
      huella,
      200,
      resultado,
      ahora,
    );
    return resultado;
  });
}

export async function cobrarCuenta(
  db: Database,
  params: {
    actor: Actor;
    clave: string;
    cuentaId: string;
    versionVista: number;
    medio: MedioPago;
    importe: number;
    ahora?: Date;
  },
): Promise<RespuestaCobrarCuenta> {
  const huella = huellaDe({
    tipo: "cobrar",
    cuentaId: params.cuentaId,
    versionVista: params.versionVista,
    medio: params.medio,
    importe: params.importe,
  });

  return db.transaction(async (tx) => {
    const [ref] = await tx
      .select({ mesaId: cuentas.mesaId })
      .from(cuentas)
      .where(eq(cuentas.id, params.cuentaId));

    if (!ref) {
      throw new ErrorApi(404, "Cuenta no encontrada", "CUENTA_NO_EXISTE");
    }

    const mesa = await bloquearMesa(tx, ref.mesaId);
    const previa = await revisarOperacion<RespuestaCobrarCuenta>(
      tx,
      params.actor.id,
      params.clave,
      huella,
    );
    if (previa) return previa;

    const [cuentaRow] = await tx
      .select()
      .from(cuentas)
      .where(eq(cuentas.id, params.cuentaId));
    if (!cuentaRow?.abierta) {
      throw new ErrorApi(409, "Cuenta cerrada", "CUENTA_CERRADA");
    }

    const ahora = params.ahora ?? new Date();
    const cuentaActual = await cargarCuentaDominio(tx, cuentaRow, mesa.numero);
    let siguiente: Cuenta;
    try {
      siguiente = aplicar(
        cuentaActual,
        params.versionVista,
        { tipo: "cobrar", medio: params.medio, importe: params.importe },
        params.actor,
        ahora.toISOString(),
        new Map(),
      );
    } catch (err) {
      mapearErrorCuenta(err);
    }

    const pagoId = crypto.randomUUID();
    await tx.insert(pagos).values({
      id: pagoId,
      cuentaId: siguiente.id,
      mesaNumero: mesa.numero,
      medio: params.medio,
      importe: siguiente.pago!.importe,
      cobradoPor: params.actor.id,
      cobradoEn: ahora,
    });

    await tx
      .update(cuentas)
      .set({
        version: siguiente.version,
        abierta: false,
        cerradaEn: ahora,
      })
      .where(eq(cuentas.id, siguiente.id));

    const resultado: RespuestaCobrarCuenta = {
      cuentaId: siguiente.id,
      pagoId,
      version: siguiente.version,
      medio: params.medio,
      importe: siguiente.pago!.importe,
      resumen: resumen(siguiente),
    };
    await guardarOperacion(
      tx,
      params.actor.id,
      params.clave,
      huella,
      201,
      resultado,
      ahora,
    );
    return resultado;
  });
}
