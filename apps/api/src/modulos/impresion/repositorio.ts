import {
  LIMITES_CONTRATO,
  type ComandaEstado,
  type EstadoComanda,
  type ResultadoReporteComanda,
  type TrabajoComanda,
} from "@mesa-pos/contracts";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
} from "@mesa-pos/database/orm";
import {
  comandas,
  configuracion,
  configuracionImpresion,
  cuentas,
  detallePedido,
  mesas,
  pedidos,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { ErrorApi } from "../../compartido/errores";

export type { ComandaEstado, ResultadoReporteComanda, TrabajoComanda };

const LEASE_DEFECTO_SEG = LIMITES_CONTRATO.leaseComandaDefectoSeg;
const LEASE_MIN_SEG = LIMITES_CONTRATO.leaseComandaMinSeg;
const LEASE_MAX_SEG = LIMITES_CONTRATO.leaseComandaMaxSeg;

export async function expirarReservasComandasVencidas(
  tx: Pick<Database, "update">,
  ahora: Date,
): Promise<number> {
  // Una reserva vencida pudo haber salido en papel; nunca se reimprime sola.
  const vencidas = await tx
    .update(comandas)
    .set({
      estado: "incierta",
      reservadaHasta: null,
      ultimoError: "Sin confirmación de impresión; verificar en cocina",
      actualizadoEn: ahora,
    })
    .where(
      and(
        eq(comandas.estado, "reservada"),
        lte(comandas.reservadaHasta, ahora),
      ),
    )
    .returning({
      id: comandas.id,
      pedidoId: comandas.pedidoId,
      anulacion: comandas.anulacion,
    });
  const expirados = vencidas.filter((v) => !v.anulacion).map((v) => v.pedidoId);
  if (expirados.length) {
    await tx
      .update(comandas)
      .set({ esperaOriginal: false })
      .where(
        and(
          inArray(comandas.pedidoId, expirados),
          eq(comandas.esperaOriginal, true),
        ),
      );
  }
  return vencidas.length;
}

export async function reservarSiguienteComanda(
  db: Database,
  params: {
    ahora?: Date;
    leaseSegundos?: number;
    admiteAnulaciones?: boolean;
  } = {},
): Promise<{ comanda: TrabajoComanda | null; expiradas: number }> {
  const ahora = params.ahora ?? new Date();
  const leaseSeg = Math.min(
    LEASE_MAX_SEG,
    Math.max(LEASE_MIN_SEG, params.leaseSegundos ?? LEASE_DEFECTO_SEG),
  );
  const reservadaHasta = new Date(ahora.getTime() + leaseSeg * 1000);

  return db.transaction(async (tx) => {
    const expiradas = await expirarReservasComandasVencidas(tx, ahora);

    const [cfgImpresion] = await tx
      .select({ activa: configuracionImpresion.activa })
      .from(configuracionImpresion)
      .where(eq(configuracionImpresion.id, 1));
    if (cfgImpresion && !cfgImpresion.activa) {
      return { comanda: null, expiradas };
    }

    const [pendiente] = await tx
      .select({
        id: comandas.id,
        creadoEn: comandas.creadoEn,
        anulacion: comandas.anulacion,
        pedidoId: comandas.pedidoId,
        esCopia: comandas.esCopia,
        intentos: comandas.intentos,
      })
      .from(comandas)
      .where(
        and(
          eq(comandas.estado, "pendiente"),
          eq(comandas.esperaOriginal, false),
          params.admiteAnulaciones === false
            ? isNull(comandas.anulacion)
            : undefined,
        ),
      )
      .orderBy(asc(comandas.creadoEn))
      .limit(1)
      .for("update", { skipLocked: true });

    if (!pendiente) {
      return { comanda: null, expiradas };
    }

    const [meta] = await tx
      .select({
        pedidoNumero: pedidos.numero,
        pedidoEstado: pedidos.estado,
        enviadoEn: pedidos.enviadoEn,
        mesaNumero: mesas.numero,
        mesaNombre: mesas.nombre,
        meseroNombre: usuarios.nombre,
      })
      .from(pedidos)
      .innerJoin(cuentas, eq(pedidos.cuentaId, cuentas.id))
      .innerJoin(mesas, eq(cuentas.mesaId, mesas.id))
      .innerJoin(
        usuarios,
        eq(usuarios.id, pendiente.anulacion?.autor ?? pedidos.enviadoPor),
      )
      .where(eq(pedidos.id, pendiente.pedidoId));

    if (!meta || (!pendiente.anulacion && meta.pedidoEstado === "anulado")) {
      await tx
        .update(comandas)
        .set({
          estado: "cancelada",
          reservadaHasta: null,
          actualizadoEn: ahora,
        })
        .where(eq(comandas.id, pendiente.id));
      return { comanda: null, expiradas };
    }

    const intentos = pendiente.intentos + 1;
    await tx
      .update(comandas)
      .set({
        estado: "reservada",
        intentos,
        reservadaHasta,
        actualizadoEn: ahora,
      })
      .where(eq(comandas.id, pendiente.id));

    let lineas: TrabajoComanda["lineas"];
    if (pendiente.anulacion) {
      lineas = pendiente.anulacion.lineas.map(({ nombre, cantidad, nota }) => ({
        nombre,
        cantidad,
        nota,
      }));
    } else {
      const detalles = await tx
        .select({
          id: detallePedido.id,
          nombre: detallePedido.nombreProducto,
          cantidad: detallePedido.cantidad,
          nota: detallePedido.nota,
        })
        .from(detallePedido)
        .where(eq(detallePedido.pedidoId, pendiente.pedidoId));
      const anulacionesActivas = await tx
        .select({ anulacion: comandas.anulacion })
        .from(comandas)
        .where(
          and(
            eq(comandas.pedidoId, pendiente.pedidoId),
            isNotNull(comandas.anulacion),
            ne(comandas.estado, "cancelada"),
          ),
        )
        .orderBy(asc(comandas.creadoEn));

      // Invariante: copia_original - suma(anulaciones_no_canceladas) === detalle_pedido vigente.
      const porLinea = new Map<
        string,
        { nombre: string; cantidad: number; nota: string | null }
      >();
      for (const d of detalles) {
        porLinea.set(d.id, {
          nombre: d.nombre,
          cantidad: d.cantidad,
          nota: d.nota,
        });
      }
      for (const fila of anulacionesActivas) {
        if (fila.anulacion?.tipo !== "parcial") continue;
        for (const l of fila.anulacion.lineas) {
          const existente = porLinea.get(l.lineaId);
          if (existente) {
            existente.cantidad += l.cantidad;
          } else {
            porLinea.set(l.lineaId, {
              nombre: l.nombre,
              cantidad: l.cantidad,
              nota: l.nota,
            });
          }
        }
      }
      lineas = [...porLinea.values()];
    }

    const [cfg] = await tx
      .select({ nombreRestaurante: configuracion.nombreRestaurante })
      .from(configuracion)
      .where(eq(configuracion.id, 1));

    return {
      expiradas,
      comanda: {
        id: pendiente.id,
        pedidoId: pendiente.pedidoId,
        numeroPedido: meta.pedidoNumero,
        mesaNumero: meta.mesaNumero,
        mesaNombre: meta.mesaNombre ?? null,
        mesero: meta.meseroNombre,
        nombreRestaurante: cfg?.nombreRestaurante || "Restaurante",
        enviadoEn: (pendiente.anulacion
          ? pendiente.creadoEn
          : meta.enviadoEn
        ).toISOString(),
        anulacion: pendiente.anulacion?.tipo,
        esCopia: pendiente.esCopia,
        intentos,
        lineas,
      },
    };
  });
}

export async function reportarComanda(
  db: Database,
  params: {
    comandaId: string;
    resultado: ResultadoReporteComanda;
    error?: string;
    ahora?: Date;
  },
): Promise<ComandaEstado> {
  const ahora = params.ahora ?? new Date();
  const detalleError =
    params.error?.trim().slice(0, LIMITES_CONTRATO.errorComandaMax) || null;

  return db.transaction(async (tx) => {
    const [fila] = await tx
      .select({
        id: comandas.id,
        anulacion: comandas.anulacion,
        pedidoId: comandas.pedidoId,
        estado: comandas.estado,
        esCopia: comandas.esCopia,
        intentos: comandas.intentos,
        pedidoEstado: pedidos.estado,
      })
      .from(comandas)
      .innerJoin(pedidos, eq(comandas.pedidoId, pedidos.id))
      .where(eq(comandas.id, params.comandaId))
      .for("update", { of: comandas });

    if (!fila) {
      throw new ErrorApi(404, "Comanda no encontrada", "COMANDA_NO_EXISTE");
    }
    if (fila.estado !== "reservada") {
      throw new ErrorApi(
        409,
        "La comanda ya no está reservada",
        "COMANDA_NO_RESERVADA",
      );
    }

    let nuevoEstado: Exclude<EstadoComanda, "reservada">;
    let ultimoError: string | null = null;

    if (params.resultado === "impresa") {
      nuevoEstado = "impresa";
    } else if (params.resultado === "fallo") {
      if (!fila.anulacion && fila.pedidoEstado === "anulado") {
        nuevoEstado = "cancelada";
      } else if (fila.anulacion?.tipo === "parcial") {
        // Al cancelarse sin enviarse, la copia pendiente de la original absorberá este descuento.
        const [original] = await tx
          .select({ estado: comandas.estado })
          .from(comandas)
          .where(
            and(
              eq(comandas.pedidoId, fila.pedidoId),
              isNull(comandas.anulacion),
            ),
          )
          .for("share");
        if (original?.estado === "pendiente") {
          nuevoEstado = "cancelada";
        } else {
          nuevoEstado = "pendiente";
          ultimoError = detalleError ?? "No se pudo imprimir";
        }
      } else {
        nuevoEstado = "pendiente";
        ultimoError = detalleError ?? "No se pudo imprimir";
      }
    } else {
      nuevoEstado = "incierta";
      ultimoError = detalleError ?? "Resultado incierto; verificar en cocina";
    }

    const [actualizada] = await tx
      .update(comandas)
      .set({
        estado: nuevoEstado,
        reservadaHasta: null,
        ultimoError,
        actualizadoEn: ahora,
      })
      .where(eq(comandas.id, fila.id))
      .returning({
        id: comandas.id,
        pedidoId: comandas.pedidoId,
        estado: comandas.estado,
        esCopia: comandas.esCopia,
        intentos: comandas.intentos,
        ultimoError: comandas.ultimoError,
      });

    if (!fila.anulacion) {
      // Un fallo previo al envío no llegó a cocina; solo se reintentan las líneas restantes.
      await tx
        .update(comandas)
        .set({
          esperaOriginal: false,
          ...(params.resultado === "fallo"
            ? { estado: "cancelada" as const, actualizadoEn: ahora }
            : {}),
        })
        .where(
          and(
            eq(comandas.pedidoId, fila.pedidoId),
            eq(comandas.esperaOriginal, true),
          ),
        );
    }
    return actualizada!;
  });
}

export async function autorizarReimpresion(
  db: Database,
  params: ({ comandaId: string } | { pedidoId: string }) & { ahora?: Date },
): Promise<ComandaEstado> {
  const ahora = params.ahora ?? new Date();
  const filtro =
    "comandaId" in params
      ? eq(comandas.id, params.comandaId)
      : and(eq(comandas.pedidoId, params.pedidoId), isNull(comandas.anulacion));

  return db.transaction(async (tx) => {
    const [fila] = await tx
      .select({
        id: comandas.id,
        pedidoId: comandas.pedidoId,
        anulacion: comandas.anulacion,
        estado: comandas.estado,
        esCopia: comandas.esCopia,
        intentos: comandas.intentos,
        reservadaHasta: comandas.reservadaHasta,
        ultimoError: comandas.ultimoError,
        pedidoEstado: pedidos.estado,
      })
      .from(comandas)
      .innerJoin(pedidos, eq(comandas.pedidoId, pedidos.id))
      .where(filtro)
      .for("update", { of: comandas });

    if (!fila) {
      throw new ErrorApi(404, "Comanda no encontrada", "COMANDA_NO_EXISTE");
    }
    if (!fila.anulacion && fila.pedidoEstado === "anulado") {
      throw new ErrorApi(
        409,
        "No se puede reimprimir un pedido anulado",
        "PEDIDO_ANULADO",
      );
    }
    if (fila.estado === "cancelada") {
      throw new ErrorApi(
        409,
        "No se puede reimprimir una comanda cancelada",
        "COMANDA_CANCELADA",
      );
    }
    if (fila.estado === "impresa") {
      throw new ErrorApi(
        409,
        "La comanda ya fue impresa",
        "COMANDA_YA_IMPRESA",
      );
    }
    if (fila.estado === "pendiente") {
      return {
        id: fila.id,
        pedidoId: fila.pedidoId,
        estado: fila.estado,
        esCopia: fila.esCopia,
        intentos: fila.intentos,
        ultimoError: fila.ultimoError,
      };
    }
    if (
      fila.estado === "reservada" &&
      fila.reservadaHasta &&
      fila.reservadaHasta > ahora
    ) {
      throw new ErrorApi(
        409,
        "La comanda está en proceso de impresión",
        "COMANDA_EN_PROCESO",
      );
    }

    if (!fila.anulacion) {
      // Se cancelan solo las anulaciones aún pendientes (nunca enviadas) para que
      // la copia las absorba sin tocar las reservadas, inciertas o ya impresas.
      await tx
        .update(comandas)
        .set({
          estado: "cancelada",
          esperaOriginal: false,
          ultimoError: null,
          actualizadoEn: ahora,
        })
        .where(
          and(
            eq(comandas.pedidoId, fila.pedidoId),
            isNotNull(comandas.anulacion),
            eq(comandas.estado, "pendiente"),
          ),
        );
    }
    const [actualizada] = await tx
      .update(comandas)
      .set({
        estado: "pendiente",
        esCopia: true,
        reservadaHasta: null,
        ultimoError: null,
        actualizadoEn: ahora,
      })
      .where(eq(comandas.id, fila.id))
      .returning({
        id: comandas.id,
        pedidoId: comandas.pedidoId,
        estado: comandas.estado,
        esCopia: comandas.esCopia,
        intentos: comandas.intentos,
        ultimoError: comandas.ultimoError,
      });

    return actualizada!;
  });
}

export async function resolverAnulacionIncierta(
  db: Database,
  params: { comandaId: string; ahora?: Date },
): Promise<ComandaEstado> {
  const ahora = params.ahora ?? new Date();

  return db.transaction(async (tx) => {
    const [fila] = await tx
      .select({
        id: comandas.id,
        pedidoId: comandas.pedidoId,
        anulacion: comandas.anulacion,
        estado: comandas.estado,
        esCopia: comandas.esCopia,
        intentos: comandas.intentos,
        reservadaHasta: comandas.reservadaHasta,
        ultimoError: comandas.ultimoError,
      })
      .from(comandas)
      .where(eq(comandas.id, params.comandaId))
      .for("update");

    if (!fila) {
      throw new ErrorApi(404, "Comanda no encontrada", "COMANDA_NO_EXISTE");
    }
    if (!fila.anulacion) {
      throw new ErrorApi(
        409,
        "Solo se pueden marcar como verificadas las comandas de anulación",
        "COMANDA_NO_ES_ANULACION",
      );
    }
    if (fila.estado === "impresa") {
      return {
        id: fila.id,
        pedidoId: fila.pedidoId,
        estado: fila.estado,
        esCopia: fila.esCopia,
        intentos: fila.intentos,
        ultimoError: fila.ultimoError,
      };
    }
    if (fila.estado === "cancelada") {
      throw new ErrorApi(
        409,
        "No se puede verificar una comanda cancelada",
        "COMANDA_CANCELADA",
      );
    }
    if (fila.estado === "pendiente") {
      throw new ErrorApi(
        409,
        "La comanda aún está pendiente de impresión",
        "COMANDA_NO_INCIERTA",
      );
    }
    if (
      fila.estado === "reservada" &&
      (!fila.reservadaHasta || fila.reservadaHasta > ahora)
    ) {
      throw new ErrorApi(
        409,
        "La comanda está en proceso de impresión",
        "COMANDA_EN_PROCESO",
      );
    }

    // Confirmar recepción en cocina marca la anulación como impresa (no cancelada)
    // para que una copia posterior de la original no la descuente dos veces.
    const [actualizada] = await tx
      .update(comandas)
      .set({
        estado: "impresa",
        esperaOriginal: false,
        reservadaHasta: null,
        ultimoError: null,
        actualizadoEn: ahora,
      })
      .where(eq(comandas.id, fila.id))
      .returning({
        id: comandas.id,
        pedidoId: comandas.pedidoId,
        estado: comandas.estado,
        esCopia: comandas.esCopia,
        intentos: comandas.intentos,
        ultimoError: comandas.ultimoError,
      });

    return actualizada!;
  });
}
