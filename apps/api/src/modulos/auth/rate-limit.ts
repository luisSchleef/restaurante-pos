import { and, eq, isNull, lte, or, sql } from "@mesa-pos/database/orm";
import { intentosAcceso, type Database } from "@mesa-pos/database";

export type OpcionesLimitadorIntentos = {
  umbral?: number;
  baseMs?: number;
  maxMs?: number;
  ventanaMs?: number;
  intervaloLimpiezaMs?: number;
};

export type LimitadorIntentos = {
  segundosEspera(clave: string, ahoraMs: number): number | Promise<number>;
  registrarFallo(clave: string, ahoraMs: number): number | Promise<number>;
  limpiar(clave: string): void | Promise<void>;
  limpiarExpirados?: (ahoraMs: number) => number | Promise<number>;
};

const UMBRAL_DEFECTO = 5;
const BASE_ESPERA_MS = 5_000;
const MAX_ESPERA_MS = 300_000;
const VENTANA_EXPIRACION_MS = 24 * 60 * 60 * 1000;
const INTERVALO_LIMPIEZA_MS = 15 * 60 * 1000;

type EntradaMemoria = {
  fallos: number;
  bloqueadoHasta: number;
  actualizadoEn: number;
};

function entradaExpirada(
  entrada: EntradaMemoria,
  ahoraMs: number,
  ventanaMs: number,
): boolean {
  return (
    entrada.bloqueadoHasta <= ahoraMs &&
    ahoraMs - entrada.actualizadoEn >= ventanaMs
  );
}

export function crearLimitadorIntentos(opciones?: OpcionesLimitadorIntentos) {
  const umbral = opciones?.umbral ?? UMBRAL_DEFECTO;
  const baseMs = opciones?.baseMs ?? BASE_ESPERA_MS;
  const maxMs = opciones?.maxMs ?? MAX_ESPERA_MS;
  const ventanaMs = opciones?.ventanaMs ?? VENTANA_EXPIRACION_MS;
  const estado = new Map<string, EntradaMemoria>();

  function limpiarExpirados(ahoraMs: number): number {
    let eliminados = 0;
    for (const [clave, entrada] of estado) {
      if (entradaExpirada(entrada, ahoraMs, ventanaMs)) {
        estado.delete(clave);
        eliminados++;
      }
    }
    return eliminados;
  }

  return {
    segundosEspera(clave: string, ahoraMs: number): number {
      const actual = estado.get(clave);
      if (!actual || actual.bloqueadoHasta <= ahoraMs) return 0;
      return Math.ceil((actual.bloqueadoHasta - ahoraMs) / 1000);
    },
    registrarFallo(clave: string, ahoraMs: number): number {
      if (estado.size > 1000) {
        limpiarExpirados(ahoraMs);
      }
      const prev = estado.get(clave);
      const expirado =
        prev !== undefined && entradaExpirada(prev, ahoraMs, ventanaMs);
      const fallos = expirado ? 1 : (prev?.fallos ?? 0) + 1;
      const esperaMs =
        fallos >= umbral
          ? Math.min(maxMs, baseMs * 2 ** Math.min(fallos - umbral, 20))
          : 0;
      estado.set(clave, {
        fallos,
        bloqueadoHasta: esperaMs ? ahoraMs + esperaMs : 0,
        actualizadoEn: ahoraMs,
      });
      return Math.ceil(esperaMs / 1000);
    },
    limpiar(clave: string) {
      estado.delete(clave);
    },
    limpiarExpirados,
  };
}

