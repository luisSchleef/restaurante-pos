import {
  LIMITES_CONTRATO,
  type Configuracion,
  type SolicitudActualizarConfiguracion,
} from "@mesa-pos/contracts";
import { eq } from "@mesa-pos/database/orm";
import { configuracion, type Database } from "@mesa-pos/database";
import { ErrorApi } from "../../compartido/errores";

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
