import {
  LIMITES_CONTRATO,
  validarDestinoImpresion,
  validarHostImpresion,
  validarPuertoTcpImpresion,
  type AnchoPapelImpresion,
  type ConfiguracionImpresoraAdmin,
  type ConfiguracionImpresoraConector,
  type PoliticaDestinoImpresion,
  type RespuestaEstadoImpresionAdmin,
  type RespuestaSincronizarConector,
  type ResultadoPruebaImpresionDto,
  type SolicitudActualizarImpresion,
  type TipoPruebaImpresion,
  type TrabajoPruebaImpresion,
} from "@mesa-pos/contracts";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  lte,
  sql,
} from "@mesa-pos/database/orm";
import {
  comandas,
  configuracion,
  configuracionImpresion,
  estadoConectorImpresion,
  pruebasImpresion,
  type Database,
} from "@mesa-pos/database";
import { ErrorApi } from "../../compartido/errores";
import { expirarReservasComandasVencidas } from "./repositorio";

export const UMBRAL_CONECTOR_CONECTADO_MS = 15_000;
const NOMBRE_IMPRESORA_DEFECTO = "Cocina";
const LOCK_PRUEBA_IMPRESION = sql`SELECT pg_advisory_xact_lock(1835365217, 2)`;

function normalizarPapel(valor: number): AnchoPapelImpresion {
  return valor === 58 ? 58 : 80;
}

