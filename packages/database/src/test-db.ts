export const SUFIJO_BASE_PRUEBAS = "_test";
export const MAX_BYTES_NOMBRE_DB = 63;

export type EntornoDbPruebas = Readonly<Record<string, string | undefined>>;

export type ValidacionDbPruebas = {
  url: string;
  baseDatos: string;
  nombresProhibidos: ReadonlySet<string>;
};

const PROTOCOLOS_POSTGRES = new Set(["postgres:", "postgresql:"]);
const NOMBRE_BASE_PRUEBAS_RE = /^[a-z0-9][a-z0-9_-]*_test$/;
const PARAMETROS_DB = new Set(["dbname", "database", "db"]);
const PARAMETROS_REDEFINICION_PROHIBIDOS = new Set([
  ...PARAMETROS_DB,
  "host",
  "hostaddr",
  "port",
  "service",
  "servicefile",
]);

export function esNombreBasePruebas(nombre: string): boolean {
  return (
    Buffer.byteLength(nombre, "utf8") <= MAX_BYTES_NOMBRE_DB &&
    NOMBRE_BASE_PRUEBAS_RE.test(nombre)
  );
}

function parsearUrlPostgres(
  rawUrl: string,
  etiqueta: string,
  permitirSinHost = false,
): { url: URL; rawPath: string } {
  const normalizada = permitirSinHost
    ? rawUrl.replace(
        /^(postgres(?:ql)?):\/\/([^/?#@]*@)\//i,
        "$1://$2localhost/",
      )
    : rawUrl;
  let url: URL;
  try {
    url = new URL(normalizada);
  } catch {
    throw new Error(`${etiqueta} no es una URL PostgreSQL válida`);
  }
  if (!PROTOCOLOS_POSTGRES.has(url.protocol.toLowerCase())) {
    throw new Error(
      `${etiqueta} debe usar el protocolo postgres:// o postgresql://`,
    );
  }
  if (!permitirSinHost && !url.hostname) {
    throw new Error(`${etiqueta} debe incluir un host explícito`);
  }
  if (url.port) {
    const numero = Number(url.port);
    if (!/^\d+$/.test(url.port) || numero < 1 || numero > 65535) {
      throw new Error(`${etiqueta} contiene un puerto inválido`);
    }
  }
  const rawPath = url.pathname.startsWith("/")
    ? url.pathname.slice(1)
    : url.pathname;
  if (rawPath.includes("/")) {
    throw new Error(
      `${etiqueta} debe indicar únicamente el nombre de la base de datos en la ruta`,
    );
  }
  return { url, rawPath };
}

function obtenerNombresProhibidos(env: EntornoDbPruebas): ReadonlySet<string> {
  const nombres = new Set<string>();
  const mainUrl = env.DATABASE_URL?.trim();
  if (mainUrl) {
    const { url, rawPath } = parsearUrlPostgres(mainUrl, "DATABASE_URL", true);
    let encontrados = 0;
    if (rawPath) {
      let decodificado: string;
      try {
        decodificado = decodeURIComponent(rawPath).trim();
      } catch {
        throw new Error(
          "DATABASE_URL contiene un nombre de base de datos con codificación inválida",
        );
      }
      if (decodificado) {
        nombres.add(decodificado.toLowerCase());
        encontrados++;
      }
    }
    for (const [clave, valor] of url.searchParams.entries()) {
      if (PARAMETROS_DB.has(clave.toLowerCase()) && valor.trim()) {
        nombres.add(valor.trim().toLowerCase());
        encontrados++;
      }
    }
    if (encontrados === 0) {
      throw new Error("DATABASE_URL debe incluir un nombre de base de datos");
    }
  }
  const postgresDb = env.POSTGRES_DB?.trim();
  if (postgresDb) {
    nombres.add(postgresDb.toLowerCase());
  }
  return nombres;
}

export function validarEntornoDbPruebas(
  env: EntornoDbPruebas = process.env,
): ValidacionDbPruebas {
  const testUrl = env.TEST_DATABASE_URL?.trim();
  if (!testUrl) {
    throw new Error(
      "Define TEST_DATABASE_URL explícitamente apuntando a una base dedicada con sufijo _test (nunca se usa DATABASE_URL)",
    );
  }

  const { url, rawPath: baseDatos } = parsearUrlPostgres(
    testUrl,
    "TEST_DATABASE_URL",
  );

  for (const clave of url.searchParams.keys()) {
    if (PARAMETROS_REDEFINICION_PROHIBIDOS.has(clave.toLowerCase())) {
      throw new Error(
        `TEST_DATABASE_URL no permite parámetros de redefinición ambiguos ("${clave}")`,
      );
    }
  }

  if (!baseDatos) {
    throw new Error(
      "TEST_DATABASE_URL debe incluir un nombre de base de datos explícito",
    );
  }
  if (Buffer.byteLength(baseDatos, "utf8") > MAX_BYTES_NOMBRE_DB) {
    throw new Error(
      `El nombre de base de pruebas excede el máximo de ${MAX_BYTES_NOMBRE_DB} bytes de PostgreSQL`,
    );
  }
  if (
    baseDatos.length <= SUFIJO_BASE_PRUEBAS.length ||
    !baseDatos.endsWith(SUFIJO_BASE_PRUEBAS)
  ) {
    throw new Error(
      `TEST_DATABASE_URL debe apuntar a una base dedicada con sufijo "${SUFIJO_BASE_PRUEBAS}" (recibido: "${baseDatos}")`,
    );
  }
  if (!esNombreBasePruebas(baseDatos)) {
    throw new Error(
      `Nombre de base de pruebas no permitido ("${baseDatos}"); usa un nombre simple en minúsculas ASCII, números, "_" o "-" con sufijo "${SUFIJO_BASE_PRUEBAS}"`,
    );
  }

  const nombresProhibidos = obtenerNombresProhibidos(env);
  if (nombresProhibidos.has(baseDatos)) {
    throw new Error(
      `TEST_DATABASE_URL usa la base "${baseDatos}", que coincide con la base principal configurada en DATABASE_URL/POSTGRES_DB; usa una base dedicada distinta`,
    );
  }

  return { url: testUrl, baseDatos, nombresProhibidos };
}

export function validarBaseDatosReal(
  baseReal: string | null | undefined,
  validacion: Pick<ValidacionDbPruebas, "baseDatos" | "nombresProhibidos">,
): string {
  const nombre = typeof baseReal === "string" ? baseReal.trim() : "";

  if (!nombre) {
    throw new Error(
      "No se pudo verificar current_database() en PostgreSQL; operación destructiva cancelada",
    );
  }
  if (!esNombreBasePruebas(nombre)) {
    throw new Error(
      `La base real conectada ("${nombre}") no es una base de pruebas válida con sufijo "${SUFIJO_BASE_PRUEBAS}"; operación destructiva cancelada`,
    );
  }
  if (nombre !== validacion.baseDatos) {
    throw new Error(
      `La base real conectada ("${nombre}") no coincide con TEST_DATABASE_URL ("${validacion.baseDatos}"); operación destructiva cancelada`,
    );
  }
  if (validacion.nombresProhibidos.has(nombre)) {
    throw new Error(
      `La base real conectada ("${nombre}") coincide con la base principal; operación destructiva cancelada`,
    );
  }

  return nombre;
}
