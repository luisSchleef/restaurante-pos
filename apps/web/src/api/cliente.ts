import { useEffect, useState } from "react";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  esEventoTiempoReal,
  parsearRespuestaErrorApi,
  type AlertaAnulacionComanda,
  type ComandaEstado,
  type Configuracion,
  type CuentaDetalle,
  type EstadoComanda,
  type EstadoMesa,
  type EventoTiempoReal,
  type LineaCuenta,
  type MedioPago,
  type MesaAdmin,
  type MesaAdminDto,
  type MesaSalon,
  type MeseroAdmin,
  type PagoCuenta,
  type PagoVenta,
  type PedidoCuenta,
  type PedidoPendiente,
  type Producto,
  type ProductoDto,
  type ReporteVentas,
  type RespuestaActualizarConfiguracion,
  type RespuestaAuth,
  type RespuestaCambiarClaveAdmin,
  type RespuestaCobrarCuenta,
  type RespuestaCuentaDetalle,
  type RespuestaEnviarPedido,
  type RespuestaEstadoImpresionAdmin,
  type RespuestaMesaAdmin,
  type RespuestaMesasAdmin,
  type RespuestaMesasSalon,
  type RespuestaMeseroAdmin,
  type RespuestaMeserosAdmin,
  type RespuestaPedidosPendientes,
  type RespuestaProducto,
  type RespuestaProductos,
  type RespuestaPruebaImpresionAdmin,
  type RespuestaReimprimirPedido,
  type RespuestaResolverPedido,
  type RespuestaSalir,
  type RespuestaVerificarComanda,
  type ResultadoPruebaImpresionDto,
  type ResumenCuenta,
  type RolUsuario,
  type SolicitudActualizarConfiguracion,
  type SolicitudActualizarImpresion,
  type SolicitudCambiarClaveAdmin,
  type SolicitudCambiarPinMesero,
  type SolicitudCobrarCuenta,
  type SolicitudCrearMesa,
  type SolicitudCrearMesero,
  type SolicitudCrearProducto,
  type SolicitudEditarMesa,
  type SolicitudEditarMesero,
  type SolicitudEditarProducto,
  type SolicitudEnviarPedido,
  type SolicitudLoginAdmin,
  type SolicitudLoginPin,
  type SolicitudAnularPedido,
  type SolicitudResolverPedido,
  type TipoAnulacionComanda,
  type Usuario,
} from "@mesa-pos/contracts";

export type {
  AlertaAnulacionComanda,
  ComandaEstado,
  Configuracion,
  CuentaDetalle,
  EstadoComanda,
  EstadoMesa,
  EventoTiempoReal,
  LineaCuenta,
  MedioPago,
  MesaAdmin,
  MesaAdminDto,
  MesaSalon,
  MeseroAdmin,
  PagoCuenta,
  PagoVenta,
  PedidoCuenta,
  PedidoPendiente,
  Producto,
  ProductoDto,
  ReporteVentas,
  RespuestaCobrarCuenta,
  RespuestaEnviarPedido,
  RespuestaEstadoImpresionAdmin,
  RespuestaPruebaImpresionAdmin,
  RespuestaReimprimirPedido,
  RespuestaResolverPedido,
  RespuestaVerificarComanda,
  ResultadoPruebaImpresionDto,
  ResumenCuenta,
  RolUsuario,
  TipoAnulacionComanda,
  Usuario,
};

export class ErrorApi extends Error {
  constructor(
    readonly status: number,
    mensaje: string,
    readonly codigo?: string,
  ) {
    super(mensaje);
    this.name = "ErrorApi";
  }
}

