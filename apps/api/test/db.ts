import { sql } from "@mesa-pos/database/orm";
import { crearDb, migrar, type Database } from "@mesa-pos/database";
import {
  validarBaseDatosReal,
  validarEntornoDbPruebas,
  type EntornoDbPruebas,
  type ValidacionDbPruebas,
} from "@mesa-pos/database/test-db";

export const TABLAS_PRUEBA = [
  "pruebas_impresion",
  "estado_conector_impresion",
  "configuracion_impresion",
  "intentos_acceso",
  "configuracion",
  "operaciones",
  "comandas",
  "pagos",
  "detalle_pedido",
  "pedidos",
  "cuentas",
  "sesiones",
  "productos",
  "mesas",
  "usuarios",
] as const;

const SQL_TRUNCATE_PRUEBAS = sql.raw(
  `TRUNCATE ${TABLAS_PRUEBA.join(", ")} CASCADE`,
);

export type OperacionesDbPruebas = {
  consultarBaseActual: () => Promise<string | null | undefined>;
  migrar: () => Promise<void>;
  limpiar: () => Promise<void>;
  cerrar: () => Promise<void>;
};

export type ControlDbPruebas = {
  readonly baseDatos: string;
  verificarDestinoReal: () => Promise<string>;
  preparar: () => Promise<void>;
  limpiar: () => Promise<void>;
  cerrar: () => Promise<void>;
};

export type ContextoDbPruebas = ControlDbPruebas & {
  readonly db: Database;
};

export async function obtenerBaseDatosActual(db: Database): Promise<string> {
  const resultado = await db.execute<{ nombre: string }>(
    sql`SELECT current_database() AS nombre`,
  );
  const fila = resultado.rows[0];
  return typeof fila?.nombre === "string" ? fila.nombre : "";
}

function construirControl(
  validacionInicial: ValidacionDbPruebas,
  ops: OperacionesDbPruebas,
  env: EntornoDbPruebas,
): ControlDbPruebas {
  let cerrada = false;

  async function verificarDestinoReal(): Promise<string> {
    const validacionActual = validarEntornoDbPruebas(env);
    if (
      validacionActual.url !== validacionInicial.url ||
      validacionActual.baseDatos !== validacionInicial.baseDatos
    ) {
      throw new Error(
        `TEST_DATABASE_URL cambió tras abrir la conexión ("${validacionInicial.baseDatos}" -> "${validacionActual.baseDatos}"); operación destructiva cancelada`,
      );
    }
    return validarBaseDatosReal(
      await ops.consultarBaseActual(),
      validacionActual,
    );
  }

  return {
    baseDatos: validacionInicial.baseDatos,
    verificarDestinoReal,
    async preparar() {
      await verificarDestinoReal();
      await ops.migrar();
    },
    async limpiar() {
      await verificarDestinoReal();
      await ops.limpiar();
    },
    async cerrar() {
      if (cerrada) return;
      cerrada = true;
      await ops.cerrar();
    },
  };
}

export function crearControlDbPruebas(
  abrir: (url: string) => OperacionesDbPruebas,
  env: EntornoDbPruebas = process.env,
): ControlDbPruebas {
  const validacionInicial = validarEntornoDbPruebas(env);
  return construirControl(validacionInicial, abrir(validacionInicial.url), env);
}

export function crearDbPruebas(
  env: EntornoDbPruebas = process.env,
): ContextoDbPruebas {
  const validacionInicial = validarEntornoDbPruebas(env);
  const conn = crearDb(validacionInicial.url);
  const control = construirControl(
    validacionInicial,
    {
      consultarBaseActual: () => obtenerBaseDatosActual(conn.db),
      migrar: () => migrar(conn.db),
      limpiar: async () => {
        await conn.db.execute(SQL_TRUNCATE_PRUEBAS);
      },
      cerrar: () => conn.cerrar(),
    },
    env,
  );
  return { db: conn.db, ...control };
}
