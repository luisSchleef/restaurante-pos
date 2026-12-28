import {
  LIMITES_CONTRATO,
  type MesaAdminDto,
  type SolicitudEditarMesa,
} from "@mesa-pos/contracts";
import { and, asc, eq } from "@mesa-pos/database/orm";
import { cuentas, mesas, type Database } from "@mesa-pos/database";
import { ErrorApi, esErrorUnicoPg } from "../../compartido/errores";

const CAMPOS_MESA = {
  id: mesas.id,
  numero: mesas.numero,
  nombre: mesas.nombre,
  activa: mesas.activa,
  creadoEn: mesas.creadoEn,
};

function serializarMesaAdmin(
  fila: {
    id: string;
    numero: number;
    nombre: string | null;
    activa: boolean;
    creadoEn: Date;
  },
  tieneCuentaAbierta: boolean,
): MesaAdminDto {
  return {
    id: fila.id,
    numero: fila.numero,
    nombre: fila.nombre ?? null,
    activa: fila.activa,
    tieneCuentaAbierta,
    creadoEn: fila.creadoEn.toISOString(),
  };
}

function normalizarNombreOpcional(
  valor: string | null | undefined,
): string | null {
  if (valor === null || valor === undefined) return null;
  const limpio = valor.trim();
  if (limpio.length > LIMITES_CONTRATO.nombreMesaMax) {
    throw new ErrorApi(
      400,
      "El nombre de la mesa no puede superar 40 caracteres",
    );
  }
  return limpio || null;
}

export async function listarMesasAdmin(db: Database): Promise<MesaAdminDto[]> {
  const todas = await db
    .select(CAMPOS_MESA)
    .from(mesas)
    .orderBy(asc(mesas.numero));
  const abiertas = await db
    .select({ mesaId: cuentas.mesaId })
    .from(cuentas)
    .where(eq(cuentas.abierta, true));
  const ocupadas = new Set(abiertas.map((c) => c.mesaId));
  return todas.map((m) => serializarMesaAdmin(m, ocupadas.has(m.id)));
}

export async function crearMesa(
  db: Database,
  numero: number,
  nombre?: string | null,
): Promise<MesaAdminDto> {
  if (
    !Number.isSafeInteger(numero) ||
    numero < 1 ||
    numero > LIMITES_CONTRATO.mesaNumeroMax
  ) {
    throw new ErrorApi(400, "Número de mesa entero positivo requerido");
  }
  const nombreLimpio = normalizarNombreOpcional(nombre);
  try {
    const [creada] = await db
      .insert(mesas)
      .values({ numero, nombre: nombreLimpio })
      .returning(CAMPOS_MESA);
    return serializarMesaAdmin(creada!, false);
  } catch (err) {
    if (esErrorUnicoPg(err)) {
      throw new ErrorApi(
        409,
        "Ya existe una mesa con ese número",
        "MESA_DUPLICADA",
      );
    }
    throw err;
  }
}

export async function actualizarMesa(
  db: Database,
  id: string,
  datos: SolicitudEditarMesa,
): Promise<MesaAdminDto> {
  const cambios: Partial<{ activa: boolean; nombre: string | null }> = {};
  if (datos.activa !== undefined) cambios.activa = datos.activa;
  if (datos.nombre !== undefined) {
    cambios.nombre = normalizarNombreOpcional(datos.nombre);
  }
  if (Object.keys(cambios).length === 0) {
    throw new ErrorApi(400, "Sin cambios para aplicar");
  }

  return db.transaction(async (tx) => {
    const [mesa] = await tx
      .select({ id: mesas.id })
      .from(mesas)
      .where(eq(mesas.id, id))
      .for("update");
    if (!mesa) throw new ErrorApi(404, "Mesa no encontrada");

    const [abierta] = await tx
      .select({ id: cuentas.id })
      .from(cuentas)
      .where(and(eq(cuentas.mesaId, id), eq(cuentas.abierta, true)));

    if (cambios.activa === false && abierta) {
      throw new ErrorApi(
        409,
        "Cierra la cuenta abierta antes de desactivar la mesa",
        "MESA_CON_CUENTA_ABIERTA",
      );
    }

    const [actualizada] = await tx
      .update(mesas)
      .set(cambios)
      .where(eq(mesas.id, id))
      .returning(CAMPOS_MESA);
    return serializarMesaAdmin(actualizada!, Boolean(abierta));
  });
}
