import type { RespuestaErrorApi } from "@mesa-pos/contracts";
import { ErrorApi, esCodigoPg } from "../compartido/errores";

const MAX_MENSAJE_LOG = 300;
const MAX_FRAMES_STACK = 6;

export type RegistroErrorHttp500 = {
  nivel: "error";
  evento: "http_500";
  metodo?: string;
  ruta?: string;
  codigoElysia: string;
  error: {
    nombre: string;
    mensaje: string;
    codigoPg?: string;
    causaNombre?: string;
    causaCodigoPg?: string;
    stack?: string[];
  };
};

export type ContextoErrorHttp = {
  request?: Request;
  registrar?: (entrada: RegistroErrorHttp500) => void;
};

function extraerCodigoPg(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const codigo = (error as { code?: unknown }).code;
  return typeof codigo === "string" && codigo.length <= 16 ? codigo : undefined;
}

const CLAVES_SENSIBLES =
  "password|passwd|secret|secreto|token|clave[A-Za-z0-9_]*|pin|pepper|cookie|authorization";

const RE_SQL_DRIZZLE = /\bFailed query:[\s\S]*/i;
const RE_SQL_PARAMS = /\bparams\s*:[\s\S]*/i;
const RE_SQL_VALUES = /\bVALUES\s*\([^)]*\)/gi;
const RE_URL_CREDENCIALES =
  /\b(postgres(?:ql)?|https?|wss?):\/\/([^/\s:@]*):([^/\s@]+)@/gi;
const RE_AUTH_HEADER = /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi;
const RE_COOKIE_SESION = /\b(mesa_pos_sesion)=([^;\s]+)/gi;
// Acepta comillas internas distintas al delimitador, escapes (\") y valores truncados sin backtracking cuadrático.
const VALOR_COMILLAS_DOBLES =
  '"[^"\\\\]*(?:\\\\[\\s\\S][^"\\\\]*)*(?:"|\\\\?$)';
const VALOR_COMILLAS_SIMPLES =
  "'[^'\\\\]*(?:\\\\[\\s\\S][^'\\\\]*)*(?:'|\\\\?$)";
const VALOR_ENTRECOMILLADO = `${VALOR_COMILLAS_DOBLES}|${VALOR_COMILLAS_SIMPLES}`;
// En JSON doblemente escapado (\"...\"), \\\\ y \\\" pertenecen al valor y \" (o " externa / EOF) lo cierra sin backtracking.
const VALOR_COMILLAS_DOBLES_ESCAPADAS = String.raw`\\"[^"\\]*(?:(?:\\{4}|\\{3}"|\\{1,3}[^"\\])[^"\\]*)*(?:\\"|\\{0,2}(?=")|\\{0,3}$)`;
const ESPACIO_JSON_ESCAPADO = String.raw`(?:\s|\\[nrt])*`;

const RE_JSON_COMILLAS = new RegExp(
  `(["'])((?:[A-Za-z0-9_]*_)?(?:${CLAVES_SENSIBLES}))\\1\\s*:\\s*(?:${VALOR_ENTRECOMILLADO}|[^\\s,}\\]]+)`,
  "gi",
);
const RE_JSON_ESCAPADO = new RegExp(
  String.raw`\\"((?:[A-Za-z0-9_]*_)?(?:${CLAVES_SENSIBLES}))\\"${ESPACIO_JSON_ESCAPADO}:${ESPACIO_JSON_ESCAPADO}(?:${VALOR_COMILLAS_DOBLES_ESCAPADAS}|[^\s,}\]\\"]+)`,
  "gi",
);
const RE_CLAVE_VALOR = new RegExp(
  `(\\b(?:[A-Za-z0-9_]*_)?(?:${CLAVES_SENSIBLES}))\\s*([=:])\\s*(?:${VALOR_ENTRECOMILLADO}|[^\\s,;}\\]]+)`,
  "gi",
);

