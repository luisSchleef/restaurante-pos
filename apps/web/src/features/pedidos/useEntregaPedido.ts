import { useCallback, useRef, useState } from "react";
import { api, ErrorApi } from "@/api/cliente";
import { manejarErrorNoAutorizado } from "@/features/salon/useConsultasSalon";

export type EntregaObjetivo = {
  pedidoId: string;
  version: number;
  mesaNumero: number;
  mesaNombre?: string | null;
};

export type DependenciasEntregaPedido = {
  entregarPedido: typeof api.entregarPedido;
};

const DEPENDENCIAS_DEFECTO: DependenciasEntregaPedido = {
  entregarPedido: api.entregarPedido,
};

export function claveEntregaPedido(pedidoId: string, version: number): string {
  return `entregar:${pedidoId}:${version}`;
}

export type ResultadoEntregaPedido =
  | { estado: "entregado"; objetivo: EntregaObjetivo }
  | { estado: "no_autorizado" }
  | { estado: "error"; mensaje: string };

export async function ejecutarEntregaPedido(
  {
    objetivo,
    refrescarSalon,
    alSalir,
    alExito,
  }: {
    objetivo: EntregaObjetivo;
    refrescarSalon: () => void;
    alSalir: () => void;
    alExito?: (objetivo: EntregaObjetivo) => void;
  },
  deps: Partial<DependenciasEntregaPedido> = {},
): Promise<ResultadoEntregaPedido> {
  const d = { ...DEPENDENCIAS_DEFECTO, ...deps };
  try {
    await d.entregarPedido(objetivo.pedidoId, {
      clave: claveEntregaPedido(objetivo.pedidoId, objetivo.version),
      version: objetivo.version,
    });
    refrescarSalon();
    alExito?.(objetivo);
    return { estado: "entregado", objetivo };
  } catch (err) {
    if (manejarErrorNoAutorizado(err, alSalir)) {
      return { estado: "no_autorizado" };
    }
    refrescarSalon();
    return {
      estado: "error",
      mensaje: err instanceof ErrorApi ? err.message : "No se pudo entregar",
    };
  }
}

export function useEntregaPedido({
  refrescarSalon,
  alSalir,
  alExito,
  alError,
}: {
  refrescarSalon: () => void;
  alSalir: () => void;
  alExito?: (objetivo: EntregaObjetivo) => void;
  alError?: (mensaje: string) => void;
}) {
  const [entregando, setEntregando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enCursoRef = useRef(false);

  const limpiarError = useCallback(() => {
    setError(null);
  }, []);

  async function entregar(objetivo: EntregaObjetivo): Promise<boolean> {
    if (enCursoRef.current) return false;
    enCursoRef.current = true;
    setEntregando(true);
    setError(null);
    try {
      const resultado = await ejecutarEntregaPedido({
        objetivo,
        refrescarSalon,
        alSalir,
        alExito,
      });
      if (resultado.estado === "error") {
        setError(resultado.mensaje);
        alError?.(resultado.mensaje);
        return false;
      }
      return resultado.estado === "entregado";
    } finally {
      enCursoRef.current = false;
      setEntregando(false);
    }
  }

  return { entregando, error, limpiarError, entregar };
}
