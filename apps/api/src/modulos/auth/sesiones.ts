import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "@mesa-pos/database/orm";
import { sesiones, usuarios, type Database } from "@mesa-pos/database";
import type { IdentidadAutenticada, UsuarioSesion } from "./credenciales";

export const NOMBRE_COOKIE = "mesa_pos_sesion";
export const TTL_SESION_MS = 12 * 60 * 60 * 1000;

export function hashToken(token: string): string {
  return new Bun.CryptoHasher("sha256").update(token).digest("hex");
}

export function leerCookieSesion(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const parte of cookieHeader.split(";")) {
    const idx = parte.indexOf("=");
    if (idx === -1) continue;
    if (parte.slice(0, idx).trim() !== NOMBRE_COOKIE) continue;
    const valor = parte.slice(idx + 1).trim();
    if (!valor) return null;
    try {
      return decodeURIComponent(valor);
    } catch {
      return null;
    }
  }
  return null;
}

export function serializarCookieSesion(
  valor: string,
  opciones: { maxAge: number; secure: boolean },
): string {
  const partes = [
    `${NOMBRE_COOKIE}=${encodeURIComponent(valor)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${opciones.maxAge}`,
  ];
  if (opciones.secure) partes.push("Secure");
  return partes.join("; ");
}

export async function crearSesion(
  db: Database,
  usuarioId: string,
  ahora = new Date(),
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.insert(sesiones).values({
    usuarioId,
    tokenHash: hashToken(token),
    creadoEn: ahora,
    expiraEn: new Date(ahora.getTime() + TTL_SESION_MS),
  });
  return token;
}

export async function crearSesionAutenticada(
  db: Database,
  identidad: IdentidadAutenticada,
  ahora = new Date(),
): Promise<string | null> {
  const token = randomBytes(32).toString("base64url");
  return db.transaction(async (tx) => {
    // FOR SHARE se serializa con FOR NO KEY UPDATE de cambio de PIN o desactivación.
    const [vigente] = await tx
      .select({ id: usuarios.id })
      .from(usuarios)
      .where(
        and(
          eq(usuarios.id, identidad.usuario.id),
          eq(usuarios.rol, identidad.usuario.rol),
          eq(usuarios.activo, true),
          eq(usuarios.credencialHash, identidad.credencialHash),
        ),
      )
      .for("share")
      .limit(1);

    if (!vigente) return null;

    await tx.insert(sesiones).values({
      usuarioId: identidad.usuario.id,
      tokenHash: hashToken(token),
      creadoEn: ahora,
      expiraEn: new Date(ahora.getTime() + TTL_SESION_MS),
    });
    return token;
  });
}

export async function obtenerUsuarioDeSesion(
  db: Database,
  token: string,
  ahora = new Date(),
): Promise<UsuarioSesion | null> {
  const [row] = await db
    .select({
      id: usuarios.id,
      nombre: usuarios.nombre,
      rol: usuarios.rol,
    })
    .from(sesiones)
    .innerJoin(usuarios, eq(sesiones.usuarioId, usuarios.id))
    .where(
      and(
        eq(sesiones.tokenHash, hashToken(token)),
        isNull(sesiones.revocadaEn),
        gt(sesiones.expiraEn, ahora),
        eq(usuarios.activo, true),
      ),
    );
  return row ?? null;
}

export async function revocarSesion(
  db: Database,
  token: string,
  ahora = new Date(),
): Promise<void> {
  await db
    .update(sesiones)
    .set({ revocadaEn: ahora })
    .where(
      and(
        eq(sesiones.tokenHash, hashToken(token)),
        isNull(sesiones.revocadaEn),
      ),
    );
}

export async function revocarSesionesDeUsuario(
  db: Pick<Database, "update">,
  usuarioId: string,
  ahora = new Date(),
): Promise<void> {
  await db
    .update(sesiones)
    .set({ revocadaEn: ahora })
    .where(and(eq(sesiones.usuarioId, usuarioId), isNull(sesiones.revocadaEn)));
}
