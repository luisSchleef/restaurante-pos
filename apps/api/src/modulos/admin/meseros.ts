import {
  LIMITES_CONTRATO,
  type MeseroAdmin,
  type SolicitudCrearMesero,
  type SolicitudEditarMesero,
} from "@mesa-pos/contracts";
import { and, asc, eq, sql } from "@mesa-pos/database/orm";
import {
  calcularIndicePin,
  PIN_PEPPER_DEV,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { ErrorApi, esErrorUnicoPg } from "../../compartido/errores";
import { pinEnUso, revocarSesionesDeUsuario, validarFormatoPin } from "../auth";

const CAMPOS_MESERO = {
  id: usuarios.id,
  nombre: usuarios.nombre,
  activo: usuarios.activo,
  creadoEn: usuarios.creadoEn,
};

const LOCK_PIN_MESEROS = sql`SELECT pg_advisory_xact_lock(1835365217, 1)`;

function serializarMesero(fila: {
  id: string;
  nombre: string;
  activo: boolean;
  creadoEn: Date;
}): MeseroAdmin {
  return {
    id: fila.id,
    nombre: fila.nombre,
    activo: fila.activo,
    creadoEn: fila.creadoEn.toISOString(),
  };
}

export async function listarMeseros(db: Database): Promise<MeseroAdmin[]> {
  const filas = await db
    .select(CAMPOS_MESERO)
    .from(usuarios)
    .where(eq(usuarios.rol, "mesero"))
    .orderBy(asc(usuarios.nombre));
  return filas.map(serializarMesero);
}

export async function crearMesero(
  db: Database,
  datos: SolicitudCrearMesero,
  pepper = PIN_PEPPER_DEV,
): Promise<MeseroAdmin> {
  const nombre = datos.nombre.trim();
  if (!nombre || nombre.length > LIMITES_CONTRATO.nombreMeseroMax) {
    throw new ErrorApi(400, "El nombre debe tener entre 1 y 40 caracteres");
  }
  if (!validarFormatoPin(datos.pin)) {
    throw new ErrorApi(400, "El PIN debe tener exactamente 4 dígitos");
  }
  return db.transaction(async (tx) => {
    await tx.execute(LOCK_PIN_MESEROS);
    if (await pinEnUso(tx, datos.pin, undefined, pepper)) {
      throw new ErrorApi(409, "Ese PIN ya está en uso", "PIN_DUPLICADO");
    }
    const credencialHash = await Bun.password.hash(datos.pin);
    const pinIndice = calcularIndicePin(datos.pin, pepper);
    try {
      const [creado] = await tx
        .insert(usuarios)
        .values({ nombre, rol: "mesero", credencialHash, pinIndice })
        .returning(CAMPOS_MESERO);
      return serializarMesero(creado!);
    } catch (err) {
      if (esErrorUnicoPg(err)) {
        throw new ErrorApi(409, "Ese PIN ya está en uso", "PIN_DUPLICADO");
      }
      throw err;
    }
  });
}

export async function cambiarPinMesero(
  db: Database,
  id: string,
  pin: string,
  ahora = new Date(),
  pepper = PIN_PEPPER_DEV,
): Promise<MeseroAdmin> {
  if (!validarFormatoPin(pin)) {
    throw new ErrorApi(400, "El PIN debe tener exactamente 4 dígitos");
  }
  return db.transaction(async (tx) => {
    await tx.execute(LOCK_PIN_MESEROS);
    const [existente] = await tx
      .select({ id: usuarios.id })
      .from(usuarios)
      .where(and(eq(usuarios.id, id), eq(usuarios.rol, "mesero")));
    if (!existente) throw new ErrorApi(404, "Mesero no encontrado");
    if (await pinEnUso(tx, pin, id, pepper)) {
      throw new ErrorApi(409, "Ese PIN ya está en uso", "PIN_DUPLICADO");
    }
    const credencialHash = await Bun.password.hash(pin);
    const pinIndice = calcularIndicePin(pin, pepper);
    try {
      const [actualizado] = await tx
        .update(usuarios)
        .set({ credencialHash, pinIndice })
        .where(and(eq(usuarios.id, id), eq(usuarios.rol, "mesero")))
        .returning(CAMPOS_MESERO);
      await revocarSesionesDeUsuario(tx, id, ahora);
      return serializarMesero(actualizado!);
    } catch (err) {
      if (esErrorUnicoPg(err)) {
        throw new ErrorApi(409, "Ese PIN ya está en uso", "PIN_DUPLICADO");
      }
      throw err;
    }
  });
}

export async function actualizarMesero(
  db: Database,
  id: string,
  datos: SolicitudEditarMesero,
  ahora = new Date(),
): Promise<MeseroAdmin> {
  const cambios: Partial<{ activo: boolean; nombre: string }> = {};
  if (datos.activo !== undefined) cambios.activo = datos.activo;
  if (datos.nombre !== undefined) {
    const nombre = datos.nombre.trim();
    if (!nombre || nombre.length > LIMITES_CONTRATO.nombreMeseroMax) {
      throw new ErrorApi(400, "El nombre debe tener entre 1 y 40 caracteres");
    }
    cambios.nombre = nombre;
  }
  if (Object.keys(cambios).length === 0) {
    throw new ErrorApi(400, "Sin cambios para aplicar");
  }

  return db.transaction(async (tx) => {
    const [actualizado] = await tx
      .update(usuarios)
      .set(cambios)
      .where(and(eq(usuarios.id, id), eq(usuarios.rol, "mesero")))
      .returning(CAMPOS_MESERO);
    if (!actualizado) throw new ErrorApi(404, "Mesero no encontrado");
    if (cambios.activo === false) {
      await revocarSesionesDeUsuario(tx, id, ahora);
    }
    return serializarMesero(actualizado);
  });
}
