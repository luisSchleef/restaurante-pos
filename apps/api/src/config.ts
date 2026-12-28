import path from "node:path";
import type { PoliticaDestinoImpresion } from "@mesa-pos/contracts";
import { rechazarCredencialDesarrollo } from "@mesa-pos/contracts/credenciales";
import {
  PIN_PEPPER_DEV,
  validarPinPepperProduccion,
  type Database,
} from "@mesa-pos/database";
import {
  crearLimitadorIntentosPg,
  type LimitadorIntentos,
} from "./modulos/auth";

function extraerClaveUrlDb(databaseUrl: string): string | null {
  try {
    const parsed = new URL(databaseUrl);
    if (!parsed.password) return null;
    return decodeURIComponent(parsed.password);
  } catch {
    return null;
  }
}

export function validarEntornoProduccion(
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (env.NODE_ENV !== "production") return;

  const tokenImpresion = env.IMPRESORA_TOKEN?.trim() || "";
  if (!tokenImpresion) {
    throw new Error("Falta IMPRESORA_TOKEN en producción");
  }
  rechazarCredencialDesarrollo("IMPRESORA_TOKEN", tokenImpresion);
  rechazarCredencialDesarrollo("POSTGRES_PASSWORD", env.POSTGRES_PASSWORD);
  if (env.DATABASE_URL) {
    rechazarCredencialDesarrollo(
      "DATABASE_URL",
      extraerClaveUrlDb(env.DATABASE_URL) ?? undefined,
    );
  }
  validarPinPepperProduccion(env.PIN_PEPPER);
}

export type OpcionesApp = {
  db: Database;
  ahora?: () => Date;
  limitador?: LimitadorIntentos;
  cookieSecure?: boolean;
  confiarEnProxy?: boolean;
  origenesPermitidos?: readonly string[];
  zonaHoraria?: string;
  tokenImpresion?: string;
  pinPepper?: string;
  webDistDir?: string;
  politicaDestinoImpresion?: PoliticaDestinoImpresion;
  timeoutPruebaImpresionMs?: number;
};

export type ConfigApp = {
  db: Database;
  ahora: () => Date;
  limitador: LimitadorIntentos;
  exigirCookieSegura: boolean;
  confiarEnProxy: boolean;
  distRoot: string;
  zonaHoraria: string;
  hashTokenImpresion: Uint8Array | null;
  pinPepper: string;
  origenesPermitidos: ReadonlySet<string>;
  politicaDestinoImpresion: PoliticaDestinoImpresion;
  timeoutPruebaImpresionMs: number;
};

export function resolverPoliticaDestinoImpresion(
  env: NodeJS.ProcessEnv = process.env,
): PoliticaDestinoImpresion {
  if (env.NODE_ENV === "production") {
    return "lan";
  }
  if (env.IMPRESORA_SOLO_LOOPBACK?.trim().toLowerCase() === "true") {
    return "solo_loopback";
  }
  if (env.IMPRESORA_PERMITIR_LOOPBACK?.trim().toLowerCase() === "true") {
    return "lan_o_loopback";
  }
  return "lan";
}

export function resolverConfigApp(
  opciones: OpcionesApp,
  env: NodeJS.ProcessEnv = process.env,
): ConfigApp {
  const cookieSecureEnv = env.COOKIE_SECURE?.trim();
  const exigirCookieSegura =
    opciones.cookieSecure ??
    (cookieSecureEnv
      ? cookieSecureEnv === "true"
      : env.NODE_ENV === "production");
  const confiarEnProxy =
    opciones.confiarEnProxy ?? env.TRUST_PROXY?.trim().toLowerCase() === "true";
  const webDistDir = opciones.webDistDir ?? (env.WEB_DIST_DIR?.trim() || "");
  const tokenImpresion =
    opciones.tokenImpresion ?? (env.IMPRESORA_TOKEN?.trim() || "");
  const pinPepper =
    opciones.pinPepper?.trim() || env.PIN_PEPPER?.trim() || PIN_PEPPER_DEV;
  const politicaDestinoImpresion =
    opciones.politicaDestinoImpresion ?? resolverPoliticaDestinoImpresion(env);
  const timeoutPruebaImpresionMs = Math.max(
    500,
    opciones.timeoutPruebaImpresionMs ?? 12_000,
  );

  return {
    db: opciones.db,
    ahora: opciones.ahora ?? (() => new Date()),
    limitador: opciones.limitador ?? crearLimitadorIntentosPg(opciones.db),
    exigirCookieSegura,
    confiarEnProxy,
    distRoot: webDistDir ? path.resolve(webDistDir) : "",
    zonaHoraria: opciones.zonaHoraria ?? (env.TZ_LOCAL || "America/Santiago"),
    hashTokenImpresion: tokenImpresion
      ? new Bun.CryptoHasher("sha256").update(tokenImpresion).digest()
      : null,
    pinPepper,
    origenesPermitidos: new Set(
      opciones.origenesPermitidos ??
        (env.ALLOWED_ORIGINS ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
    ),
    politicaDestinoImpresion,
    timeoutPruebaImpresionMs,
  };
}

export function hoyEnZona(fecha: Date, zonaHoraria: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zonaHoraria }).format(
    fecha,
  );
}
