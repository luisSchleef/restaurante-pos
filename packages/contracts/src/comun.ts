/** Fecha y hora serializada en JSON en formato ISO-8601 UTC. */
export type FechaIso = string;

/** Fecha calendario local en formato AAAA-MM-DD. */
export type FechaCalendario = string;

export const ESTADOS_MESA = ["libre", "por_entregar", "por_cobrar"] as const;
export type EstadoMesa = (typeof ESTADOS_MESA)[number];

export type ResumenCuenta = {
  estado: EstadoMesa;
  pendientes: number;
  total: number;
};

export const EVENTOS_TIEMPO_REAL = [
  "salon",
  "catalogo",
  "ventas",
  "configuracion",
  "impresion",
] as const;
export type EventoTiempoReal = (typeof EVENTOS_TIEMPO_REAL)[number];

export type MensajeTiempoReal = {
  tipo: EventoTiempoReal;
};

export function esEventoTiempoReal(valor: unknown): valor is EventoTiempoReal {
  return (
    typeof valor === "string" &&
    (EVENTOS_TIEMPO_REAL as readonly string[]).includes(valor)
  );
}

export type RespuestaSalud = {
  ok: true;
};

export type RespuestaErrorApi = {
  error: string;
  codigo?: string;
};

export function parsearRespuestaErrorApi(
  valor: unknown,
): RespuestaErrorApi | null {
  if (typeof valor !== "object" || valor === null) return null;
  const registro = valor as Record<string, unknown>;
  if (typeof registro.error !== "string") return null;
  return typeof registro.codigo === "string"
    ? { error: registro.error, codigo: registro.codigo }
    : { error: registro.error };
}

export const LIMITES_CONTRATO = {
  pinLongitud: 4,
  claveAdminMin: 8,
  claveAdminMax: 128,
  nombreMesaMax: 40,
  nombreMeseroMax: 40,
  nombreProductoMax: 60,
  nombreRestauranteMax: 60,
  nombreImpresoraMax: 60,
  notaMax: 120,
  mesaNumeroMax: 999,
  cantidadMax: 999,
  precioMax: 99_999_999,
  importeMax: 2_000_000_000,
  errorComandaMax: 200,
  mensajePruebaImpresionMax: 240,
  puertoTcpMin: 1,
  puertoTcpMax: 65535,
  puertoTcpDefecto: 9100,
  leaseComandaMinSeg: 5,
  leaseComandaMaxSeg: 300,
  leaseComandaDefectoSeg: 30,
} as const;
