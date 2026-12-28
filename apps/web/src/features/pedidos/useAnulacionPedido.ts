import type { CantidadAnulada, LineaCuenta } from "@mesa-pos/contracts";
import { useCallback, useRef, useState } from "react";
import { api, ErrorApi, type Usuario } from "@/api/cliente";
import { manejarErrorNoAutorizado } from "@/features/salon/useConsultasSalon";

export type AnulacionObjetivo = {
  pedidoId: string;
  numero: number;
  mesaNumero: number;
  mesaNombre?: string | null;
  version: number;
  importe: number;
  lineas: LineaCuenta[];
};

export type DependenciasAnulacionPedido = {
  anularPedido: typeof api.anularPedido;
};

const DEPENDENCIAS_DEFECTO: DependenciasAnulacionPedido = {
  anularPedido: api.anularPedido,
};

export function puedeAnularPedidos(rol: Usuario["rol"]): boolean {
  return rol === "mesero";
}

export function claveAnulacionPedido(
  pedidoId: string,
  version: number,
): string {
  return `anular:${pedidoId}:${version}`;
}

export type ResultadoAnulacionPedido =
  | { estado: "sin_permiso" }
  | { estado: "anulado"; objetivo: AnulacionObjetivo; mesaQuedoLibre: boolean }
  | { estado: "no_autorizado" }
  | { estado: "error"; mensaje: string };

export async function ejecutarAnulacionPedido(
  {
    rol,
    objetivo,
    seleccion,
    refrescarSalon,
    alSalir,
    alExito,
  }: {
    rol: Usuario["rol"];
    objetivo: AnulacionObjetivo;
    seleccion?: CantidadAnulada[];
    refrescarSalon: () => void;
    alSalir: () => void;
    alExito?: (datos: {
      objetivo: AnulacionObjetivo;
      mesaQuedoLibre: boolean;
    }) => void;
  },
  deps: Partial<DependenciasAnulacionPedido> = {},
): Promise<ResultadoAnulacionPedido> {
  if (!puedeAnularPedidos(rol)) {
    return { estado: "sin_permiso" };
  }

  const d = { ...DEPENDENCIAS_DEFECTO, ...deps };
  try {
    const res = await d.anularPedido(objetivo.pedidoId, {
      clave: claveAnulacionPedido(objetivo.pedidoId, objetivo.version),
      version: objetivo.version,
      ...(seleccion ? { lineas: seleccion } : {}),
    });
    const mesaQuedoLibre = res.resumen.estado === "libre";
    refrescarSalon();
    alExito?.({ objetivo, mesaQuedoLibre });
    return { estado: "anulado", objetivo, mesaQuedoLibre };
  } catch (err) {
    if (manejarErrorNoAutorizado(err, alSalir)) {
      return { estado: "no_autorizado" };
    }
    refrescarSalon();
    return {
      estado: "error",
      mensaje: err instanceof ErrorApi ? err.message : "No se pudo anular",
    };
  }
}

export function useAnulacionPedido({
  rol,
  refrescarSalon,
  alSalir,
  alAbrir,
  alExito,
  alError,
}: {
  rol: Usuario["rol"];
  refrescarSalon: () => void;
  alSalir: () => void;
  alAbrir?: (objetivo: AnulacionObjetivo) => void;
  alExito?: (datos: {
    objetivo: AnulacionObjetivo;
    mesaQuedoLibre: boolean;
  }) => void;
  alError?: (mensaje: string) => void;
}) {
  const [objetivo, setObjetivo] = useState<AnulacionObjetivo | null>(null);
  const [anulando, setAnulando] = useState(false);
  const enCursoRef = useRef(false);

  const abrir = useCallback(
    (destino: AnulacionObjetivo) => {
      if (!puedeAnularPedidos(rol)) return;
      setObjetivo(destino);
      alAbrir?.(destino);
    },
    [rol, alAbrir],
  );

  const cerrar = useCallback(() => {
    setObjetivo(null);
  }, []);

  async function confirmar(seleccion: CantidadAnulada[]): Promise<boolean> {
    if (!objetivo || enCursoRef.current || !puedeAnularPedidos(rol)) {
      return false;
    }
    enCursoRef.current = true;
    setAnulando(true);
    const actual = objetivo;
    try {
      const resultado = await ejecutarAnulacionPedido({
        rol,
        objetivo: actual,
        seleccion,
        refrescarSalon,
        alSalir,
        alExito: (datos) => {
          setObjetivo(null);
          alExito?.(datos);
        },
      });
      if (resultado.estado === "error") {
        setObjetivo(null);
        alError?.(resultado.mensaje);
        return false;
      }
      return resultado.estado === "anulado";
    } finally {
      enCursoRef.current = false;
      setAnulando(false);
    }
  }

  return {
    puedeAnular: puedeAnularPedidos(rol),
    objetivo,
    anulando,
    abrir,
    cerrar,
    confirmar,
  };
}
