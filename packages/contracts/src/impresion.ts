import type { FechaIso } from "./comun";

export const ESTADOS_COMANDA = [
  "pendiente",
  "reservada",
  "impresa",
  "incierta",
  "cancelada",
] as const;
export type EstadoComanda = (typeof ESTADOS_COMANDA)[number];

export const RESULTADOS_REPORTE_COMANDA = [
  "impresa",
  "fallo",
  "incierta",
] as const;
export type ResultadoReporteComanda =
  (typeof RESULTADOS_REPORTE_COMANDA)[number];

export type LineaComanda = {
  nombre: string;
  cantidad: number;
  nota: string | null;
};

export type TipoAnulacionComanda = "total" | "parcial";

export type AlertaAnulacionComanda = {
  id: string;
  pedidoId: string;
  numeroPedido: number;
  mesaId: string;
  mesaNumero: number;
  mesaNombre: string | null;
  tipo: TipoAnulacionComanda;
  estado: Exclude<EstadoComanda, "impresa" | "cancelada">;
  ultimoError: string | null;
  creadoEn: FechaIso;
  lineas: LineaComanda[];
};

export type TrabajoComanda = {
  anulacion?: TipoAnulacionComanda;
  id: string;
  pedidoId: string;
  numeroPedido: number;
  mesaNumero: number;
  mesaNombre: string | null;
  mesero: string;
  nombreRestaurante: string;
  enviadoEn: FechaIso;
  esCopia: boolean;
  intentos: number;
  lineas: LineaComanda[];
};

export type ComandaEstado = {
  id: string;
  pedidoId: string;
  estado: EstadoComanda;
  esCopia: boolean;
  intentos: number;
  ultimoError: string | null;
};

export type SolicitudSiguienteComanda = {
  leaseSegundos?: number;
};

export type RespuestaSiguienteComanda = {
  comanda: TrabajoComanda | null;
};

export type SolicitudReportarComanda = {
  resultado: ResultadoReporteComanda;
  error?: string;
};

export type RespuestaReportarComanda = {
  comanda: ComandaEstado;
};

export type RespuestaReimprimirPedido = {
  comanda: ComandaEstado;
};

export type RespuestaVerificarComanda = {
  comanda: ComandaEstado;
};

export const ANCHOS_PAPEL_IMPRESION = [58, 80] as const;
export type AnchoPapelImpresion = (typeof ANCHOS_PAPEL_IMPRESION)[number];

export const POLITICAS_DESTINO_IMPRESION = [
  "lan",
  "solo_loopback",
  "lan_o_loopback",
] as const;
export type PoliticaDestinoImpresion =
  (typeof POLITICAS_DESTINO_IMPRESION)[number];

export const TIPOS_PRUEBA_IMPRESION = ["conexion", "ticket"] as const;
export type TipoPruebaImpresion = (typeof TIPOS_PRUEBA_IMPRESION)[number];

export const ESTADOS_PRUEBA_IMPRESION = [
  "pendiente",
  "en_proceso",
  "completada",
  "fallida",
  "expirada",
] as const;
export type EstadoPruebaImpresion = (typeof ESTADOS_PRUEBA_IMPRESION)[number];

export type ConfiguracionImpresoraAdmin = {
  configurada: boolean;
  nombre: string;
  host: string | null;
  puerto: number;
  papel: AnchoPapelImpresion;
  activa: boolean;
  actualizadoEn: FechaIso | null;
};

export type ConfiguracionImpresoraConector = {
  nombre: string;
  host: string | null;
  puerto: number;
  papel: AnchoPapelImpresion;
  activa: boolean;
  actualizadoEn: FechaIso;
};

export type EstadoConectorImpresionDto = {
  conectado: boolean;
  ultimaComunicacionEn: FechaIso | null;
};

export type ResultadoPruebaImpresionDto = {
  id: string;
  tipo: TipoPruebaImpresion;
  estado: EstadoPruebaImpresion;
  ok: boolean;
  host: string;
  puerto: number;
  papel: AnchoPapelImpresion;
  mensaje: string | null;
  creadoEn: FechaIso;
  resueltoEn: FechaIso | null;
};

export type RespuestaEstadoImpresionAdmin = {
  configuracion: ConfiguracionImpresoraAdmin;
  politicaDestino: PoliticaDestinoImpresion;
  conector: EstadoConectorImpresionDto;
  ultimaPrueba: ResultadoPruebaImpresionDto | null;
  pendientesEnCola: number;
};

