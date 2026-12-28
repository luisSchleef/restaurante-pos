import {
  LIMITES_CONTRATO,
  validarDestinoImpresion,
  type AnchoPapelImpresion,
  type PoliticaDestinoImpresion,
  type ResultadoPruebaImpresionDto,
  type TipoPruebaImpresion,
  type TrabajoPruebaImpresion,
} from "@mesa-pos/contracts";
import { and, asc, eq, gt, inArray, lte, sql } from "@mesa-pos/database/orm";
import {
  configuracion,
  configuracionImpresion,
  estadoConectorImpresion,
  pruebasImpresion,
  type Database,
} from "@mesa-pos/database";
import { ErrorApi } from "../../compartido/errores";

const LOCK_PRUEBA_IMPRESION = sql`SELECT pg_advisory_xact_lock(1835365217, 2)`;
const MENSAJE_EXPIRACION_CONECTOR =
  "El conector de impresión no respondió a tiempo. Verifica que el servicio esté activo y conectado.";

export function normalizarPapelImpresion(valor: number): AnchoPapelImpresion {
  return valor === 58 ? 58 : 80;
}

export function serializarPruebaImpresion(
  fila: typeof pruebasImpresion.$inferSelect,
): ResultadoPruebaImpresionDto {
  return {
    id: fila.id,
    tipo: fila.tipo,
    estado: fila.estado,
    ok: fila.estado === "completada",
    host: fila.host,
    puerto: fila.puerto,
    papel: normalizarPapelImpresion(fila.papel),
    mensaje: fila.mensaje ?? null,
    creadoEn: fila.creadoEn.toISOString(),
    resueltoEn: fila.resueltoEn ? fila.resueltoEn.toISOString() : null,
  };
}

export async function expirarPruebasVencidas(
  tx: Pick<Database, "update">,
  ahora: Date,
): Promise<void> {
  await tx
    .update(pruebasImpresion)
    .set({
      estado: "expirada",
      resueltoEn: ahora,
      mensaje: MENSAJE_EXPIRACION_CONECTOR,
    })
    .where(
      and(
        inArray(pruebasImpresion.estado, ["pendiente", "en_proceso"]),
        lte(pruebasImpresion.expiraEn, ahora),
      ),
    );
}

export async function reclamarSiguientePruebaPendiente(
  tx: Pick<Database, "select" | "update">,
  ahora: Date,
): Promise<TrabajoPruebaImpresion | null> {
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

  if (!pendiente) return null;

  await tx
    .update(pruebasImpresion)
    .set({ estado: "en_proceso" })
    .where(eq(pruebasImpresion.id, pendiente.id));

  const [cfgRest] = await tx
    .select({ nombreRestaurante: configuracion.nombreRestaurante })
    .from(configuracion)
    .where(eq(configuracion.id, 1));

  return {
    id: pendiente.id,
    tipo: pendiente.tipo,
    host: pendiente.host,
    puerto: pendiente.puerto,
    papel: normalizarPapelImpresion(pendiente.papel),
    nombreImpresora: pendiente.nombreImpresora,
    nombreRestaurante: cfgRest?.nombreRestaurante || "Restaurante",
    creadoEn: pendiente.creadoEn.toISOString(),
  };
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
    await expirarPruebasVencidas(tx, ahora);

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

    const hostObjetivo = cfgFila.host ?? null;
    if (!hostObjetivo) {
      throw new ErrorApi(
        400,
        "Configura una dirección IP antes de probar la impresora",
        "HOST_REQUERIDO",
      );
    }

    const destinoValido = validarDestinoImpresion(
      hostObjetivo,
      cfgFila.puerto,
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
        papel: normalizarPapelImpresion(cfgFila.papel),
        nombreImpresora: cfgFila.nombre,
        creadoEn: ahora,
        expiraEn,
      })
      .returning();

    return serializarPruebaImpresion(creada!);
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

    return serializarPruebaImpresion(actualizada!);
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
  return fila ? serializarPruebaImpresion(fila) : null;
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
      return serializarPruebaImpresion(fila);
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

    return serializarPruebaImpresion(expirada!);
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
