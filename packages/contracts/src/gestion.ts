import type { FechaIso } from "./comun";

export type { ComandaEstado, RespuestaReimprimirPedido } from "./impresion";

export type Configuracion = {
  nombreRestaurante: string;
  zonaHoraria: string;
};

export type SolicitudActualizarConfiguracion = {
  nombreRestaurante: string;
};

export type RespuestaActualizarConfiguracion = {
  configuracion: Configuracion;
};

export type Producto = {
  id: string;
  nombre: string;
  precio: number;
  activo: boolean;
  creadoEn?: FechaIso;
};

export type ProductoDto = Omit<Producto, "creadoEn"> & {
  creadoEn: FechaIso;
};

export type RespuestaProductos = {
  productos: ProductoDto[];
};

export type RespuestaProducto = {
  producto: ProductoDto;
};

export type SolicitudCrearProducto = {
  nombre: string;
  precio: number;
};

export type SolicitudEditarProducto = {
  nombre?: string;
  precio?: number;
  activo?: boolean;
};

export type MesaAdmin = {
  id: string;
  numero: number;
  nombre: string | null;
  activa: boolean;
  tieneCuentaAbierta: boolean;
  creadoEn?: FechaIso;
};

export type MesaAdminDto = Omit<MesaAdmin, "creadoEn"> & {
  creadoEn: FechaIso;
};

export type RespuestaMesasAdmin = {
  mesas: MesaAdminDto[];
};

export type RespuestaMesaAdmin = {
  mesa: MesaAdminDto;
};

export type SolicitudCrearMesa = {
  numero: number;
  nombre?: string | null;
};

export type SolicitudEditarMesa = {
  activa?: boolean;
  nombre?: string | null;
};

export type MeseroAdmin = {
  id: string;
  nombre: string;
  activo: boolean;
  creadoEn: FechaIso;
};

export type RespuestaMeserosAdmin = {
  meseros: MeseroAdmin[];
};

export type RespuestaMeseroAdmin = {
  mesero: MeseroAdmin;
};

export type SolicitudCrearMesero = {
  nombre: string;
  pin: string;
};

export type SolicitudCambiarPinMesero = {
  pin: string;
};

export type SolicitudEditarMesero = {
  activo?: boolean;
  nombre?: string;
};

export type SolicitudCambiarClaveAdmin = {
  claveActual: string;
  claveNueva: string;
};

export type RespuestaCambiarClaveAdmin = {
  ok: true;
};