export type SolicitudActualizarImpresion = {
  nombre: string;
  host: string | null;
  puerto: number;
  papel: AnchoPapelImpresion;
  activa: boolean;
};

export type RespuestaPruebaImpresionAdmin = {
  prueba: ResultadoPruebaImpresionDto;
};

export type TrabajoPruebaImpresion = {
  id: string;
  tipo: TipoPruebaImpresion;
  host: string;
  puerto: number;
  papel: AnchoPapelImpresion;
  nombreImpresora: string;
  nombreRestaurante: string;
  creadoEn: FechaIso;
};

export type RespuestaSincronizarConector = {
  configuracion: ConfiguracionImpresoraConector | null;
  prueba: TrabajoPruebaImpresion | null;
};

export type SolicitudReportarPruebaImpresion = {
  ok: boolean;
  mensaje: string;
};

export type RespuestaReportarPruebaImpresion = {
  prueba: ResultadoPruebaImpresionDto;
};

const REGEX_IPV4_CANONICA = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;

export function parsearIpv4Canonica(
  valor: string,
): [number, number, number, number] | null {
  const limpio = valor.trim();
  if (!REGEX_IPV4_CANONICA.test(limpio)) return null;
  const partes = limpio.split(".").map(Number);
  if (partes.length !== 4) return null;
  for (const octeto of partes) {
    if (!Number.isInteger(octeto) || octeto < 0 || octeto > 255) return null;
  }
  return [partes[0]!, partes[1]!, partes[2]!, partes[3]!];
}

export function esIpv4PrivadaLan(valor: string): boolean {
  const octetos = parsearIpv4Canonica(valor);
  if (!octetos) return false;
  const [a, b] = octetos;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function esIpv4LoopbackLocal(valor: string): boolean {
  return valor.trim() === "127.0.0.1";
}

export function validarHostImpresion(
  host: string,
  politica: PoliticaDestinoImpresion = "lan",
): { ok: true; host: string } | { ok: false; error: string } {
  const limpio = host.trim();
  if (!limpio) {
    return { ok: false, error: "Ingresa la dirección IP de la impresora" };
  }
  if (limpio.includes("://") || limpio.includes("/") || /\s/u.test(limpio)) {
    return {
      ok: false,
      error: "Ingresa solo la dirección IPv4 sin esquema, puerto ni espacios",
    };
  }
  if (!parsearIpv4Canonica(limpio)) {
    return {
      ok: false,
      error:
        politica === "solo_loopback"
          ? "En desarrollo solo se permite la dirección 127.0.0.1 del simulador local"
          : "Ingresa una dirección IPv4 válida de red local (por ejemplo 192.168.1.50)",
    };
  }
  if (politica === "solo_loopback") {
    if (!esIpv4LoopbackLocal(limpio)) {
      return {
        ok: false,
        error:
          "En modo desarrollo aislado solo se permite 127.0.0.1 para evitar acceso a impresoras reales",
      };
    }
    return { ok: true, host: limpio };
  }
  if (politica === "lan_o_loopback") {
    if (esIpv4PrivadaLan(limpio) || esIpv4LoopbackLocal(limpio)) {
      return { ok: true, host: limpio };
    }
    return {
      ok: false,
      error:
        "Solo se permiten direcciones IPv4 privadas de red local (10.x, 172.16-31.x, 192.168.x) o 127.0.0.1",
    };
  }
  if (!esIpv4PrivadaLan(limpio)) {
    return {
      ok: false,
      error:
        "Solo se permiten direcciones IPv4 privadas de red local (10.x, 172.16-31.x o 192.168.x)",
    };
  }
  return { ok: true, host: limpio };
}

export function validarPuertoTcpImpresion(
  puerto: number,
): { ok: true; puerto: number } | { ok: false; error: string } {
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    return {
      ok: false,
      error: "El puerto TCP debe ser un número entero entre 1 y 65535",
    };
  }
  return { ok: true, puerto };
}

export function validarDestinoImpresion(
  host: string,
  puerto: number,
  politica: PoliticaDestinoImpresion = "lan",
): { ok: true; host: string; puerto: number } | { ok: false; error: string } {
  const resHost = validarHostImpresion(host, politica);
  if (!resHost.ok) return resHost;
  const resPuerto = validarPuertoTcpImpresion(puerto);
  if (!resPuerto.ok) return resPuerto;
  return { ok: true, host: resHost.host, puerto: resPuerto.puerto };
}
