import { sql, type SQL } from "@mesa-pos/database/orm";
import { sanitizarTextoLog } from "../http/errores";

const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;

export type EjecutorSql = {
  execute(query: SQL): PromiseLike<{ rows: unknown[] }>;
};

export const POLITICA_RETENCION_DEFECTO = {
  retencionOperacionesMs: 7 * DIA_MS,
  retencionSesionesMs: 0,
  loteMax: 1000,
  maxLotes: 50,
  intervaloMs: 6 * HORA_MS,
} as const;

export type OpcionesLimpiezaDatos = {
  ahora?: Date;
  retencionOperacionesMs?: number;
  retencionSesionesMs?: number;
  loteMax?: number;
  maxLotes?: number;
};

export type ResultadoLimpiezaDatos = {
  sesionesEliminadas: number;
  operacionesEliminadas: number;
};

export type OpcionesMantenimientoPeriodico = {
  ahora?: () => Date;
  retencionOperacionesMs?: number;
  retencionSesionesMs?: number;
  loteMax?: number;
  maxLotes?: number;
  intervaloMs?: number;
  registrarError?: (error: unknown) => void;
};

export type ControlMantenimientoPeriodico = {
  ejecutarAhora: () => Promise<ResultadoLimpiezaDatos | null>;
  detener: () => void;
};

function validarNoNegativo(valor: number, nombre: string): number {
  if (!Number.isFinite(valor) || valor < 0) {
    throw new RangeError(
      `${nombre} debe ser un número finito mayor o igual a 0`,
    );
  }
  return valor;
}

function validarEnteroPositivo(valor: number, nombre: string): number {
  if (!Number.isSafeInteger(valor) || valor < 1) {
    throw new RangeError(`${nombre} debe ser un entero positivo`);
  }
  return valor;
}

function registrarErrorMantenimiento(error: unknown): void {
  const nombre = error instanceof Error ? error.name || "Error" : typeof error;
  const mensajeCrudo =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Error no especificado";
  const mensaje = sanitizarTextoLog(mensajeCrudo);
  const codigoPg =
    typeof error === "object" &&
    error !== null &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : undefined;
  console.error(
    JSON.stringify({
      nivel: "error",
      evento: "mantenimiento_datos",
      error: {
        nombre: sanitizarTextoLog(nombre),
        mensaje,
        ...(codigoPg ? { codigoPg } : {}),
      },
    }),
  );
}

/**
 * Drena por lotes acotados sesiones vencidas/revocadas y registros antiguos de idempotencia
 * pertenecientes a cuentas cerradas. Nunca borra historial de negocio ni operaciones
 * de cuentas aún abiertas.
 */
export async function limpiarDatosExpirados(
  db: EjecutorSql,
  opciones?: OpcionesLimpiezaDatos,
): Promise<ResultadoLimpiezaDatos> {
  const ahora = opciones?.ahora ?? new Date();
  const retencionOperacionesMs = validarNoNegativo(
    opciones?.retencionOperacionesMs ??
      POLITICA_RETENCION_DEFECTO.retencionOperacionesMs,
    "retencionOperacionesMs",
  );
  const retencionSesionesMs = validarNoNegativo(
    opciones?.retencionSesionesMs ??
      POLITICA_RETENCION_DEFECTO.retencionSesionesMs,
    "retencionSesionesMs",
  );
  const loteMax = validarEnteroPositivo(
    opciones?.loteMax ?? POLITICA_RETENCION_DEFECTO.loteMax,
    "loteMax",
  );
  const maxLotes = validarEnteroPositivo(
    opciones?.maxLotes ?? POLITICA_RETENCION_DEFECTO.maxLotes,
    "maxLotes",
  );

  const corteSesionesIso = new Date(
    ahora.getTime() - retencionSesionesMs,
  ).toISOString();
  const corteOperacionesIso = new Date(
    ahora.getTime() - retencionOperacionesMs,
  ).toISOString();

  let sesionesEliminadas = 0;
  let operacionesEliminadas = 0;
  let quedanSesiones = true;
  let quedanOperaciones = true;

  for (let lote = 0; lote < maxLotes; lote++) {
    if (!quedanSesiones && !quedanOperaciones) break;

    if (quedanSesiones) {
      const sesionesRes = await db.execute(sql`
        DELETE FROM sesiones
        WHERE id IN (
          SELECT id
          FROM sesiones
          WHERE expira_en <= ${corteSesionesIso}::timestamptz
             OR revocada_en <= ${corteSesionesIso}::timestamptz
          ORDER BY LEAST(expira_en, COALESCE(revocada_en, expira_en)) ASC
          LIMIT ${loteMax}
        )
        RETURNING id
      `);
      sesionesEliminadas += sesionesRes.rows.length;
      if (sesionesRes.rows.length < loteMax) quedanSesiones = false;
    }

    if (quedanOperaciones) {
      const operacionesRes = await db.execute(sql`
        DELETE FROM operaciones
        WHERE (actor_id, clave) IN (
          SELECT o.actor_id, o.clave
          FROM operaciones o
          WHERE o.creado_en <= ${corteOperacionesIso}::timestamptz
            AND NOT EXISTS (
              SELECT 1
              FROM cuentas c
              WHERE c.abierta = true
                AND c.id::text = o.respuesta->>'cuentaId'
            )
          ORDER BY o.creado_en ASC
          LIMIT ${loteMax}
        )
        RETURNING clave
      `);
      operacionesEliminadas += operacionesRes.rows.length;
      if (operacionesRes.rows.length < loteMax) quedanOperaciones = false;
    }
  }

  return {
    sesionesEliminadas,
    operacionesEliminadas,
  };
}

export function iniciarMantenimientoPeriodico(
  db: EjecutorSql,
  opciones?: OpcionesMantenimientoPeriodico,
): ControlMantenimientoPeriodico {
  const ahora = opciones?.ahora ?? (() => new Date());
  const intervaloMs = validarEnteroPositivo(
    opciones?.intervaloMs ?? POLITICA_RETENCION_DEFECTO.intervaloMs,
    "intervaloMs",
  );
  const registrarError =
    opciones?.registrarError ?? registrarErrorMantenimiento;

  let enCurso = false;
  let detenido = false;

  async function ejecutarAhora(): Promise<ResultadoLimpiezaDatos | null> {
    if (detenido || enCurso) return null;
    enCurso = true;
    try {
      return await limpiarDatosExpirados(db, {
        ahora: ahora(),
        retencionOperacionesMs: opciones?.retencionOperacionesMs,
        retencionSesionesMs: opciones?.retencionSesionesMs,
        loteMax: opciones?.loteMax,
        maxLotes: opciones?.maxLotes,
      });
    } catch (error) {
      registrarError(error);
      return null;
    } finally {
      enCurso = false;
    }
  }

  void ejecutarAhora();
  const timer = setInterval(() => {
    void ejecutarAhora();
  }, intervaloMs);
  if (typeof timer.unref === "function") timer.unref();

  return {
    ejecutarAhora,
    detener() {
      detenido = true;
      clearInterval(timer);
    },
  };
}
