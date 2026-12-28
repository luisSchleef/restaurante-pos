import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  api,
  ErrorApi,
  useTiempoReal,
  type AlertaAnulacionComanda,
  type CuentaDetalle,
  type MesaSalon,
  type PedidoPendiente,
  type Producto,
  type Usuario,
} from "../../api/cliente";
import {
  filtrarProductos,
  invalidarConsultasSalon,
  ordenarMesas,
  resumenMesas,
} from "./salon";

const CLAVES_SALON = {
  mesas: ["mesas"] as const,
  productos: ["productos"] as const,
  pendientes: ["pendientes"] as const,
  cuenta: (cuentaId: string | null | undefined) =>
    ["cuenta", cuentaId] as const,
};

export function esRolAdministrador(rol: Usuario["rol"]): boolean {
  return rol === "administrador";
}

export function invalidarSalonPorRol(
  qc: QueryClient,
  rol: Usuario["rol"],
): void {
  invalidarConsultasSalon(qc, esRolAdministrador(rol));
}

export function manejarErrorNoAutorizado(
  err: unknown,
  alSalir: () => void,
): boolean {
  if (err instanceof ErrorApi && err.status === 401) {
    alSalir();
    return true;
  }
  return false;
}

export function useConexionSalon(habilitado = true) {
  return useTiempoReal(habilitado);
}

export function useConsultasSalon({
  rol,
  incluirPendientes = false,
  busqueda = "",
}: {
  rol: Usuario["rol"];
  incluirPendientes?: boolean;
  busqueda?: string;
}) {
  const qc = useQueryClient();

  const mesasQ = useQuery({
    queryKey: CLAVES_SALON.mesas,
    queryFn: api.mesas,
  });
  const productosQ = useQuery({
    queryKey: CLAVES_SALON.productos,
    queryFn: api.productos,
  });
  const pendientesQ = useQuery({
    queryKey: CLAVES_SALON.pendientes,
    queryFn: api.pendientes,
    enabled: incluirPendientes,
  });

  const mesas: MesaSalon[] = mesasQ.data?.mesas ?? [];
  const alertasAnulacion: AlertaAnulacionComanda[] =
    mesasQ.data?.alertasAnulacion ?? [];
  const productos: Producto[] = productosQ.data?.productos ?? [];
  const pendientes: PedidoPendiente[] = pendientesQ.data?.pedidos ?? [];

  const mesasOrdenadas = useMemo(() => ordenarMesas(mesas), [mesas]);
  const mesasPorCobrar = useMemo(
    () => mesasOrdenadas.filter((m) => m.estado === "por_cobrar"),
    [mesasOrdenadas],
  );
  const { porEntregar, porCobrar, libres } = useMemo(
    () => resumenMesas(mesas),
    [mesas],
  );
  const productosFiltrados = useMemo(
    () => filtrarProductos(productos, busqueda),
    [productos, busqueda],
  );

  const refrescarSalon = useCallback(() => {
    invalidarSalonPorRol(qc, rol);
  }, [qc, rol]);

  return {
    mesasQ,
    productosQ,
    pendientesQ,
    mesas,
    alertasAnulacion,
    productos,
    pendientes,
    mesasOrdenadas,
    mesasPorCobrar,
    porEntregar,
    porCobrar,
    libres,
    productosFiltrados,
    refrescarSalon,
  };
}

export function useCuentaSalon(
  cuentaId: string | null | undefined,
  habilitado = true,
) {
  const cuentaQ = useQuery({
    queryKey: CLAVES_SALON.cuenta(cuentaId),
    queryFn: () => api.cuenta(cuentaId!),
    enabled: habilitado && Boolean(cuentaId),
  });
  const cuenta: CuentaDetalle | null = cuentaQ.data?.cuenta ?? null;
  return { cuentaQ, cuenta };
}

export function useAvisoSalon(duracionMs = 2500) {
  const [aviso, setAviso] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    return () => {
      clearTimeout(timerRef.current);
    };
  }, []);

  const limpiarAviso = useCallback(() => {
    clearTimeout(timerRef.current);
    setAviso("");
  }, []);

  const notificar = useCallback(
    (msg: string) => {
      clearTimeout(timerRef.current);
      setAviso(msg);
      timerRef.current = setTimeout(() => {
        setAviso((prev) => (prev === msg ? "" : prev));
      }, duracionMs);
    },
    [duracionMs],
  );

  return { aviso, notificar, limpiarAviso };
}
