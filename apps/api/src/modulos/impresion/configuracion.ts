import {
  LIMITES_CONTRATO,
  validarHostImpresion,
  validarPuertoTcpImpresion,
  type ConfiguracionImpresoraAdmin,
  type ConfiguracionImpresoraConector,
  type PoliticaDestinoImpresion,
  type RespuestaEstadoImpresionAdmin,
  type RespuestaSincronizarConector,
  type SolicitudActualizarImpresion,
} from "@mesa-pos/contracts";
import { and, desc, eq, sql } from "@mesa-pos/database/orm";
import {
  comandas,
  configuracionImpresion,
  estadoConectorImpresion,
  pruebasImpresion,
  type Database,
} from "@mesa-pos/database";
import { ErrorApi } from "../../compartido/errores";
import {
  expirarPruebasVencidas,
  normalizarPapelImpresion,
  reclamarSiguientePruebaPendiente,
  serializarPruebaImpresion,
} from "./pruebas";
import { expirarReservasComandasVencidas } from "./repositorio";

export const UMBRAL_CONECTOR_CONECTADO_MS = 15_000;
const NOMBRE_IMPRESORA_DEFECTO = "Cocina";

function serializarConfigAdmin(
  fila: typeof configuracionImpresion.$inferSelect | undefined,
): ConfiguracionImpresoraAdmin {
  if (!fila) {
    return {
      configurada: false,
      nombre: NOMBRE_IMPRESORA_DEFECTO,
      host: null,
      puerto: LIMITES_CONTRATO.puertoTcpDefecto,
      papel: 80,
      activa: false,
      actualizadoEn: null,
    };
  }
  return {
    configurada: true,
    nombre: fila.nombre,
    host: fila.host ?? null,
    puerto: fila.puerto,
    papel: normalizarPapelImpresion(fila.papel),
    activa: fila.activa,
    actualizadoEn: fila.actualizadoEn.toISOString(),
  };
}

function serializarConfigConector(
  fila: typeof configuracionImpresion.$inferSelect | undefined,
): ConfiguracionImpresoraConector | null {
  if (!fila) return null;
  return {
    nombre: fila.nombre,
    host: fila.host ?? null,
    puerto: fila.puerto,
    papel: normalizarPapelImpresion(fila.papel),
    activa: fila.activa,
    actualizadoEn: fila.actualizadoEn.toISOString(),
  };
}

function esConectorConectado(
  ultimaComunicacionEn: Date | null | undefined,
  ahora: Date,
): boolean {
  if (!ultimaComunicacionEn) return false;
  return (
    ahora.getTime() - ultimaComunicacionEn.getTime() <=
    UMBRAL_CONECTOR_CONECTADO_MS
  );
}

export async function obtenerEstadoImpresionAdmin(
  db: Database,
  params: {
    ahora?: Date;
    politicaDestino: PoliticaDestinoImpresion;
  },
): Promise<RespuestaEstadoImpresionAdmin> {
  const ahora = params.ahora ?? new Date();

  const [cfgFila] = await db
    .select()
    .from(configuracionImpresion)
    .where(eq(configuracionImpresion.id, 1));

  const [conectorFila] = await db
    .select()
    .from(estadoConectorImpresion)
    .where(eq(estadoConectorImpresion.id, 1));

  const [ultimaPruebaFila] = await db
    .select()
    .from(pruebasImpresion)
    .orderBy(desc(pruebasImpresion.creadoEn))
    .limit(1);

  const [colaFila] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(comandas)
    .where(
      and(eq(comandas.estado, "pendiente"), eq(comandas.esperaOriginal, false)),
    );

  return {
    configuracion: serializarConfigAdmin(cfgFila),
    politicaDestino: params.politicaDestino,
    conector: {
      conectado: esConectorConectado(conectorFila?.ultimaComunicacionEn, ahora),
      ultimaComunicacionEn: conectorFila?.ultimaComunicacionEn
        ? conectorFila.ultimaComunicacionEn.toISOString()
        : null,
    },
    ultimaPrueba: ultimaPruebaFila
      ? serializarPruebaImpresion(ultimaPruebaFila)
      : null,
    pendientesEnCola: colaFila?.total ?? 0,
  };
}

