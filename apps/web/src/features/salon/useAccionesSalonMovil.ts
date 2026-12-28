import { useCallback, useEffect } from "react";
import type { MesaSalon, Producto, Usuario } from "@/api/cliente";
import { etiquetaMedio, etiquetaMesa, pesos } from "@/shared/lib/formato";
import type { ControladorHistorial } from "@/shared/lib/historialMovil";
import { useCobroCuenta } from "@/features/cobros";
import {
  useAnulacionPedido,
  useEntregaPedido,
  useEnvioRonda,
  usePedido,
  type ControlEstadoRonda,
} from "@/features/pedidos";
import { useAvisoSalon } from "./useConsultasSalon";
import type { PantallaMovil } from "./useNavegacionSalonMovil";

export function useAccionesSalonMovil({
  usuario,
  pantalla,
  mesas,
  mesaActiva,
  productos,
  estadoRonda,
  historial,
  setMesaIdActiva,
  refrescarSalon,
  alSalir,
}: {
  usuario: Usuario;
  pantalla: PantallaMovil;
  mesas: MesaSalon[];
  mesaActiva: MesaSalon | null;
  productos: Producto[];
  estadoRonda?: ControlEstadoRonda;
  historial: ControladorHistorial;
  setMesaIdActiva: (id: string | null) => void;
  refrescarSalon: () => void;
  alSalir: () => void;
}) {
  const { aviso, notificar } = useAvisoSalon();
  const pedido = usePedido(usuario.id, mesaActiva, productos, estadoRonda);

  const envioRonda = useEnvioRonda({
    usuarioId: usuario.id,
    mesa: mesaActiva,
    pedido,
    refrescarSalon,
    alSalir,
    alExito: (mesa) => {
      if (pantalla !== "cobrar") {
        historial.volverAHome();
      }
      notificar(
        `${etiquetaMesa(mesa.numero, mesa.nombre)} · Pedido enviado a cocina`,
      );
    },
  });

  const entregaPedido = useEntregaPedido({
    refrescarSalon,
    alSalir,
    alExito: ({ mesaNumero, mesaNombre }) => {
      notificar(`${etiquetaMesa(mesaNumero, mesaNombre)} · Pedido entregado`);
    },
    alError: notificar,
  });

  const anulacion = useAnulacionPedido({
    rol: usuario.rol,
    refrescarSalon,
    alSalir,
    alAbrir: () => {
      historial.abrirModal("anular");
    },
    alExito: ({ objetivo, mesaQuedoLibre }) => {
      if (pantalla === "table" && mesaQuedoLibre) {
        historial.volverAHome();
      } else {
        historial.cerrarModal();
      }
      notificar(
        `${etiquetaMesa(objetivo.mesaNumero, objetivo.mesaNombre)} · Anulación registrada`,
      );
    },
    alError: (mensaje) => {
      historial.cerrarModal();
      notificar(mensaje);
    },
  });

  const cobro = useCobroCuenta({
    usuarioId: usuario.id,
    mesas,
    refrescarSalon,
    alSalir,
    mensajeErrorPorDefecto: "No se pudo registrar el pago",
    alAbrir: (mesa) => {
      setMesaIdActiva(mesa.mesaId);
      historial.abrirModal("cobro");
    },
    alExito: ({ mesa, medio }) => {
      if (pedido.origen?.mesaId === mesa.mesaId) {
        pedido.setBorrador(null);
      }
      if (pantalla !== "cobrar") {
        historial.volverAHome();
      } else {
        historial.cerrarModal();
      }
      notificar(
        `${etiquetaMesa(mesa.numero, mesa.nombre)} · ${pesos(mesa.total)} · ${etiquetaMedio(medio)}`,
      );
    },
  });

  const enviando =
    envioRonda.enviando ||
    entregaPedido.entregando ||
    anulacion.anulando ||
    cobro.cobrando;

  useEffect(() => {
    if (
      (pantalla === "edit" || pantalla === "review") &&
      mesaActiva &&
      pedido.origen?.mesaId !== mesaActiva.mesaId
    ) {
      pedido.iniciar(mesaActiva);
    }
  }, [pantalla, mesaActiva, pedido]);

  const entregar = useCallback(
    (
      pedidoId: string,
      version: number,
      mesaNumero: number,
      mesaNombre?: string | null,
    ) => {
      if (enviando) return;
      void entregaPedido.entregar({
        pedidoId,
        version,
        mesaNumero,
        mesaNombre,
      });
    },
    [enviando, entregaPedido],
  );

  const cerrarModalesAccion = useCallback(() => {
    cobro.cerrar();
    anulacion.cerrar();
  }, [cobro, anulacion]);

  return {
    aviso,
    pedido,
    envioRonda,
    anulacion,
    cobro,
    enviando,
    entregar,
    cerrarModalesAccion,
  };
}
