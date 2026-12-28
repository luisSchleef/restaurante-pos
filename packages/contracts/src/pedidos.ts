import type { FechaIso, ResumenCuenta } from "./comun";
import type { AlertaAnulacionComanda, EstadoComanda } from "./impresion";

export const ESTADOS_RESOLUCION_PEDIDO = ["entregado", "anulado"] as const;
export type EstadoResolucionPedido = (typeof ESTADOS_RESOLUCION_PEDIDO)[number];

export type LineaPedidoEntrada = {
  productoId: string;
  cantidad: number;
  nota?: string;
  precioVisto?: number;
};

export type LineaCuenta = {
  lineaId: string;
  productoId: string;
  cantidad: number;
  nota?: string;
  nombre: string;
  precio: number;
};

export type AutorFechaNombre = {
  autor: string;
  nombre: string;
  fecha: FechaIso;
};

export type ResolucionPedidoCuenta = AutorFechaNombre & {
  tipo: EstadoResolucionPedido;
};

export type PedidoCuenta = {
  id: string;
  numero: number;
  comandaId: string | null;
  comandaEstado: EstadoComanda;
  comandaError: string | null;
  anulacionesComanda: AlertaAnulacionComanda[];
  enviado: AutorFechaNombre;
  lineas: LineaCuenta[];
  resolucion?: ResolucionPedidoCuenta;
};

export type PedidoPendiente = {
  id: string;
  numero: number;
  cuentaId: string;
  cuentaVersion: number;
  mesaId: string;
  mesaNumero: number;
  mesaNombre: string | null;
  enviadoEn: FechaIso;
  enviadoPor: {
    id: string;
    nombre: string;
  };
  comandaId: string | null;
  comandaEstado: EstadoComanda;
  comandaError: string | null;
  anulacionesComanda: AlertaAnulacionComanda[];
  importe: number;
  lineas: LineaCuenta[];
};

export type RespuestaPedidosPendientes = {
  pedidos: PedidoPendiente[];
};

export type SolicitudEnviarPedido = {
  clave: string;
  cuentaId: string | null;
  version: number;
  lineas: LineaPedidoEntrada[];
};

export type RespuestaEnviarPedido = {
  cuentaId: string;
  pedidoId: string;
  version: number;
  resumen: ResumenCuenta;
};

export type SolicitudResolverPedido = {
  clave: string;
  version: number;
};

export type CantidadAnulada = { lineaId: string; cantidad: number };
export type SolicitudAnularPedido = SolicitudResolverPedido & {
  lineas?: CantidadAnulada[];
};

export type RespuestaResolverPedido = {
  cuentaId: string;
  pedidoId: string;
  version: number;
  resumen: ResumenCuenta;
};
