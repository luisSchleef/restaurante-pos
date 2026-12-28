import { useMemo, useState } from "react";
import type { MesaSalon, Usuario } from "../api/cliente";
import { ModalCobro, useCobroCuenta } from "../features/cobros";
import {
  useEntregaPedido,
  useEnvioRonda,
  usePedido,
  type ControlEstadoRonda,
} from "../features/pedidos";
import {
  SalonEscritorio,
  useConsultasSalon,
  useCuentaSalon,
  type FiltroSalon,
  type ModoDetalle,
  type SolicitudCopia,
} from "../features/salon";
import { etiquetaMedio, numMesa, pesos } from "../shared/lib/formato";

export function AdminSalonEscritorio({
  usuario,
  mesaIdSel,
  alSeleccionarMesaId,
  modo,
  alCambiarModo,
  verDetalle,
  alCambiarVerDetalle,
  estadoRonda,
  ocupadoExterno,
  notificar,
  alSalir,
  alSolicitarCopia,
}: {
  usuario: Usuario;
  mesaIdSel: string | null;
  alSeleccionarMesaId: (id: string | null) => void;
  modo: ModoDetalle;
  alCambiarModo: (m: ModoDetalle) => void;
  verDetalle: boolean;
  alCambiarVerDetalle: (v: boolean) => void;
  estadoRonda: ControlEstadoRonda;
  ocupadoExterno: boolean;
  notificar: (msg: string) => void;
  alSalir: () => void;
  alSolicitarCopia: (solicitud: SolicitudCopia) => void;
}) {
  const [filtro, setFiltro] = useState<FiltroSalon>("todas");

  const {
    mesasQ,
    mesas,
    alertasAnulacion,
    productos: productosActivos,
    mesasOrdenadas,
    porEntregar,
    porCobrar,
    libres,
    refrescarSalon,
  } = useConsultasSalon({
    rol: usuario.rol,
    incluirPendientes: false,
  });

  const mesasVisibles = useMemo(
    () =>
      filtro === "todas"
        ? mesasOrdenadas
        : mesasOrdenadas.filter((m) => m.estado === filtro),
    [mesasOrdenadas, filtro],
  );

  const mesaSeleccionada = mesaIdSel
    ? (mesas.find((m) => m.mesaId === mesaIdSel) ?? null)
    : (mesasVisibles[0] ?? null);

  const { cuentaQ, cuenta } = useCuentaSalon(mesaSeleccionada?.cuentaId, true);
  const pedido = usePedido(
    usuario.id,
    mesaSeleccionada,
    productosActivos,
    estadoRonda,
  );

  const envioRonda = useEnvioRonda({
    usuarioId: usuario.id,
    mesa: mesaSeleccionada,
    pedido,
    refrescarSalon,
    alSalir,
    alExito: (mesa) => {
      alCambiarModo("detail");
      setFiltro("todas");
      notificar(`Mesa ${numMesa(mesa.numero)} · Pedido enviado a cocina`);
    },
  });

  const entregaPedido = useEntregaPedido({
    refrescarSalon,
    alSalir,
    alExito: ({ mesaNumero }) => {
      notificar(`Mesa ${numMesa(mesaNumero)} · Pedido entregado`);
    },
  });

  const cobro = useCobroCuenta({
    usuarioId: usuario.id,
    mesas,
    refrescarSalon,
    alSalir,
    mensajeErrorPorDefecto: "No se pudo cobrar la cuenta",
    alAbrir: (mesa) => {
      alSeleccionarMesaId(mesa.mesaId);
    },
    alExito: ({ mesa, medio }) => {
      if (pedido.origen?.mesaId === mesa.mesaId) {
        pedido.setBorrador(null);
      }
      alCambiarModo("detail");
      notificar(
        `Mesa ${numMesa(mesa.numero)} · ${pesos(mesa.total)} · ${etiquetaMedio(medio)}`,
      );
    },
  });

  const ocupado =
    ocupadoExterno ||
    envioRonda.enviando ||
    entregaPedido.entregando ||
    cobro.cobrando;
  const errorAccion = envioRonda.error ?? entregaPedido.error;

  function limpiarErrorAccion() {
    envioRonda.limpiarError();
    entregaPedido.limpiarError();
  }

  function cambiarModo(siguiente: ModoDetalle) {
    limpiarErrorAccion();
    alCambiarModo(siguiente);
  }

  function seleccionarMesa(m: MesaSalon) {
    alSeleccionarMesaId(m.mesaId);
    limpiarErrorAccion();
    pedido.iniciar(m);
    alCambiarModo(m.cuentaId ? "detail" : "edit");
    alCambiarVerDetalle(true);
  }

  function abrirEdicionMesa() {
    if (!mesaSeleccionada) return;
    limpiarErrorAccion();
    alSeleccionarMesaId(mesaSeleccionada.mesaId);
    pedido.iniciar(mesaSeleccionada);
    alCambiarModo("edit");
  }

  function enviarRonda() {
    if (ocupado) return;
    entregaPedido.limpiarError();
    void envioRonda.enviarRonda();
  }

  function marcarEntregado(pedidoId: string) {
    if (!mesaSeleccionada || ocupado) return;
    envioRonda.limpiarError();
    void entregaPedido.entregar({
      pedidoId,
      version: mesaSeleccionada.version,
      mesaNumero: mesaSeleccionada.numero,
      mesaNombre: mesaSeleccionada.nombre,
    });
  }

  return (
    <>
      <SalonEscritorio
        salon={{
          mesasVisibles,
          alertasAnulacion,
          contadores: {
            total: mesas.length,
            porEntregar,
            porCobrar,
            libres,
          },
          cargando: mesasQ.isLoading,
          error: mesasQ.isError,
          alReintentar: () => void mesasQ.refetch(),
          filtro,
          alCambiarFiltro: (id) => {
            setFiltro(id);
            alSeleccionarMesaId(null);
            cambiarModo("detail");
          },
        }}
        detalle={{
          abierto: verDetalle,
          mesaIdSel,
          mesa: mesaSeleccionada,
          modo,
          cuenta,
          cuentaError: cuentaQ.isError,
          alReintentarCuenta: () => void cuentaQ.refetch(),
          alCerrar: () => alCambiarVerDetalle(false),
          alSeleccionarMesa: seleccionarMesa,
          alCambiarModo: cambiarModo,
        }}
        pedido={pedido}
        productos={productosActivos}
        acciones={{
          ocupado,
          error: errorAccion,
          alAbrirEdicion: abrirEdicionMesa,
          alEnviarRonda: enviarRonda,
          alMarcarEntregado: marcarEntregado,
          alAbrirCobro: cobro.abrir,
          alSolicitarCopia,
        }}
      />
      <ModalCobro
        abierto={cobro.abierto}
        bloqueado={cobro.bloqueado}
        mesaNumero={cobro.mesa?.numero ?? 0}
        mesaNombre={cobro.mesa?.nombre}
        total={cobro.mesa?.total ?? 0}
        cargando={ocupado}
        error={cobro.error}
        alCerrar={cobro.cerrar}
        alConfirmar={(medio) => {
          if (!ocupado) void cobro.confirmar(medio);
        }}
      />
    </>
  );
}
