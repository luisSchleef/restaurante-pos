import { rechazarCredencialDesarrollo } from "@mesa-pos/contracts/credenciales";
import type {
  AnchoPapelImpresion,
  PoliticaDestinoImpresion,
} from "@mesa-pos/contracts";

export type ConfigDestino = {
  host: string;
  port: number;
  papel: AnchoPapelImpresion;
};

export type ConfigServicioImpresion = {
  apiUrl: string;
  token: string;
  zonaHoraria: string;
  intervaloMs: number;
  politicaDestino: PoliticaDestinoImpresion;
};

export function resolverPoliticaDestinoConector(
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

export function leerConfigServicio(
  env: NodeJS.ProcessEnv,
): ConfigServicioImpresion {
  const apiPort = env.PORT?.trim() || "3001";
  const apiUrl = (env.API_URL?.trim() || `http://127.0.0.1:${apiPort}`).replace(
    /\/+$/,
    "",
  );
  const token = env.IMPRESORA_TOKEN?.trim() || "";
  if (!token) {
    throw new Error("Falta IMPRESORA_TOKEN en las variables de entorno");
  }
  if (env.NODE_ENV === "production") {
    rechazarCredencialDesarrollo("IMPRESORA_TOKEN", token);
  }
  const zonaHoraria = env.TZ_LOCAL?.trim() || "America/Santiago";
  const intervaloRaw = Number(env.IMPRESION_INTERVALO_MS?.trim() || 1500);
  const intervaloMs =
    Number.isFinite(intervaloRaw) && intervaloRaw >= 200 ? intervaloRaw : 1500;
  const politicaDestino = resolverPoliticaDestinoConector(env);

  return {
    apiUrl,
    token,
    zonaHoraria,
    intervaloMs,
    politicaDestino,
  };
}
