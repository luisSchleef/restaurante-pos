import {
  Badge,
  Box,
  Button,
  Card,
  Divider,
  Group,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import type {
  MesaSalon,
  PedidoCuenta,
  PedidoPendiente,
  Usuario,
} from "../../../api/cliente";
import { Icono, TiempoEspera } from "../../../shared/componentes";
import {
  etiquetaComanda,
  etiquetaMesa,
  horaLocal,
  pesos,
} from "../../../shared/lib/formato";
import type { AnulacionObjetivo } from "../../pedidos";
import {
  AccionesAnulacionIncierta,
  resumenLineasAnulacion,
  type SolicitudCopia,
} from "./AlertasAnulacionSalon";

export type { AnulacionObjetivo, SolicitudCopia };

export function TarjetaPedido({
  pedido,
  mesa,
  rolUsuario,
  enviando,
  alSolicitarCopia,
  alAnular,
  alEntregar,
}: {
  pedido: PedidoPendiente | PedidoCuenta;
  mesa: Pick<MesaSalon, "numero" | "nombre" | "version">;
  rolUsuario: Usuario["rol"];
  enviando: boolean;
  alSolicitarCopia?: (solicitud: SolicitudCopia) => void;
  alAnular?: (objetivo: AnulacionObjetivo) => void;
  alEntregar: (
    pedidoId: string,
    version: number,
    mesaNumero: number,
    mesaNombre?: string | null,
  ) => void;
}) {
  const pendiente = "enviadoEn" in pedido;
  const fecha = pendiente ? pedido.enviadoEn : pedido.enviado.fecha;
  const resolucion = pendiente ? undefined : pedido.resolucion;
  const anulado = resolucion?.tipo === "anulado";
  const entregado = resolucion?.tipo === "entregado";
  const etiquetaImp = anulado ? null : etiquetaComanda(pedido.comandaEstado);

  return (
    <Card
      component="article"
      withBorder
      padding="sm"
      bg={anulado ? "var(--surface-soft)" : undefined}
    >
      <Group justify="space-between" gap="xs">
        <Title order={2} size="h4">
          {pendiente
            ? etiquetaMesa(mesa.numero, mesa.nombre)
            : `Pedido #${pedido.numero}`}
        </Title>
        <Badge
          radius="sm"
          bg={
            entregado ? "var(--mint)" : anulado ? "var(--line)" : "var(--hot)"
          }
          c={resolucion ? "var(--ink)" : "var(--hot-text)"}
          leftSection={
            <Icono nombre={entregado ? "check" : anulado ? "close" : "clock"} />
          }
        >
          {entregado ? (
            "Entregado"
          ) : anulado ? (
            "Anulado"
          ) : (
            <TiempoEspera desde={fecha} />
          )}
        </Badge>
      </Group>
      <Group mt={4} mb="xs" gap="xs">
        <Text size="sm" c="dimmed">
          {pendiente
            ? `Pedido #${pedido.numero} · ${pedido.enviadoPor.nombre}`
            : `Tomó ${pedido.enviado.nombre}`}{" "}
          · {horaLocal(fecha)}
          {resolucion &&
            ` · ${entregado ? "Entregó" : "Anuló"} ${resolucion.nombre}`}
        </Text>
        {etiquetaImp && (
          <Badge
            variant="light"
            color={pedido.comandaEstado === "incierta" ? "red" : "gray"}
            c="var(--ink)"
          >
            {etiquetaImp}
          </Badge>
        )}
      </Group>
      {!anulado && pedido.comandaError && (
        <Text c="red.8" size="sm" mb="xs">
          {pedido.comandaError}
        </Text>
      )}
      {alSolicitarCopia && !anulado && pedido.comandaEstado === "incierta" && (
        <Button
          variant="default"
          mb="xs"
          fullWidth
          onClick={() =>
            alSolicitarCopia({
              comandaId: pedido.comandaId ?? undefined,
              pedidoId: pedido.id,
              numero: pedido.numero,
              mesaNumero: mesa.numero,
            })
          }
        >
          Emitir copia
        </Button>
      )}
      {pedido.anulacionesComanda.length > 0 && (
        <Stack gap={6} mb="xs">
          {pedido.anulacionesComanda.map((alerta) => {
            const incierta = alerta.estado === "incierta";
            const et = etiquetaComanda(alerta.estado);
            return (
              <Box
                key={alerta.id}
                p="xs"
                style={{
                  borderRadius: 6,
                  border: "1px solid var(--line)",
                  background: "var(--surface-soft)",
                }}
              >
                <Group gap="xs" wrap="wrap" mb={alerta.ultimoError ? 4 : 0}>
                  <Badge
                    variant="light"
                    color={incierta ? "red" : "orange"}
                    c="var(--ink)"
                  >
                    Anulación {alerta.tipo === "total" ? "total" : "parcial"}
                    {et ? ` · ${et}` : ""}
                  </Badge>
                  <Text size="xs" c="dimmed">
                    {resumenLineasAnulacion(alerta.lineas)}
                  </Text>
                </Group>
                {alerta.ultimoError && (
                  <Text c="red.8" size="xs" mt={4}>
                    {alerta.ultimoError}
                  </Text>
                )}
                {alSolicitarCopia && incierta && (
                  <AccionesAnulacionIncierta
                    alerta={alerta}
                    alSolicitarCopia={alSolicitarCopia}
                    etiquetaCopia="Emitir copia de anulación"
                    grow
                    mt="xs"
                  />
                )}
              </Box>
            );
          })}
        </Stack>
      )}
      {pedido.lineas.map((l) => (
        <Box key={l.lineaId}>
          <Divider color="var(--line)" />
          <Group
            justify="space-between"
            align="baseline"
            wrap="nowrap"
            gap="xs"
            py="xs"
          >
            <Box>
              <Text
                fw={700}
                td={anulado ? "line-through" : undefined}
                c={anulado ? "var(--muted)" : undefined}
              >
                {l.cantidad} × {l.nombre}
              </Text>
              {l.nota && (
                <Text size="sm" c="dimmed">
                  {l.nota}
                </Text>
              )}
            </Box>
            <Text style={{ flexShrink: 0 }}>
              {pesos(l.precio * l.cantidad)}
            </Text>
          </Group>
        </Box>
      ))}
      {!resolucion && (
        <Group wrap="nowrap" mt="xs" gap="xs">
          {rolUsuario === "mesero" && alAnular && (
            <Button
              variant="subtle"
              color="red.9"
              c="var(--cancel)"
              px="xs"
              size="sm"
              h={48}
              onClick={() =>
                alAnular({
                  pedidoId: pedido.id,
                  lineas: pedido.lineas,
                  numero: pedido.numero,
                  mesaNumero: mesa.numero,
                  mesaNombre: mesa.nombre,
                  version: mesa.version,
                  importe: pendiente
                    ? pedido.importe
                    : pedido.lineas.reduce(
                        (s, l) => s + l.precio * l.cantidad,
                        0,
                      ),
                })
              }
            >
              Anular
            </Button>
          )}
          <Button
            flex={1}
            h={48}
            px="xs"
            disabled={enviando}
            onClick={() =>
              alEntregar(pedido.id, mesa.version, mesa.numero, mesa.nombre)
            }
          >
            Marcar entregado
          </Button>
        </Group>
      )}
    </Card>
  );
}
