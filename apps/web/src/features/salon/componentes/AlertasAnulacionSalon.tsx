import { Alert, Badge, Button, Group, Stack, Text } from "@mantine/core";
import type {
  AlertaAnulacionComanda,
  TipoAnulacionComanda,
} from "../../../api/cliente";
import { etiquetaComanda, etiquetaMesa } from "../../../shared/lib/formato";

export type AccionComandaIncierta = "copia" | "verificar";

export type SolicitudCopia = {
  comandaId?: string;
  pedidoId: string;
  numero: number;
  mesaNumero: number;
  anulacionTipo?: TipoAnulacionComanda;
  accion?: AccionComandaIncierta;
};

export function resumenLineasAnulacion(
  lineas: AlertaAnulacionComanda["lineas"],
): string {
  return lineas.map((l) => `${l.cantidad} × ${l.nombre}`).join(", ");
}

export function AccionesAnulacionIncierta({
  alerta,
  alSolicitarCopia,
  etiquetaCopia = "Emitir copia",
  grow = false,
  mt,
}: {
  alerta: AlertaAnulacionComanda;
  alSolicitarCopia: (solicitud: SolicitudCopia) => void;
  etiquetaCopia?: string;
  grow?: boolean;
  mt?: "xs";
}) {
  const crearSolicitud = (accion: AccionComandaIncierta): SolicitudCopia => ({
    comandaId: alerta.id,
    pedidoId: alerta.pedidoId,
    numero: alerta.numeroPedido,
    mesaNumero: alerta.mesaNumero,
    anulacionTipo: alerta.tipo,
    accion,
  });

  return (
    <Group gap="xs" wrap="wrap" grow={grow} mt={mt}>
      <Button
        variant="default"
        size="xs"
        onClick={() => alSolicitarCopia(crearSolicitud("copia"))}
      >
        {etiquetaCopia}
      </Button>
      <Button
        variant="subtle"
        color="red.9"
        size="xs"
        onClick={() => alSolicitarCopia(crearSolicitud("verificar"))}
      >
        Marcar verificada
      </Button>
    </Group>
  );
}

export function AlertasAnulacionSalon({
  alertas,
  alSolicitarCopia,
}: {
  alertas: readonly AlertaAnulacionComanda[];
  alSolicitarCopia?: (solicitud: SolicitudCopia) => void;
}) {
  if (alertas.length === 0) return null;

  return (
    <Stack gap="xs" mb="sm" aria-label="Avisos de anulación en cocina">
      {alertas.map((alerta) => {
        const incierta = alerta.estado === "incierta";
        const etiqueta = etiquetaComanda(alerta.estado);
        return (
          <Alert
            key={alerta.id}
            color={incierta ? "red" : "orange"}
            title={`Anulación ${alerta.tipo === "total" ? "total" : "parcial"} · ${etiquetaMesa(alerta.mesaNumero, alerta.mesaNombre)} · Pedido #${alerta.numeroPedido}`}
          >
            <Stack gap={6}>
              <Group gap="xs" wrap="wrap">
                {etiqueta && (
                  <Badge
                    variant="light"
                    color={incierta ? "red" : "orange"}
                    c="var(--ink)"
                  >
                    {etiqueta}
                  </Badge>
                )}
                <Text size="sm">{resumenLineasAnulacion(alerta.lineas)}</Text>
              </Group>
              {alerta.ultimoError && (
                <Text size="sm" c="red.8">
                  {alerta.ultimoError}
                </Text>
              )}
              {alSolicitarCopia && incierta && (
                <AccionesAnulacionIncierta
                  alerta={alerta}
                  alSolicitarCopia={alSolicitarCopia}
                />
              )}
            </Stack>
          </Alert>
        );
      })}
    </Stack>
  );
}