export function sanitizarTextoLog(texto: string): string {
  const redactado = texto
    .replace(RE_SQL_DRIZZLE, "Failed query: [SQL REDACTED]")
    .replace(RE_SQL_PARAMS, "params: [REDACTED]")
    .replace(RE_SQL_VALUES, "VALUES ([REDACTED])")
    .replace(RE_URL_CREDENCIALES, "$1://***:***@")
    .replace(RE_AUTH_HEADER, "$1 [REDACTED]")
    .replace(RE_COOKIE_SESION, "$1=[REDACTED]")
    .replace(RE_JSON_COMILLAS, '$1$2$1: "[REDACTED]"')
    .replace(RE_JSON_ESCAPADO, '\\"$1\\": \\"[REDACTED]\\"')
    .replace(RE_CLAVE_VALOR, "$1$2[REDACTED]");
  return redactado.length > MAX_MENSAJE_LOG
    ? `${redactado.slice(0, MAX_MENSAJE_LOG)}…`
    : redactado;
}

function extraerRutaSegura(request?: Request): string | undefined {
  if (!request?.url) return undefined;
  try {
    return new URL(request.url).pathname;
  } catch {
    return undefined;
  }
}

function extraerStackSeguro(error: Error): string[] | undefined {
  if (!error.stack) return undefined;
  const frames = error.stack
    .split("\n")
    .slice(1)
    .map((linea) => linea.trim())
    .filter((linea) => linea.startsWith("at "))
    .slice(0, MAX_FRAMES_STACK)
    .map((linea) => sanitizarTextoLog(linea));
  return frames.length > 0 ? frames : undefined;
}

export function construirRegistroErrorHttp500(
  code: string | number,
  error: unknown,
  contexto?: ContextoErrorHttp,
): RegistroErrorHttp500 {
  const esInstanciaError = error instanceof Error;
  const nombre = esInstanciaError
    ? error.name || "Error"
    : typeof error === "object" &&
        error !== null &&
        typeof (error as { name?: unknown }).name === "string"
      ? (error as { name: string }).name
      : typeof error;
  const mensajeCrudo = esInstanciaError
    ? error.message
    : typeof error === "string"
      ? error
      : typeof error === "object" &&
          error !== null &&
          typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message
        : "Error no especificado";

  const causa =
    typeof error === "object" && error !== null
      ? (error as { cause?: unknown }).cause
      : undefined;
  const codigoPg = extraerCodigoPg(error);
  const causaCodigoPg = extraerCodigoPg(causa);
  const causaNombre =
    causa instanceof Error
      ? causa.name || "Error"
      : typeof causa === "object" &&
          causa !== null &&
          typeof (causa as { name?: unknown }).name === "string"
        ? (causa as { name: string }).name
        : undefined;
  const stack = esInstanciaError ? extraerStackSeguro(error) : undefined;

  const metodo = contexto?.request?.method;
  const ruta = extraerRutaSegura(contexto?.request);

  return {
    nivel: "error",
    evento: "http_500",
    ...(metodo ? { metodo } : {}),
    ...(ruta ? { ruta } : {}),
    codigoElysia: String(code),
    error: {
      nombre: sanitizarTextoLog(nombre),
      mensaje: sanitizarTextoLog(mensajeCrudo),
      ...(codigoPg ? { codigoPg } : {}),
      ...(causaNombre ? { causaNombre: sanitizarTextoLog(causaNombre) } : {}),
      ...(causaCodigoPg ? { causaCodigoPg } : {}),
      ...(stack ? { stack } : {}),
    },
  };
}

function registrarEnConsola(entrada: RegistroErrorHttp500): void {
  console.error(JSON.stringify(entrada));
}

export function formatearErrorHttp(
  code: string | number,
  error: unknown,
  set: { status?: number | string },
  contexto?: ContextoErrorHttp,
): RespuestaErrorApi {
  if (error instanceof ErrorApi) {
    set.status = error.estadoHttp;
    return error.codigo
      ? { error: error.message, codigo: error.codigo }
      : { error: error.message };
  }
  if (code === "VALIDATION") {
    set.status = 400;
    return { error: "Datos inválidos", codigo: "DATOS_INVALIDOS" };
  }
  if (esCodigoPg(error, "22P02")) {
    set.status = 400;
    return { error: "Identificador inválido", codigo: "ID_INVALIDO" };
  }
  const registrar = contexto?.registrar ?? registrarEnConsola;
  registrar(construirRegistroErrorHttp500(code, error, contexto));
  set.status = 500;
  return { error: "Error interno del servidor" };
}
