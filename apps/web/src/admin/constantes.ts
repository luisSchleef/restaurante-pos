import type { MesaAdmin, MeseroAdmin, Producto } from "../api/cliente";
import type { SolicitudCopia } from "../features/salon";
import type { NombreIcono } from "../shared/componentes";
import type { SeccionHistorial } from "../shared/lib/historialMovil";

export type Seccion = SeccionHistorial;

export type ModalProductoEstado = "nuevo" | Producto | null;
export type ModalMesaEstado = "nueva" | MesaAdmin | null;
export type ModalMeseroEstado =
  "nuevo" | { modo: "nombre" | "pin"; mesero: MeseroAdmin } | null;
export type ModalCopiaEstado = SolicitudCopia | null;

export const SECCIONES: readonly {
  id: Seccion;
  etiqueta: string;
  icono: NombreIcono;
}[] = [
  { id: "salon", etiqueta: "Salón", icono: "grid" },
  { id: "ventas", etiqueta: "Ventas", icono: "receipt" },
  { id: "productos", etiqueta: "Productos", icono: "book" },
  { id: "mesas", etiqueta: "Mesas", icono: "table" },
  { id: "meseros", etiqueta: "Meseros", icono: "users" },
  { id: "configuracion", etiqueta: "Configuración", icono: "settings" },
];