function serializarPrueba(
  fila: typeof pruebasImpresion.$inferSelect,
): ResultadoPruebaImpresionDto {
  return {
    id: fila.id,
    tipo: fila.tipo,
    estado: fila.estado,
    ok: fila.estado === "completada",
    host: fila.host,
    puerto: fila.puerto,
    papel: normalizarPapel(fila.papel),
    mensaje: fila.mensaje ?? null,
    creadoEn: fila.creadoEn.toISOString(),
    resueltoEn: fila.resueltoEn ? fila.resueltoEn.toISOString() : null,
  };
}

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
    papel: normalizarPapel(fila.papel),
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
    papel: normalizarPapel(fila.papel),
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

  const configuracionAdmin = serializarConfigAdmin(cfgFila);

  return {
    configuracion: configuracionAdmin,
    politicaDestino: params.politicaDestino,
    conector: {
      conectado: esConectorConectado(conectorFila?.ultimaComunicacionEn, ahora),
      ultimaComunicacionEn: conectorFila?.ultimaComunicacionEn
        ? conectorFila.ultimaComunicacionEn.toISOString()
        : null,
    },
    ultimaPrueba: ultimaPruebaFila ? serializarPrueba(ultimaPruebaFila) : null,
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

    await tx
      .update(pruebasImpresion)
      .set({
        estado: "expirada",
        resueltoEn: ahora,
        mensaje:
          "El conector de impresión no respondió a tiempo. Verifica que el servicio esté activo y conectado.",
      })
      .where(
        and(
          inArray(pruebasImpresion.estado, ["pendiente", "en_proceso"]),
          lte(pruebasImpresion.expiraEn, ahora),
        ),
      );

    const [pendiente] = await tx
      .select()
      .from(pruebasImpresion)
      .where(
        and(
          eq(pruebasImpresion.estado, "pendiente"),
          gt(pruebasImpresion.expiraEn, ahora),
        ),
      )
      .orderBy(asc(pruebasImpresion.creadoEn))
      .limit(1)
      .for("update", { skipLocked: true });

    let prueba: TrabajoPruebaImpresion | null = null;
    if (pendiente) {
      await tx
        .update(pruebasImpresion)
        .set({ estado: "en_proceso" })
        .where(eq(pruebasImpresion.id, pendiente.id));

      const [cfgRest] = await tx
        .select({ nombreRestaurante: configuracion.nombreRestaurante })
        .from(configuracion)
        .where(eq(configuracion.id, 1));

      prueba = {
        id: pendiente.id,
        tipo: pendiente.tipo,
        host: pendiente.host,
        puerto: pendiente.puerto,
        papel: normalizarPapel(pendiente.papel),
        nombreImpresora: pendiente.nombreImpresora,
        nombreRestaurante: cfgRest?.nombreRestaurante || "Restaurante",
        creadoEn: pendiente.creadoEn.toISOString(),
      };
    }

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

export async function iniciarPruebaImpresion(
  db: Database,
  params: {
    tipo: TipoPruebaImpresion;
    ahora?: Date;
    timeoutMs: number;
    politicaDestino: PoliticaDestinoImpresion;
  },
): Promise<ResultadoPruebaImpresionDto> {
  const ahora = params.ahora ?? new Date();
  const expiraEn = new Date(ahora.getTime() + params.timeoutMs);

  return db.transaction(async (tx) => {
    await tx.execute(LOCK_PRUEBA_IMPRESION);

    await tx
      .update(pruebasImpresion)
      .set({
        estado: "expirada",
        resueltoEn: ahora,
        mensaje:
          "El conector de impresión no respondió a tiempo. Verifica que el servicio esté activo y conectado.",
      })
      .where(
        and(
          inArray(pruebasImpresion.estado, ["pendiente", "en_proceso"]),
          lte(pruebasImpresion.expiraEn, ahora),
        ),
      );

    const [activa] = await tx
      .select({ id: pruebasImpresion.id })
      .from(pruebasImpresion)
      .where(inArray(pruebasImpresion.estado, ["pendiente", "en_proceso"]))
      .limit(1);

    if (activa) {
      throw new ErrorApi(
        409,
        "Ya hay una prueba de impresión en curso. Espera a que termine.",
        "PRUEBA_EN_CURSO",
      );
    }

    const [cfgFila] = await tx
      .select()
      .from(configuracionImpresion)
      .where(eq(configuracionImpresion.id, 1));

    if (!cfgFila) {
      throw new ErrorApi(
        400,
        "Configura y guarda la impresora antes de ejecutar una prueba",
        "IMPRESORA_NO_CONFIGURADA",
      );
    }

    const nombreImpresora = cfgFila.nombre;
    const hostObjetivo = cfgFila.host ?? null;
    const puertoObjetivo = cfgFila.puerto;
    const papelObjetivo = normalizarPapel(cfgFila.papel);

    if (!hostObjetivo) {
      throw new ErrorApi(
        400,
        "Configura una dirección IP antes de probar la impresora",
        "HOST_REQUERIDO",
      );
    }

    const destinoValido = validarDestinoImpresion(
      hostObjetivo,
      puertoObjetivo,
      params.politicaDestino,
    );
    if (!destinoValido.ok) {
      throw new ErrorApi(400, destinoValido.error, "DESTINO_NO_AUTORIZADO");
    }

    const [creada] = await tx
      .insert(pruebasImpresion)
      .values({
        tipo: params.tipo,
        estado: "pendiente",
        host: destinoValido.host,
        puerto: destinoValido.puerto,
        papel: papelObjetivo,
        nombreImpresora,
        creadoEn: ahora,
        expiraEn,
      })
      .returning();

    return serializarPrueba(creada!);
  });
}

export async function reportarPruebaImpresion(
  db: Database,
  params: {
    pruebaId: string;
    ok: boolean;
    mensaje: string;
    ahora?: Date;
  },
): Promise<ResultadoPruebaImpresionDto> {
  const ahora = params.ahora ?? new Date();
  const mensajeLimpio =
    params.mensaje
      .trim()
      .slice(0, LIMITES_CONTRATO.mensajePruebaImpresionMax) ||
    (params.ok ? "Prueba completada" : "La prueba falló");

  return db.transaction(async (tx) => {
    const [fila] = await tx
      .select()
      .from(pruebasImpresion)
      .where(eq(pruebasImpresion.id, params.pruebaId))
      .for("update");

    if (!fila) {
      throw new ErrorApi(
        404,
        "Prueba de impresión no encontrada",
        "PRUEBA_NO_EXISTE",
      );
    }
    if (fila.estado !== "en_proceso") {
      throw new ErrorApi(
        409,
        "La prueba de impresión ya no está en proceso",
        "PRUEBA_NO_EN_PROCESO",
      );
    }

    const [actualizada] = await tx
      .update(pruebasImpresion)
      .set({
        estado: params.ok ? "completada" : "fallida",
        mensaje: mensajeLimpio,
        resueltoEn: ahora,
      })
      .where(eq(pruebasImpresion.id, fila.id))
      .returning();

    await tx
      .insert(estadoConectorImpresion)
      .values({
        id: 1,
        ultimaComunicacionEn: ahora,
      })
      .onConflictDoUpdate({
        target: estadoConectorImpresion.id,
        set: { ultimaComunicacionEn: ahora },
      });

    return serializarPrueba(actualizada!);
  });
}

export async function obtenerPruebaImpresion(
  db: Database,
  pruebaId: string,
): Promise<ResultadoPruebaImpresionDto | null> {
  const [fila] = await db
    .select()
    .from(pruebasImpresion)
    .where(eq(pruebasImpresion.id, pruebaId));
  return fila ? serializarPrueba(fila) : null;
}

export async function expirarPruebaSiSigueActiva(
  db: Database,
  params: { pruebaId: string; ahora?: Date },
): Promise<ResultadoPruebaImpresionDto> {
  const ahora = params.ahora ?? new Date();

  return db.transaction(async (tx) => {
    const [fila] = await tx
      .select()
      .from(pruebasImpresion)
      .where(eq(pruebasImpresion.id, params.pruebaId))
      .for("update");

    if (!fila) {
      throw new ErrorApi(
        404,
        "Prueba de impresión no encontrada",
        "PRUEBA_NO_EXISTE",
      );
    }
    if (fila.estado !== "pendiente" && fila.estado !== "en_proceso") {
      return serializarPrueba(fila);
    }

    const mensaje =
      fila.estado === "pendiente"
        ? "El conector de impresión no respondió. Verifica que el servicio esté activo y conectado."
        : "El conector tardó demasiado en responder. Verifica la conexión con la impresora.";

    const [expirada] = await tx
      .update(pruebasImpresion)
      .set({
        estado: "expirada",
        mensaje,
        resueltoEn: ahora,
      })
      .where(eq(pruebasImpresion.id, fila.id))
      .returning();

    return serializarPrueba(expirada!);
  });
}

export type EsperadorPruebasImpresion = ReturnType<
  typeof crearEsperadorPruebasImpresion
>;

export function crearEsperadorPruebasImpresion() {
  const pendientes = new Map<
    string,
    Set<(resultado: ResultadoPruebaImpresionDto) => void>
  >();

  return {
    notificar(resultado: ResultadoPruebaImpresionDto): void {
      const listeners = pendientes.get(resultado.id);
      if (!listeners) return;
      pendientes.delete(resultado.id);
      for (const resolver of listeners) {
        resolver(resultado);
      }
    },
    esperar(
      db: Database,
      pruebaId: string,
      timeoutMs: number,
      ahoraFn: () => Date,
    ): Promise<ResultadoPruebaImpresionDto> {
      return new Promise((resolve, reject) => {
        let terminado = false;
        let intervalo: ReturnType<typeof setInterval> | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const limpiar = () => {
          if (intervalo) clearInterval(intervalo);
          if (timer) clearTimeout(timer);
          const set = pendientes.get(pruebaId);
          if (set) {
            set.delete(alRecibir);
            if (set.size === 0) pendientes.delete(pruebaId);
          }
        };

        const concluir = (resultado: ResultadoPruebaImpresionDto) => {
          if (terminado) return;
          terminado = true;
          limpiar();
          resolve(resultado);
        };

        const alRecibir = (resultado: ResultadoPruebaImpresionDto) => {
          concluir(resultado);
        };

        let set = pendientes.get(pruebaId);
        if (!set) {
          set = new Set();
          pendientes.set(pruebaId, set);
        }
        set.add(alRecibir);

        intervalo = setInterval(() => {
          void obtenerPruebaImpresion(db, pruebaId)
            .then((actual) => {
              if (
                actual &&
                actual.estado !== "pendiente" &&
                actual.estado !== "en_proceso"
              ) {
                concluir(actual);
              }
            })
            .catch(() => {});
        }, 250);

        timer = setTimeout(() => {
          if (terminado) return;
          void expirarPruebaSiSigueActiva(db, {
            pruebaId,
            ahora: ahoraFn(),
          })
            .then(concluir)
            .catch((err) => {
              if (terminado) return;
              terminado = true;
              limpiar();
              reject(err);
            });
        }, timeoutMs);
      });
    },
  };
}
