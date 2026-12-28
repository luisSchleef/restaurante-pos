import type { PedidoPendiente, Usuario } from "../../../api/cliente";
import {
  AnimatedList,
  CargandoPedidos,
  ErrorCarga,
  ListaVacia,
} from "../../../shared/componentes";
import {
  TarjetaPedido,
  type AnulacionObjetivo,
  type SolicitudCopia,
} from "./TarjetaPedido";

export function VistaPendientes({
  pendientes,
  cargando,
  error,
  rolUsuario,
  enviando,
  alReintentar,
  alVerMesas,
  alSolicitarCopia,
  alAnular,
  alEntregar,
}: {
  pendientes: readonly PedidoPendiente[];
  cargando: boolean;
  error: boolean;
  rolUsuario: Usuario["rol"];
  enviando: boolean;
  alReintentar: () => void;
  alVerMesas: () => void;
  alSolicitarCopia?: (solicitud: SolicitudCopia) => void;
  alAnular: (objetivo: AnulacionObjetivo) => void;
  alEntregar: (
    pedidoId: string,
    version: number,
    mesaNumero: number,
    mesaNombre?: string | null,
  ) => void;
}) {
  if (error) {
    return (
      <ErrorCarga
        texto="No se pudieron cargar los pedidos pendientes."
        reintentar={alReintentar}
      />
    );
  }
  if (cargando) return <CargandoPedidos />;
  if (pendientes.length === 0) {
    return (
      <ListaVacia
        titulo="Todo entregado"
        detalle="No quedan pedidos pendientes."
        volver={alVerMesas}
      />
    );
  }
  return (
    <AnimatedList
      items={pendientes}
      getKey={(p) => p.id}
      className="mesero-lista"
      renderItem={(p) => (
        <TarjetaPedido
          pedido={p}
          mesa={{
            numero: p.mesaNumero,
            nombre: p.mesaNombre,
            version: p.cuentaVersion,
          }}
          rolUsuario={rolUsuario}
          enviando={enviando}
          alSolicitarCopia={alSolicitarCopia}
          alAnular={alAnular}
          alEntregar={alEntregar}
        />
      )}
    />
  );
}
