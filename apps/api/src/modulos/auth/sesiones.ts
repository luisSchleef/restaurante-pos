import { randomBytes } from "node:crypto";
import type { Usuario } from "@mesa-pos/contracts";
import {
  and,
  eq,
  gt,
  isNull,
  lte,
  ne,
  notLike,
  or,
  sql,
} from "@mesa-pos/database/orm";
import {
  calcularIndicePin,
  intentosAcceso,
  patronPrefijoPin,
  PIN_PEPPER_DEV,
  sesiones,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { esErrorUnicoPg } from "../../compartido/errores";

export const NOMBRE_COOKIE = "mesa_pos_sesion";
export const TTL_SESION_MS = 12 * 60 * 60 * 1000;
const REGEX_PIN = /^\d{4}$/;

export type UsuarioSesion = Readonly<Usuario>;

export type IdentidadAutenticada = Readonly<{
  usuario: UsuarioSesion;
  credencialHash: string;
}>;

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

export function validarFormatoPin(pin: string): boolean {
  return REGEX_PIN.test(pin);
}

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

export function crearLimitadorIntentos(opciones?: OpcionesLimitadorIntentos) {
  const umbral = opciones?.umbral ?? UMBRAL_DEFECTO;
  const baseMs = opciones?.baseMs ?? BASE_ESPERA_MS;
  const maxMs = opciones?.maxMs ?? MAX_ESPERA_MS;
  const ventanaMs = opciones?.ventanaMs ?? VENTANA_EXPIRACION_MS;
  const estado = new Map<
    string,
    { fallos: number; bloqueadoHasta: number; actualizadoEn: number }
  >();

  return {
    segundosEspera(clave: string, ahoraMs: number): number {
      const actual = estado.get(clave);
      if (!actual || actual.bloqueadoHasta <= ahoraMs) return 0;
      return Math.ceil((actual.bloqueadoHasta - ahoraMs) / 1000);
    },
    registrarFallo(clave: string, ahoraMs: number): number {
      if (estado.size > 1000) {
        for (const [k, v] of estado) {
          if (
            v.bloqueadoHasta <= ahoraMs &&
            ahoraMs - v.actualizadoEn >= ventanaMs
          ) {
            estado.delete(k);
          }
        }
      }
      const prev = estado.get(clave);
      const expirado =
        prev !== undefined &&
        prev.bloqueadoHasta <= ahoraMs &&
        ahoraMs - prev.actualizadoEn >= ventanaMs;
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
    limpiarExpirados(ahoraMs: number): number {
      let eliminados = 0;
      for (const [k, v] of estado) {
        if (
          v.bloqueadoHasta <= ahoraMs &&
          ahoraMs - v.actualizadoEn >= ventanaMs
        ) {
          estado.delete(k);
          eliminados++;
        }
      }
      return eliminados;
    },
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

function sinIndicePinVigente(pepper: string) {
  return or(
    isNull(usuarios.pinIndice),
    notLike(usuarios.pinIndice, patronPrefijoPin(pepper)),
  );
}

function candidatosMigracionPin(indice: string, pepper: string) {
  return or(eq(usuarios.pinIndice, indice), sinIndicePinVigente(pepper));
}

function construirIdentidadAutenticada(fila: {
  id: string;
  nombre: string;
  rol: UsuarioSesion["rol"];
  credencialHash: string;
}): IdentidadAutenticada {
  return {
    usuario: {
      id: fila.id,
      nombre: fila.nombre,
      rol: fila.rol,
    },
    credencialHash: fila.credencialHash,
  };
}

export async function autenticarPin(
  db: Database,
  pin: string,
  pepper = PIN_PEPPER_DEV,
): Promise<IdentidadAutenticada | null> {
  if (!validarFormatoPin(pin)) return null;
  const indice = calcularIndicePin(pin, pepper);

  const [indexado] = await db
    .select({
      id: usuarios.id,
      nombre: usuarios.nombre,
      rol: usuarios.rol,
      credencialHash: usuarios.credencialHash,
    })
    .from(usuarios)
    .where(
      and(
        eq(usuarios.rol, "mesero"),
        eq(usuarios.activo, true),
        eq(usuarios.pinIndice, indice),
      ),
    )
    .limit(1);

  if (indexado) {
    if (await Bun.password.verify(pin, indexado.credencialHash)) {
      return construirIdentidadAutenticada(indexado);
    }
    return null;
  }

  // Incluye pin_indice = indice en la misma lectura para no perder filas migradas concurrentemente.
  const candidatos = await db
    .select({
      id: usuarios.id,
      nombre: usuarios.nombre,
      rol: usuarios.rol,
      credencialHash: usuarios.credencialHash,
      pinIndice: usuarios.pinIndice,
    })
    .from(usuarios)
    .where(
      and(
        eq(usuarios.rol, "mesero"),
        eq(usuarios.activo, true),
        candidatosMigracionPin(indice, pepper),
      ),
    );

  const yaIndexado = candidatos.find((m) => m.pinIndice === indice);
  if (yaIndexado) {
    if (await Bun.password.verify(pin, yaIndexado.credencialHash)) {
      return construirIdentidadAutenticada(yaIndexado);
    }
    return null;
  }

  for (const m of candidatos) {
    if (await Bun.password.verify(pin, m.credencialHash)) {
      try {
        await db
          .update(usuarios)
          .set({ pinIndice: indice })
          .where(
            and(
              eq(usuarios.id, m.id),
              eq(usuarios.credencialHash, m.credencialHash),
              sinIndicePinVigente(pepper),
            ),
          );
      } catch (err) {
        if (!esErrorUnicoPg(err)) throw err;
      }
      return construirIdentidadAutenticada(m);
    }
  }
  return null;
}

export async function pinEnUso(
  db: Pick<Database, "select">,
  pin: string,
  excluirUsuarioId?: string,
  pepper = PIN_PEPPER_DEV,
): Promise<boolean> {
  const baseFiltro = excluirUsuarioId
    ? and(eq(usuarios.rol, "mesero"), ne(usuarios.id, excluirUsuarioId))
    : eq(usuarios.rol, "mesero");

  const indice = calcularIndicePin(pin, pepper);
  const [indexado] = await db
    .select({ credencialHash: usuarios.credencialHash })
    .from(usuarios)
    .where(and(baseFiltro, eq(usuarios.pinIndice, indice)))
    .limit(1);

  if (indexado && (await Bun.password.verify(pin, indexado.credencialHash))) {
    return true;
  }

  const candidatos = await db
    .select({
      credencialHash: usuarios.credencialHash,
      pinIndice: usuarios.pinIndice,
    })
    .from(usuarios)
    .where(
      and(
        baseFiltro,
        indexado
          ? sinIndicePinVigente(pepper)
          : candidatosMigracionPin(indice, pepper),
      ),
    );

  if (!indexado) {
    const yaIndexado = candidatos.find((m) => m.pinIndice === indice);
    if (
      yaIndexado &&
      (await Bun.password.verify(pin, yaIndexado.credencialHash))
    ) {
      return true;
    }
  }

  for (const m of candidatos) {
    if (m.pinIndice === indice) continue;
    if (await Bun.password.verify(pin, m.credencialHash)) return true;
  }
  return false;
}

export async function autenticarAdmin(
  db: Database,
  usuario: string,
  clave: string,
): Promise<IdentidadAutenticada | null> {
  const limpio = usuario.trim();
  if (!limpio || !clave) return null;
  const [admin] = await db
    .select({
      id: usuarios.id,
      nombre: usuarios.nombre,
      rol: usuarios.rol,
      credencialHash: usuarios.credencialHash,
    })
    .from(usuarios)
    .where(
      and(
        eq(usuarios.rol, "administrador"),
        eq(usuarios.usuario, limpio),
        eq(usuarios.activo, true),
      ),
    );
  if (!admin) return null;
  const valido = await Bun.password.verify(clave, admin.credencialHash);
  return valido ? construirIdentidadAutenticada(admin) : null;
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
