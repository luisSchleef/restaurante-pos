import {
  LIMITES_CONTRATO,
  type ProductoDto,
  type SolicitudCrearProducto,
  type SolicitudEditarProducto,
} from "@mesa-pos/contracts";
import { asc, eq } from "@mesa-pos/database/orm";
import { productos, type Database } from "@mesa-pos/database";
import { ErrorApi } from "../../compartido/errores";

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
