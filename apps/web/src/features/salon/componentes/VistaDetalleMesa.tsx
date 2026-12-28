import { Group } from "@mantine/core";
import type { CuentaDetalle, MesaSalon, Usuario } from "../../../api/cliente";
import {
  AnimatedList,
  CargandoPedidos,
  ErrorCarga,
  Importe,
} from "../../../shared/componentes";
import {
  TarjetaPedido,
  type AnulacionObjetivo,
  type SolicitudCopia,
} from "./TarjetaPedido";

export function VistaDetalleMesa({
  mesa,
  cuenta,
  error,
  rolUsuario,
  enviando,
  alReintentar,
  alSolicitarCopia,
  alAnular,
  alEntregar,
}: {
  mesa: MesaSalon;
  cuenta: CuentaDetalle | null;
  error: boolean;
  rolUsuario: Usuario["rol"];
  enviando: boolean;
  alReintentar: () => void;
  alSolicitarCopia?: (solicitud: SolicitudCopia) => void;
  alAnular: (objetivo: AnulacionObjetivo) => void;
  alEntregar: (
    pedidoId: string,
    version: number,
    mesaNumero: number,
    mesaNombre?: string | null,
  ) => void;
}) {
  return (
    <>
      <Group justify="flex-end" pt="md">
        <Importe total={mesa.total} />
      </Group>
      {error ? (
        <ErrorCarga
          texto="No se pudo cargar el detalle de la cuenta."
          reintentar={alReintentar}
        />
      ) : cuenta ? (
        <AnimatedList
          items={[...cuenta.pedidos].reverse()}
          getKey={(p) => p.id}
          className="mesero-lista"
          renderItem={(p) => (
            <TarjetaPedido
              pedido={p}
              mesa={mesa}
              rolUsuario={rolUsuario}
              enviando={enviando}
              alSolicitarCopia={alSolicitarCopia}
              alAnular={alAnular}
              alEntregar={alEntregar}
            />
          )}
        />
      ) : (
        <CargandoPedidos />
      )}
    </>
  );
}
