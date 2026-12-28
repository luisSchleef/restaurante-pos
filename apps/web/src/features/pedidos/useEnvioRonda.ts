import { useCallback, useRef, useState } from "react";
import { api, ErrorApi, type MesaSalon } from "../../api/cliente";
import {
  generarClave,
  guardarBorrador,
  limpiarBorrador,
} from "../../shared/lib/borradores";
import { manejarErrorNoAutorizado } from "../salon/useConsultasSalon";
import type { usePedido } from "./usePedido";

export type EstadoPedido = ReturnType<typeof usePedido>;

export type DependenciasEnvioRonda = {
  enviarPedido: typeof api.enviarPedido;
  limpiarBorrador: typeof limpiarBorrador;
  guardarBorrador: typeof guardarBorrador;
  generarClave: typeof generarClave;
};

const DEPENDENCIAS_DEFECTO: DependenciasEnvioRonda = {
  enviarPedido: api.enviarPedido,
  limpiarBorrador,
  guardarBorrador,
  generarClave,
};

export const MENSAJE_ENVIO_SIN_CONEXION =
  "Envío sin confirmar. Conservamos tu borrador y la clave para evitar duplicados; reintenta al recuperar conexión.";

export type ResultadoEnvioRonda =
  | { estado: "omitido" }
  | { estado: "enviado"; mesa: MesaSalon }
  | { estado: "no_autorizado" }
  | { estado: "error"; mensaje: string };

export async function ejecutarEnvioRonda(
  {
    usuarioId,
    mesa,
    pedido,
    refrescarSalon,
    alSalir,
    alExito,
  }: {
    usuarioId: string;
    mesa: MesaSalon | null;
    pedido: Pick<
      EstadoPedido,
      "origen" | "borrador" | "setBorrador" | "lineasBorrador" | "bloqueado"
    >;
    refrescarSalon: () => void;
    alSalir: () => void;
    alExito?: (mesa: MesaSalon) => void;
  },
  deps: Partial<DependenciasEnvioRonda> = {},
): Promise<ResultadoEnvioRonda> {
  if (
    !mesa ||
    pedido.bloqueado ||
    !pedido.origen ||
    !pedido.borrador ||
    pedido.lineasBorrador.length === 0
  ) {
    return { estado: "omitido" };
  }

  const d = { ...DEPENDENCIAS_DEFECTO, ...deps };
  const borradorActual = pedido.borrador;

  try {
    await d.enviarPedido(pedido.origen.mesaId, {
      clave: borradorActual.clave,
      cuentaId: pedido.origen.cuentaId,
      version: pedido.origen.version,
      lineas: pedido.lineasBorrador.map((l) => ({
        productoId: l.productoId,
        cantidad: l.cantidad,
        nota: l.nota.trim() || undefined,
        precioVisto: l.precio,
      })),
    });

    d.limpiarBorrador(usuarioId, mesa.mesaId);
    pedido.setBorrador(null);
    refrescarSalon();
    alExito?.(mesa);
    return { estado: "enviado", mesa };
  } catch (err) {
    if (manejarErrorNoAutorizado(err, alSalir)) {
      return { estado: "no_autorizado" };
    }

    if (err instanceof ErrorApi && err.codigo === "SIN_CONEXION") {
      return { estado: "error", mensaje: MENSAJE_ENVIO_SIN_CONEXION };
    }

    refrescarSalon();

    if (err instanceof ErrorApi && err.status === 409) {
      const nuevaClave = d.generarClave();
      const actualizado = {
        ...borradorActual,
        cuentaId: mesa.cuentaId,
        clave: nuevaClave,
      };
      d.guardarBorrador(usuarioId, mesa.mesaId, actualizado);
      pedido.setBorrador((prev) =>
        prev
          ? {
              ...prev,
              cuentaId: mesa.cuentaId,
              clave: nuevaClave,
            }
          : prev,
      );
      return {
        estado: "error",
        mensaje: `${err.message}. Actualizamos los datos de la mesa para que revises antes de reenviar.`,
      };
    }

    return {
      estado: "error",
      mensaje:
        err instanceof ErrorApi ? err.message : "No se pudo enviar el pedido",
    };
  }
}

export function useEnvioRonda({
  usuarioId,
  mesa,
  pedido,
  refrescarSalon,
  alSalir,
  alExito,
  alError,
}: {
  usuarioId: string;
  mesa: MesaSalon | null;
  pedido: EstadoPedido;
  refrescarSalon: () => void;
  alSalir: () => void;
  alExito?: (mesa: MesaSalon) => void;
  alError?: (mensaje: string) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enCursoRef = useRef(false);

  const limpiarError = useCallback(() => {
    setError(null);
  }, []);

  async function enviarRonda(): Promise<boolean> {
    if (
      enCursoRef.current ||
      !mesa ||
      pedido.bloqueado ||
      !pedido.origen ||
      !pedido.borrador ||
      pedido.lineasBorrador.length === 0
    ) {
      return false;
    }

    enCursoRef.current = true;
    setEnviando(true);
    setError(null);
    try {
      const resultado = await ejecutarEnvioRonda({
        usuarioId,
        mesa,
        pedido,
        refrescarSalon,
        alSalir,
        alExito,
      });
      if (resultado.estado === "error") {
        setError(resultado.mensaje);
        alError?.(resultado.mensaje);
        return false;
      }
      return resultado.estado === "enviado";
    } finally {
      enCursoRef.current = false;
      setEnviando(false);
    }
  }

  return { enviando, error, limpiarError, enviarRonda };
}