async function fetchJson<T>(ruta: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(ruta, {
      credentials: "same-origin",
      ...init,
      headers: {
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ErrorApi(0, "Sin conexión con el servidor", "SIN_CONEXION");
  }

  const cuerpo: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const detalle = parsearRespuestaErrorApi(cuerpo);
    throw new ErrorApi(
      res.status,
      detalle?.error ?? "Error de solicitud",
      detalle?.codigo,
    );
  }
  return cuerpo as T;
}

export const api = {
  yo: () => fetchJson<RespuestaAuth>("/api/auth/yo"),
  loginPin: (pin: string) =>
    fetchJson<RespuestaAuth>("/api/auth/pin", {
      method: "POST",
      body: JSON.stringify({ pin } satisfies SolicitudLoginPin),
    }),
  loginAdmin: (usuario: string, clave: string) =>
    fetchJson<RespuestaAuth>("/api/auth/admin", {
      method: "POST",
      body: JSON.stringify({ usuario, clave } satisfies SolicitudLoginAdmin),
    }),
  salir: () => fetchJson<RespuestaSalir>("/api/auth/salir", { method: "POST" }),

  mesas: () => fetchJson<RespuestaMesasSalon>("/api/mesas"),
  pendientes: () =>
    fetchJson<RespuestaPedidosPendientes>("/api/pedidos/pendientes"),
  productos: () => fetchJson<RespuestaProductos>("/api/productos"),
  cuenta: (id: string) =>
    fetchJson<RespuestaCuentaDetalle>(`/api/cuentas/${id}`),

  enviarPedido: (mesaId: string, body: SolicitudEnviarPedido) =>
    fetchJson<RespuestaEnviarPedido>(`/api/mesas/${mesaId}/pedidos`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  entregarPedido: (pedidoId: string, body: SolicitudResolverPedido) =>
    fetchJson<RespuestaResolverPedido>(`/api/pedidos/${pedidoId}/entregar`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  anularPedido: (pedidoId: string, body: SolicitudAnularPedido) =>
    fetchJson<RespuestaResolverPedido>(`/api/pedidos/${pedidoId}/anular`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  cobrarCuenta: (cuentaId: string, body: SolicitudCobrarCuenta) =>
    fetchJson<RespuestaCobrarCuenta>(`/api/cuentas/${cuentaId}/pagos`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  ventas: (fecha: string) =>
    fetchJson<ReporteVentas>(`/api/ventas?fecha=${encodeURIComponent(fecha)}`),
  adminProductos: () => fetchJson<RespuestaProductos>("/api/admin/productos"),
  crearProducto: (body: SolicitudCrearProducto) =>
    fetchJson<RespuestaProducto>("/api/admin/productos", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  editarProducto: (id: string, body: SolicitudEditarProducto) =>
    fetchJson<RespuestaProducto>(`/api/admin/productos/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  adminMesas: () => fetchJson<RespuestaMesasAdmin>("/api/admin/mesas"),
  crearMesa: (body: SolicitudCrearMesa) =>
    fetchJson<RespuestaMesaAdmin>("/api/admin/mesas", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  editarMesa: (id: string, body: SolicitudEditarMesa) =>
    fetchJson<RespuestaMesaAdmin>(`/api/admin/mesas/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  adminMeseros: () => fetchJson<RespuestaMeserosAdmin>("/api/admin/meseros"),
  crearMesero: (body: SolicitudCrearMesero) =>
    fetchJson<RespuestaMeseroAdmin>("/api/admin/meseros", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  cambiarPinMesero: (id: string, pin: string) =>
    fetchJson<RespuestaMeseroAdmin>(`/api/admin/meseros/${id}/pin`, {
      method: "PATCH",
      body: JSON.stringify({ pin } satisfies SolicitudCambiarPinMesero),
    }),
  editarMesero: (id: string, body: SolicitudEditarMesero) =>
    fetchJson<RespuestaMeseroAdmin>(`/api/admin/meseros/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  reimprimirPedido: (pedidoId: string) =>
    fetchJson<RespuestaReimprimirPedido>(
      `/api/admin/pedidos/${pedidoId}/reimprimir`,
      { method: "POST" },
    ),
  reimprimirComanda: (comandaId: string) =>
    fetchJson<RespuestaReimprimirPedido>(
      `/api/admin/comandas/${comandaId}/reimprimir`,
      { method: "POST" },
    ),
  verificarComanda: (comandaId: string) =>
    fetchJson<RespuestaVerificarComanda>(
      `/api/admin/comandas/${comandaId}/verificar`,
      { method: "POST" },
    ),
  configuracion: () => fetchJson<Configuracion>("/api/configuracion"),
  actualizarConfiguracion: (body: SolicitudActualizarConfiguracion) =>
    fetchJson<RespuestaActualizarConfiguracion>("/api/admin/configuracion", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  cambiarClaveAdmin: (body: SolicitudCambiarClaveAdmin) =>
    fetchJson<RespuestaCambiarClaveAdmin>("/api/admin/clave", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  impresionAdmin: () =>
    fetchJson<RespuestaEstadoImpresionAdmin>("/api/admin/impresion"),
  actualizarImpresionAdmin: (body: SolicitudActualizarImpresion) =>
    fetchJson<RespuestaEstadoImpresionAdmin>("/api/admin/impresion", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  probarConexionImpresion: () =>
    fetchJson<RespuestaPruebaImpresionAdmin>(
      "/api/admin/impresion/probar-conexion",
      { method: "POST" },
    ),
  imprimirTicketPrueba: () =>
    fetchJson<RespuestaPruebaImpresionAdmin>(
      "/api/admin/impresion/ticket-prueba",
      { method: "POST" },
    ),
};

export function useConfiguracion() {
  return useQuery({
    queryKey: ["configuracion"],
    queryFn: api.configuracion,
    staleTime: 60_000,
  });
}

export function useNombreRestaurante(): string {
  const { data } = useConfiguracion();
  return data?.nombreRestaurante || "Restaurante";
}

export function limpiarSesionEnCache(qc: QueryClient): void {
  // No usar qc.clear(): desconecta el QueryObserver activo de ["auth", "yo"]
  // y deja montada la vista autenticada con datos obsoletos.
  void qc.cancelQueries();
  qc.setQueryData(["auth", "yo"], null);
  qc.removeQueries({
    predicate: (q) =>
      q.queryKey[0] !== "auth" && q.queryKey[0] !== "configuracion",
  });
}

export function useTiempoReal(habilitado: boolean) {
  const qc = useQueryClient();
  const [estadoConexion, setEstadoConexion] = useState("Conectando");

  useEffect(() => {
    if (!habilitado) return;
    let cerrado = false;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let intentos = 0;
    let reconectando = false;
    const salon = [["mesas"], ["pendientes"], ["cuenta"], ["admin", "mesas"]];
    const catalogo = [["productos"], ["admin", "productos"]];
    const ventas = [["ventas"]];
    const configuracion = [["configuracion"]];
    const impresion = [["admin", "impresion"]];

    function actualizar(claves: string[][], comprobar = false) {
      return Promise.all(
        claves.map((queryKey) =>
          qc.invalidateQueries({ queryKey }, { throwOnError: comprobar }),
        ),
      );
    }

    function conectar() {
      if (cerrado || ws) return;
      if (!navigator.onLine) {
        desconectar();
        return;
      }
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${proto}//${location.host}/ws`);
      ws = socket;
      socket.onopen = async () => {
        if (ws !== socket || cerrado) return;
        if (reconectando) {
          try {
            await actualizar(
              [
                ...salon,
                ...ventas,
                ...catalogo,
                ...configuracion,
                ...impresion,
              ],
              true,
            );
          } catch {
            if (ws === socket) socket.close();
            return;
          }
        }
        if (ws !== socket || cerrado || !navigator.onLine) return;
        intentos = 0;
        reconectando = false;
        setEstadoConexion("En línea");
      };
      socket.onmessage = (ev) => {
        if (ws !== socket || cerrado) return;
        try {
          const msg = JSON.parse(String(ev.data)) as { tipo?: unknown };
          if (!esEventoTiempoReal(msg?.tipo)) return;
          if (msg.tipo === "salon") void actualizar(salon);
          else if (msg.tipo === "catalogo") void actualizar(catalogo);
          else if (msg.tipo === "ventas") void actualizar(ventas);
          else if (msg.tipo === "configuracion") void actualizar(configuracion);
          else if (msg.tipo === "impresion") void actualizar(impresion);
        } catch {
          void actualizar(salon);
        }
      };
      socket.onclose = () => {
        if (cerrado || ws !== socket) return;
        ws = null;
        reconectando = true;
        if (!navigator.onLine) {
          setEstadoConexion("Sin conexión");
          return;
        }
        setEstadoConexion("Reconectando");
        void (async () => {
          try {
            await api.yo();
          } catch (err) {
            if (cerrado) return;
            if (err instanceof ErrorApi && err.status === 401) {
              limpiarSesionEnCache(qc);
              return;
            }
          }
          if (cerrado || ws || !navigator.onLine) return;
          timer = setTimeout(
            conectar,
            Math.min(10_000, 1000 * 2 ** intentos++),
          );
        })();
      };
    }
    function desconectar() {
      clearTimeout(timer);
      reconectando = true;
      setEstadoConexion("Sin conexión");
      ws?.close();
      ws = null;
    }
    function reconectar() {
      clearTimeout(timer);
      setEstadoConexion("Reconectando");
      conectar();
    }
    window.addEventListener("online", reconectar);
    window.addEventListener("offline", desconectar);
    conectar();
    return () => {
      cerrado = true;
      window.removeEventListener("online", reconectar);
      window.removeEventListener("offline", desconectar);
      clearTimeout(timer);
      ws?.close();
    };
  }, [habilitado, qc]);

  return { enLinea: estadoConexion === "En línea", estadoConexion };
}
