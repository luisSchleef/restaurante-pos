import type { EstadoMesa, FechaIso, ResumenCuenta } from "./comun";
import type { AlertaAnulacionComanda } from "./impresion";
import type { PedidoCuenta } from "./pedidos";
import type { PagoCuenta } from "./ventas";

export {
  esEventoTiempoReal,
  ESTADOS_MESA,
  EVENTOS_TIEMPO_REAL,
  type EstadoMesa,
  type EventoTiempoReal,
  type MensajeTiempoReal,
  type ResumenCuenta,
} from "./comun";

export type MesaSalon = {
  mesaId: string;
  numero: number;
  nombre: string | null;
  cuentaId: string | null;
  version: number;
  estado: EstadoMesa;
  pendientes: number;
  total: number;
  abiertaEn: FechaIso | null;
  esperaDesde: FechaIso | null;
};

export type RespuestaMesasSalon = {
  mesas: MesaSalon[];
  alertasAnulacion: AlertaAnulacionComanda[];
};

export type CuentaDetalle = {
  id: string;
  mesa: number;
  mesaNombre: string | null;
  version: number;
  abierta: boolean;
  abiertaEn: FechaIso;
  resumen: ResumenCuenta;
  pedidos: PedidoCuenta[];
  pago?: PagoCuenta;
};

export type RespuestaCuentaDetalle = {
  cuenta: CuentaDetalle;
};