export function crearLimitadorIntentosPg(
  db: Database,
  opciones?: OpcionesLimitadorIntentos,
): LimitadorIntentos & { limpiarExpirados(ahoraMs: number): Promise<number> } {
  const umbral = opciones?.umbral ?? UMBRAL_DEFECTO;
  const baseMs = opciones?.baseMs ?? BASE_ESPERA_MS;
  const maxMs = opciones?.maxMs ?? MAX_ESPERA_MS;
  const ventanaMs = opciones?.ventanaMs ?? VENTANA_EXPIRACION_MS;
  const intervaloLimpiezaMs =
    opciones?.intervaloLimpiezaMs ?? INTERVALO_LIMPIEZA_MS;
  let ultimaLimpiezaMs = Number.NEGATIVE_INFINITY;

  async function limpiarExpirados(ahoraMs: number): Promise<number> {
    const ahora = new Date(ahoraMs);
    const corte = new Date(ahoraMs - ventanaMs);
    const eliminados = await db
      .delete(intentosAcceso)
      .where(
        and(
          lte(intentosAcceso.actualizadoEn, corte),
          or(
            isNull(intentosAcceso.bloqueadoHasta),
            lte(intentosAcceso.bloqueadoHasta, ahora),
          ),
        ),
      )
      .returning({ clave: intentosAcceso.clave });
    return eliminados.length;
  }

  return {
    async segundosEspera(clave: string, ahoraMs: number): Promise<number> {
      const [fila] = await db
        .select({ bloqueadoHasta: intentosAcceso.bloqueadoHasta })
        .from(intentosAcceso)
        .where(eq(intentosAcceso.clave, clave))
        .limit(1);
      if (!fila?.bloqueadoHasta) return 0;
      const restanteMs = fila.bloqueadoHasta.getTime() - ahoraMs;
      return restanteMs > 0 ? Math.ceil(restanteMs / 1000) : 0;
    },
    async registrarFallo(clave: string, ahoraMs: number): Promise<number> {
      if (ahoraMs - ultimaLimpiezaMs >= intervaloLimpiezaMs) {
        ultimaLimpiezaMs = ahoraMs;
        await limpiarExpirados(ahoraMs);
      }

      const ahoraIso = new Date(ahoraMs).toISOString();
      const corteIso = new Date(ahoraMs - ventanaMs).toISOString();
      const resultado = await db.execute<{
        bloqueado_hasta: Date | string | null;
      }>(sql`
        INSERT INTO intentos_acceso (clave, fallos, bloqueado_hasta, actualizado_en)
        VALUES (
          ${clave},
          1,
          CASE
            WHEN 1 >= ${umbral}
            THEN ${ahoraIso}::timestamptz + (${baseMs}::double precision * INTERVAL '1 millisecond')
            ELSE NULL
          END,
          ${ahoraIso}::timestamptz
        )
        ON CONFLICT (clave) DO UPDATE SET
          fallos = CASE
            WHEN intentos_acceso.actualizado_en <= ${corteIso}::timestamptz
              AND (intentos_acceso.bloqueado_hasta IS NULL OR intentos_acceso.bloqueado_hasta <= ${ahoraIso}::timestamptz)
            THEN 1
            ELSE intentos_acceso.fallos + 1
          END,
          bloqueado_hasta = CASE
            WHEN (
              CASE
                WHEN intentos_acceso.actualizado_en <= ${corteIso}::timestamptz
                  AND (intentos_acceso.bloqueado_hasta IS NULL OR intentos_acceso.bloqueado_hasta <= ${ahoraIso}::timestamptz)
                THEN 1
                ELSE intentos_acceso.fallos + 1
              END
            ) >= ${umbral}
            THEN ${ahoraIso}::timestamptz + (
              LEAST(
                ${maxMs}::double precision,
                ${baseMs}::double precision * POWER(
                  2::double precision,
                  LEAST(
                    (
                      CASE
                        WHEN intentos_acceso.actualizado_en <= ${corteIso}::timestamptz
                          AND (intentos_acceso.bloqueado_hasta IS NULL OR intentos_acceso.bloqueado_hasta <= ${ahoraIso}::timestamptz)
                        THEN 1
                        ELSE intentos_acceso.fallos + 1
                      END
                    ) - ${umbral},
                    20
                  )
                )
              ) * INTERVAL '1 millisecond'
            )
            ELSE NULL
          END,
          actualizado_en = ${ahoraIso}::timestamptz
        RETURNING bloqueado_hasta
      `);

      const bloqueadoHasta = resultado.rows[0]?.bloqueado_hasta;
      if (!bloqueadoHasta) return 0;
      const bloqueadoMs =
        bloqueadoHasta instanceof Date
          ? bloqueadoHasta.getTime()
          : new Date(bloqueadoHasta).getTime();
      const esperaMs = bloqueadoMs - ahoraMs;
      return esperaMs > 0 ? Math.ceil(esperaMs / 1000) : 0;
    },
    async limpiar(clave: string): Promise<void> {
      await db.delete(intentosAcceso).where(eq(intentosAcceso.clave, clave));
    },
    limpiarExpirados,
  };
}
