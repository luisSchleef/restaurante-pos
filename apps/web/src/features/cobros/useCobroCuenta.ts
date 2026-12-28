import { useCallback, useMemo, useRef, useState } from "react";
import { api, ErrorApi, type MesaSalon } from "@/api/cliente";
import { generarClave, limpiarBorrador } from "@/shared/lib/borradores";
import type { MedioPago } from "@/shared/lib/formato";
import { mismaCuenta } from "@/features/pedidos/usePedido";
import { manejarErrorNoAutorizado } from "@/features/salon/useConsultasSalon";

export type DependenciasCobroCuenta = {
  cobrarCuenta: typeof api.cobrarCuenta;
  limpiarBorrador: typeof limpiarBorrador;
};

const DEPENDENCIAS_DEFECTO: DependenciasCobroCuenta = {
  cobrarCuenta: api.cobrarCuenta,
  limpiarBorrador,
};

export function estaCobroBloqueado(
  mesaCobro: MesaSalon | null,
  mesaActual: MesaSalon | null,
): boolean {
  return (
    !mesaCobro ||
    !mismaCuenta(mesaCobro, mesaActual) ||
    mesaCobro.estado !== "por_cobrar"
  );
}

export type ResultadoCobroCuenta =
  | { estado: "bloqueado" }
  | { estado: "cobrado"; mesa: MesaSalon; medio: MedioPago }
  | { estado: "no_autorizado" }
  | { estado: "error"; mensaje: string };

export async function ejecutarCobroCuenta(
  {
    usuarioId,
    mesaCobro,
    mesaActual,
    clave,
    medio,
    refrescarSalon,
    alSalir,
    mensajeErrorPorDefecto = "No se pudo registrar el pago",
    alExito,
  }: {
    usuarioId: string;
    mesaCobro: MesaSalon | null;
    mesaActual: MesaSalon | null;
    clave: string;
    medio: MedioPago;
    refrescarSalon: () => void;
    alSalir: () => void;
    mensajeErrorPorDefecto?: string;
    alExito?: (datos: { mesa: MesaSalon; medio: MedioPago }) => void;
  },
  deps: Partial<DependenciasCobroCuenta> = {},
): Promise<ResultadoCobroCuenta> {
  if (!mesaCobro?.cuentaId || estaCobroBloqueado(mesaCobro, mesaActual)) {
    return { estado: "bloqueado" };
  }

  const d = { ...DEPENDENCIAS_DEFECTO, ...deps };
  try {
    await d.cobrarCuenta(mesaCobro.cuentaId, {
      clave,
      version: mesaCobro.version,
      medio,
      importe: mesaCobro.total,
    });
    d.limpiarBorrador(usuarioId, mesaCobro.mesaId);
    refrescarSalon();
    alExito?.({ mesa: mesaCobro, medio });
    return { estado: "cobrado", mesa: mesaCobro, medio };
  } catch (err) {
    if (manejarErrorNoAutorizado(err, alSalir)) {
      return { estado: "no_autorizado" };
    }
    refrescarSalon();
    return {
      estado: "error",
      mensaje: err instanceof ErrorApi ? err.message : mensajeErrorPorDefecto,
    };
  }
}

export function useCobroCuenta({
  usuarioId,
  mesas,
  refrescarSalon,
  alSalir,
  mensajeErrorPorDefecto = "No se pudo registrar el pago",
  alAbrir,
  alExito,
}: {
  usuarioId: string;
  mesas: readonly MesaSalon[];
  refrescarSalon: () => void;
  alSalir: () => void;
  mensajeErrorPorDefecto?: string;
  alAbrir?: (mesa: MesaSalon) => void;
  alExito?: (datos: { mesa: MesaSalon; medio: MedioPago }) => void;
}) {
  const [mesa, setMesa] = useState<MesaSalon | null>(null);
  const [clave, setClave] = useState(() => generarClave());
  const [cobrando, setCobrando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enCursoRef = useRef(false);

  const mesaActual = useMemo(
    () => (mesa ? (mesas.find((m) => m.mesaId === mesa.mesaId) ?? null) : null),
    [mesas, mesa],
  );
  const bloqueado = estaCobroBloqueado(mesa, mesaActual);

  const abrir = useCallback(
    (objetivo: MesaSalon) => {
      setError(null);
      setClave(generarClave());
      setMesa(objetivo);
      alAbrir?.(objetivo);
    },
    [alAbrir],
  );

  const cerrar = useCallback(() => {
    setMesa(null);
    setError(null);
  }, []);

  async function confirmar(medio: MedioPago): Promise<boolean> {
    if (enCursoRef.current || !mesa?.cuentaId || bloqueado) {
      return false;
    }
    enCursoRef.current = true;
    setCobrando(true);
    setError(null);
    const objetivo = mesa;
    try {
      const resultado = await ejecutarCobroCuenta({
        usuarioId,
        mesaCobro: objetivo,
        mesaActual,
        clave,
        medio,
        refrescarSalon,
        alSalir,
        mensajeErrorPorDefecto,
        alExito: (datos) => {
          setMesa(null);
          setClave(generarClave());
          alExito?.(datos);
        },
      });
      if (resultado.estado === "error") {
        setError(resultado.mensaje);
        return false;
      }
      return resultado.estado === "cobrado";
    } finally {
      enCursoRef.current = false;
      setCobrando(false);
    }
  }

  return {
    mesa,
    abierto: mesa !== null,
    bloqueado,
    clave,
    cobrando,
    error,
    abrir,
    cerrar,
    confirmar,
  };
}
