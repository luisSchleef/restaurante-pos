import {
  LIMITES_CONTRATO,
  type SolicitudCambiarClaveAdmin,
} from "@mesa-pos/contracts";
import { and, eq } from "@mesa-pos/database/orm";
import { usuarios, type Database } from "@mesa-pos/database";
import { ErrorApi } from "../../compartido/errores";
import { revocarSesionesDeUsuario } from "../auth";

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