export async function actualizarConfiguracionImpresion(
  db: Database,
  datos: SolicitudActualizarImpresion,
  params: {
    ahora?: Date;
    politicaDestino: PoliticaDestinoImpresion;
  },
): Promise<ConfiguracionImpresoraAdmin> {
  const ahora = params.ahora ?? new Date();
  const nombre = datos.nombre.trim();
  if (!nombre || nombre.length > LIMITES_CONTRATO.nombreImpresoraMax) {
    throw new ErrorApi(
      400,
      `El nombre de la impresora debe tener entre 1 y ${LIMITES_CONTRATO.nombreImpresoraMax} caracteres`,
      "DATOS_INVALIDOS",
    );
  }

  const resPuerto = validarPuertoTcpImpresion(datos.puerto);
  if (!resPuerto.ok) {
    throw new ErrorApi(400, resPuerto.error, "DATOS_INVALIDOS");
  }

  if (datos.papel !== 58 && datos.papel !== 80) {
    throw new ErrorApi(
      400,
      "El ancho de papel debe ser 58 u 80 mm",
      "DATOS_INVALIDOS",
    );
  }

  const hostLimpio = datos.host?.trim() || null;
  if (datos.activa && !hostLimpio) {
    throw new ErrorApi(
      400,
      "Ingresa la dirección IP antes de activar la impresión",
      "HOST_REQUERIDO",
    );
  }

  let hostValidado: string | null = null;
  if (hostLimpio) {
    const resHost = validarHostImpresion(hostLimpio, params.politicaDestino);
    if (!resHost.ok) {
      throw new ErrorApi(400, resHost.error, "DESTINO_NO_AUTORIZADO");
    }
    hostValidado = resHost.host;
  }

  const [fila] = await db
    .insert(configuracionImpresion)
    .values({
      id: 1,
      nombre,
      host: hostValidado,
      puerto: resPuerto.puerto,
      papel: datos.papel,
      activa: datos.activa,
      actualizadoEn: ahora,
    })
    .onConflictDoUpdate({
      target: configuracionImpresion.id,
      set: {
        nombre,
        host: hostValidado,
        puerto: resPuerto.puerto,
        papel: datos.papel,
        activa: datos.activa,
        actualizadoEn: ahora,
      },
    })
    .returning();

  return serializarConfigAdmin(fila);
}

export async function sincronizarConectorImpresion(
  db: Database,
  params: { ahora?: Date } = {},
): Promise<{
  respuesta: RespuestaSincronizarConector;
  cambioEstadoConector: boolean;
  comandasExpiradas: number;
}> {
  const ahora = params.ahora ?? new Date();

  return db.transaction(async (tx) => {
    const [previo] = await tx
      .select()
      .from(estadoConectorImpresion)
      .where(eq(estadoConectorImpresion.id, 1));

    const estabaConectado = esConectorConectado(
      previo?.ultimaComunicacionEn,
      ahora,
    );

    await tx
      .insert(estadoConectorImpresion)
      .values({
        id: 1,
        ultimaComunicacionEn: ahora,
      })
      .onConflictDoUpdate({
        target: estadoConectorImpresion.id,
        set: {
          ultimaComunicacionEn: ahora,
        },
      });

    await expirarPruebasVencidas(tx, ahora);
    const prueba = await reclamarSiguientePruebaPendiente(tx, ahora);

    const [cfgFila] = await tx
      .select()
      .from(configuracionImpresion)
      .where(eq(configuracionImpresion.id, 1));

    // Cuando el conector omite /siguiente (pausa, sin destino o ejecutando una prueba),
    // las reservas previas vencidas igual deben expirar a incierta sin reclamar trabajo nuevo.
    const omiteSiguiente =
      Boolean(prueba) || !cfgFila || !cfgFila.activa || !cfgFila.host;
    const comandasExpiradas = omiteSiguiente
      ? await expirarReservasComandasVencidas(tx, ahora)
      : 0;

    return {
      respuesta: {
        configuracion: serializarConfigConector(cfgFila),
        prueba,
      },
      cambioEstadoConector: !estabaConectado,
      comandasExpiradas,
    };
  });
}
