import type { FechaCalendario, FechaIso, ResumenCuenta } from "./comun";

export const MEDIOS_PAGO_VALORES = [
  "efectivo",
  "debito",
  "transferencia",
] as const;
export type MedioPago = (typeof MEDIOS_PAGO_VALORES)[number];

export function esMedioPago(valor: unknown): valor is MedioPago {
  return (
    typeof valor === "string" &&
    (MEDIOS_PAGO_VALORES as readonly string[]).includes(valor)
  );
}

export type PagoCuenta = {
  autor: string;
  nombre: string;
  fecha: FechaIso;
  medio: MedioPago;
  importe: number;
};

export type ResponsablePago = {
  id: string;
  nombre: string;
};

export type PagoVenta = {
  id: string;
  cuentaId: string;
  mesaNumero: number;
  mesaNombre: string | null;
  medio: MedioPago;
  importe: number;
  cobradoEn: FechaIso;
  responsable: ResponsablePago;
};

export type TotalesPorMedio = Record<MedioPago, number>;

export type ReporteVentas = {
  fecha: FechaCalendario;
  zonaHoraria: string;
  total: number;
  porMedio: TotalesPorMedio;
  pagos: PagoVenta[];
};

export type SolicitudCobrarCuenta = {
  clave: string;
  version: number;
  medio: MedioPago;
  importe: number;
};

export type RespuestaCobrarCuenta = {
  cuentaId: string;
  pagoId: string;
  version: number;
  medio: MedioPago;
  importe: number;
  resumen: ResumenCuenta;
};
