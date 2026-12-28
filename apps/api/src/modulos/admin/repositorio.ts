import {
  LIMITES_CONTRATO,
  type Configuracion,
  type MesaAdminDto,
  type MeseroAdmin,
  type ProductoDto,
  type ReporteVentas,
  type SolicitudActualizarConfiguracion,
  type SolicitudCambiarClaveAdmin,
  type SolicitudCrearMesero,
  type SolicitudCrearProducto,
  type SolicitudEditarMesa,
  type SolicitudEditarMesero,
  type SolicitudEditarProducto,
} from "@mesa-pos/contracts";
import { and, asc, desc, eq, gte, lt, sql } from "@mesa-pos/database/orm";
import {
  calcularIndicePin,
  configuracion,
  cuentas,
  mesas,
  pagos,
  PIN_PEPPER_DEV,
  productos,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { ErrorApi, esErrorUnicoPg } from "../../compartido/errores";
import { pinEnUso, revocarSesionesDeUsuario, validarFormatoPin } from "../auth";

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

const CAMPOS_PRODUCTO = {
  id: productos.id,
  nombre: productos.nombre,
  precio: productos.precio,
  activo: productos.activo,
  creadoEn: productos.creadoEn,
};

function serializarProducto(fila: {
  id: string;
  nombre: string;
  precio: number;
  activo: boolean;
  creadoEn: Date;
}): ProductoDto {
  return {
    id: fila.id,
    nombre: fila.nombre,
    precio: fila.precio,
    activo: fila.activo,
    creadoEn: fila.creadoEn.toISOString(),
  };
}

export async function listarProductos(
  db: Database,
  soloActivos = false,
): Promise<ProductoDto[]> {
  const filas = soloActivos
    ? await db
        .select(CAMPOS_PRODUCTO)
        .from(productos)
        .where(eq(productos.activo, true))
        .orderBy(asc(productos.nombre))
    : await db
        .select(CAMPOS_PRODUCTO)
        .from(productos)
        .orderBy(asc(productos.nombre));
  return filas.map(serializarProducto);
}

export async function crearProducto(
  db: Database,
  datos: SolicitudCrearProducto,
): Promise<ProductoDto> {
  const nombre = datos.nombre.trim();
  if (
    !nombre ||
    nombre.length > LIMITES_CONTRATO.nombreProductoMax ||
    !Number.isSafeInteger(datos.precio) ||
    datos.precio < 1 ||
    datos.precio > LIMITES_CONTRATO.precioMax
  ) {
    throw new ErrorApi(
      400,
      `Nombre (1-${LIMITES_CONTRATO.nombreProductoMax} caracteres) y precio entero positivo requeridos`,
    );
  }
  const [creado] = await db
    .insert(productos)
    .values({ nombre, precio: datos.precio })
    .returning(CAMPOS_PRODUCTO);
  return serializarProducto(creado!);
}

export async function editarProducto(
  db: Database,
  id: string,
  datos: SolicitudEditarProducto,
): Promise<ProductoDto> {
  const cambios: Partial<typeof productos.$inferInsert> = {};
  if (datos.nombre !== undefined) {
    const nombre = datos.nombre.trim();
    if (!nombre || nombre.length > LIMITES_CONTRATO.nombreProductoMax) {
      throw new ErrorApi(400, "Nombre inválido");
    }
    cambios.nombre = nombre;
  }
  if (datos.precio !== undefined) {
    if (
      !Number.isSafeInteger(datos.precio) ||
      datos.precio < 1 ||
      datos.precio > LIMITES_CONTRATO.precioMax
    ) {
      throw new ErrorApi(400, "Precio entero positivo requerido");
    }
    cambios.precio = datos.precio;
  }
  if (datos.activo !== undefined) cambios.activo = datos.activo;
  if (Object.keys(cambios).length === 0) {
    throw new ErrorApi(400, "Sin cambios para aplicar");
  }

  const [actualizado] = await db
    .update(productos)
    .set(cambios)
    .where(eq(productos.id, id))
    .returning(CAMPOS_PRODUCTO);
  if (!actualizado) throw new ErrorApi(404, "Producto no encontrado");
  return serializarProducto(actualizado);
}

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

const CAMPOS_MESERO = {
  id: usuarios.id,
  nombre: usuarios.nombre,
  activo: usuarios.activo,
  creadoEn: usuarios.creadoEn,
};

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

const LOCK_PIN_MESEROS = sql`SELECT pg_advisory_xact_lock(1835365217, 1)`;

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

const NOMBRE_RESTAURANTE_DEFECTO = "Restaurante";

export async function obtenerConfiguracion(
  db: Database,
  zonaHoraria = "America/Santiago",
): Promise<Configuracion> {
  const [fila] = await db
    .select({ nombreRestaurante: configuracion.nombreRestaurante })
    .from(configuracion)
    .where(eq(configuracion.id, 1));
  return {
    nombreRestaurante: fila?.nombreRestaurante || NOMBRE_RESTAURANTE_DEFECTO,
    zonaHoraria,
  };
}

export async function actualizarConfiguracion(
  db: Database,
  datos: SolicitudActualizarConfiguracion,
  ahora = new Date(),
  zonaHoraria = "America/Santiago",
): Promise<Configuracion> {
  const nombre = datos.nombreRestaurante.trim();
  if (!nombre || nombre.length > LIMITES_CONTRATO.nombreRestauranteMax) {
    throw new ErrorApi(
      400,
      "El nombre del restaurante debe tener entre 1 y 60 caracteres",
      "DATOS_INVALIDOS",
    );
  }
  const [fila] = await db
    .insert(configuracion)
    .values({ id: 1, nombreRestaurante: nombre, actualizadoEn: ahora })
    .onConflictDoUpdate({
      target: configuracion.id,
      set: { nombreRestaurante: nombre, actualizadoEn: ahora },
    })
    .returning({ nombreRestaurante: configuracion.nombreRestaurante });
  return { nombreRestaurante: fila!.nombreRestaurante, zonaHoraria };
}

export function validarCambioClaveAdmin(
  datos: SolicitudCambiarClaveAdmin,
): void {
  if (!datos.claveActual) {
    throw new ErrorApi(400, "Ingresa tu contraseña actual", "CLAVE_INVALIDA");
  }
  if (
    !datos.claveNueva.trim() ||
    datos.claveNueva.length < LIMITES_CONTRATO.claveAdminMin ||
    datos.claveNueva.length > LIMITES_CONTRATO.claveAdminMax
  ) {
    throw new ErrorApi(
      400,
      `La nueva contraseña debe tener entre ${LIMITES_CONTRATO.claveAdminMin} y ${LIMITES_CONTRATO.claveAdminMax} caracteres`,
      "CLAVE_INVALIDA",
    );
  }
  if (datos.claveNueva === datos.claveActual) {
    throw new ErrorApi(
      400,
      "La nueva contraseña debe ser distinta a la actual",
      "CLAVE_SIN_CAMBIOS",
    );
  }
}

export async function cambiarClaveAdmin(
  db: Database,
  adminId: string,
  datos: SolicitudCambiarClaveAdmin,
  ahora = new Date(),
): Promise<{ ok: true } | { ok: false }> {
  validarCambioClaveAdmin(datos);

  const [admin] = await db
    .select({
      id: usuarios.id,
      credencialHash: usuarios.credencialHash,
    })
    .from(usuarios)
    .where(
      and(
        eq(usuarios.id, adminId),
        eq(usuarios.rol, "administrador"),
        eq(usuarios.activo, true),
      ),
    )
    .limit(1);

  if (!admin) {
    throw new ErrorApi(401, "Sesión inválida o expirada", "NO_AUTENTICADO");
  }

  const coincide = await Bun.password.verify(
    datos.claveActual,
    admin.credencialHash,
  );
  if (!coincide) {
    return { ok: false };
  }

  const nuevoHash = await Bun.password.hash(datos.claveNueva);

  return db.transaction(async (tx) => {
    const [actualizado] = await tx
      .update(usuarios)
      .set({ credencialHash: nuevoHash })
      .where(
        and(
          eq(usuarios.id, adminId),
          eq(usuarios.rol, "administrador"),
          eq(usuarios.activo, true),
          eq(usuarios.credencialHash, admin.credencialHash),
        ),
      )
      .returning({ id: usuarios.id });

    if (!actualizado) {
      throw new ErrorApi(401, "Sesión inválida o expirada", "NO_AUTENTICADO");
    }

    await revocarSesionesDeUsuario(tx, adminId, ahora);
    return { ok: true as const };
  });
}
