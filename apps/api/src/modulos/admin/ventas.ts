import type { ReporteVentas } from "@mesa-pos/contracts";
import { and, desc, eq, gte, lt, sql } from "@mesa-pos/database/orm";
import {
  cuentas,
  mesas,
  pagos,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { ErrorApi } from "../../compartido/errores";

const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;

function validarFecha(fecha: string) {
  if (!REGEX_FECHA.test(fecha)) {
    throw new ErrorApi(400, "Fecha inválida, usa AAAA-MM-DD", "FECHA_INVALIDA");
  }
  const [y, m, d] = fecha.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m! - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new ErrorApi(400, "Fecha inexistente", "FECHA_INVALIDA");
  }
}

export async function consultarVentasPorFecha(
  db: Database,
  fecha: string,
  zonaHoraria = process.env.TZ_LOCAL || "America/Santiago",
): Promise<ReporteVentas> {
  validarFecha(fecha);

  const filas = await db
    .select({
      id: pagos.id,
      cuentaId: pagos.cuentaId,
      mesaNumero: pagos.mesaNumero,
      mesaNombre: mesas.nombre,
      medio: pagos.medio,
      importe: pagos.importe,
      cobradoEn: pagos.cobradoEn,
      cobradoPorId: pagos.cobradoPor,
      cobradoPorNombre: usuarios.nombre,
    })
    .from(pagos)
    .innerJoin(usuarios, eq(pagos.cobradoPor, usuarios.id))
    .innerJoin(cuentas, eq(pagos.cuentaId, cuentas.id))
    .innerJoin(mesas, eq(cuentas.mesaId, mesas.id))
    .where(
      and(
        gte(
          pagos.cobradoEn,
          sql`(${fecha}::timestamp AT TIME ZONE ${zonaHoraria})`,
        ),
        lt(
          pagos.cobradoEn,
          sql`((${fecha}::date + 1)::timestamp AT TIME ZONE ${zonaHoraria})`,
        ),
      ),
    )
    .orderBy(desc(pagos.cobradoEn));

  const porMedio = { efectivo: 0, debito: 0, transferencia: 0 };
  let total = 0;
  for (const fila of filas) {
    total += fila.importe;
    porMedio[fila.medio] += fila.importe;
  }

  return {
    fecha,
    zonaHoraria,
    total,
    porMedio,
    pagos: filas.map((f) => ({
      id: f.id,
      cuentaId: f.cuentaId,
      mesaNumero: f.mesaNumero,
      mesaNombre: f.mesaNombre ?? null,
      medio: f.medio,
      importe: f.importe,
      cobradoEn: f.cobradoEn.toISOString(),
      responsable: { id: f.cobradoPorId, nombre: f.cobradoPorNombre },
    })),
  };
}
