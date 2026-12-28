import type { Usuario } from "@mesa-pos/contracts";
import { and, eq, isNull, ne, notLike, or } from "@mesa-pos/database/orm";
import {
  calcularIndicePin,
  patronPrefijoPin,
  PIN_PEPPER_DEV,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { esErrorUnicoPg } from "../../compartido/errores";

const REGEX_PIN = /^\d{4}$/;

export type UsuarioSesion = Readonly<Usuario>;

export type IdentidadAutenticada = Readonly<{
  usuario: UsuarioSesion;
  credencialHash: string;
}>;

export function validarFormatoPin(pin: string): boolean {
  return REGEX_PIN.test(pin);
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
