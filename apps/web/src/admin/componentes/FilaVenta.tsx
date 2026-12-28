import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Badge,
  Box,
  Button,
  Collapse,
  Group,
  Paper,
  Skeleton,
  Stack,
  Table,
  Text,
  UnstyledButton,
} from "@mantine/core";
import {
  api,
  ErrorApi,
  type PagoVenta,
  type PedidoCuenta,
} from "../../api/cliente";
import { Icono } from "../../shared/componentes";
import {
  etiquetaMedio,
  etiquetaMesa,
  horaLocal,
  pesos,
} from "../../shared/lib/formato";

function subtotalPedido(pedido: PedidoCuenta): number {
  return pedido.lineas.reduce((acc, l) => acc + l.precio * l.cantidad, 0);
}

function DetalleVenta({
  pago,
  abierta,
  alSalir,
}: {
  pago: PagoVenta;
  abierta: boolean;
  alSalir: () => void;
}) {
  const cuentaQ = useQuery({
    queryKey: ["cuenta", pago.cuentaId],
    queryFn: () => api.cuenta(pago.cuentaId),
    enabled: abierta,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (cuentaQ.error instanceof ErrorApi && cuentaQ.error.status === 401) {
      alSalir();
    }
  }, [cuentaQ.error, alSalir]);

  if (cuentaQ.isLoading) {
    return (
      <Stack gap="xs" p="md" className="venta-detalle-contenido">
        <Skeleton h={16} w="40%" />
        <Skeleton h={64} />
        <Skeleton h={18} w="30%" ml="auto" />
      </Stack>
    );
  }

  if (cuentaQ.isError || !cuentaQ.data) {
    return (
      <Box p="md" className="venta-detalle-contenido">
        <Alert color="red">
          <Group justify="space-between" align="center" gap="sm" wrap="wrap">
            <Text size="sm">No se pudo cargar el detalle de esta venta.</Text>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => void cuentaQ.refetch()}
            >
              Reintentar
            </Button>
          </Group>
        </Alert>
      </Box>
    );
  }

  const { cuenta } = cuentaQ.data;
  const pedidos = cuenta.pedidos;
  const pedidosActivos = pedidos.filter(
    (p) => p.resolucion?.tipo !== "anulado",
  );
  const totalUnidades = pedidosActivos.reduce(
    (acc, p) => acc + p.lineas.reduce((s, l) => s + l.cantidad, 0),
    0,
  );

  return (
    <Stack gap="sm" p="md" className="venta-detalle-contenido">
      <Text size="sm" c="dimmed">
        Abierta {horaLocal(cuenta.abiertaEn)} · Cobrada{" "}
        {horaLocal(pago.cobradoEn)}
      </Text>

      {pedidos.length === 0 ? (
        <Text size="sm" c="dimmed">
          Sin pedidos registrados en esta cuenta.
        </Text>
      ) : (
        <Stack gap="xs">
          {pedidos.map((pedido) => {
            const anulado = pedido.resolucion?.tipo === "anulado";
            const subtotal = subtotalPedido(pedido);
            return (
              <Paper
                key={pedido.id}
                withBorder
                p="sm"
                bg="white"
                style={anulado ? { opacity: 0.72 } : undefined}
              >
                <Group
                  justify="space-between"
                  align="center"
                  gap="xs"
                  mb="xs"
                  wrap="wrap"
                >
                  <Group gap="xs" wrap="wrap">
                    <Text fw={700} size="sm">
                      Pedido #{pedido.numero}
                    </Text>
                    <Text size="xs" c="dimmed">
                      Enviado por {pedido.enviado.nombre} ·{" "}
                      {horaLocal(pedido.enviado.fecha)}
                    </Text>
                  </Group>
                  <Group gap="xs" align="center">
                    {anulado ? (
                      <Badge
                        variant="light"
                        color="red"
                        c="var(--ink)"
                        size="sm"
                      >
                        Anulado
                      </Badge>
                    ) : null}
                    <Text
                      fw={700}
                      size="sm"
                      c={anulado ? "dimmed" : undefined}
                      td={anulado ? "line-through" : undefined}
                    >
                      {pesos(subtotal)}
                    </Text>
                  </Group>
                </Group>

                <Stack gap={6}>
                  {pedido.lineas.map((linea) => (
                    <Group
                      key={linea.lineaId}
                      justify="space-between"
                      align="flex-start"
                      gap="sm"
                      wrap="nowrap"
                    >
                      <Box style={{ minWidth: 0 }}>
                        <Text
                          size="sm"
                          c={anulado ? "dimmed" : undefined}
                          td={anulado ? "line-through" : undefined}
                        >
                          <b>{linea.cantidad}×</b> {linea.nombre}
                          {linea.cantidad > 1 ? (
                            <Text component="span" size="xs" c="dimmed" ml={6}>
                              ({pesos(linea.precio)} c/u)
                            </Text>
                          ) : null}
                        </Text>
                        {linea.nota ? (
                          <Text size="xs" c="dimmed">
                            Nota: {linea.nota}
                          </Text>
                        ) : null}
                      </Box>
                      <Text
                        size="sm"
                        fw={600}
                        c={anulado ? "dimmed" : undefined}
                        td={anulado ? "line-through" : undefined}
                        style={{ whiteSpace: "nowrap" }}
                      >
                        {pesos(linea.precio * linea.cantidad)}
                      </Text>
                    </Group>
                  ))}
                </Stack>

                {pedido.resolucion ? (
                  <Text size="xs" c="dimmed" mt="xs">
                    {anulado ? "Anulado" : "Entregado"} por{" "}
                    {pedido.resolucion.nombre} ·{" "}
                    {horaLocal(pedido.resolucion.fecha)}
                  </Text>
                ) : null}
              </Paper>
            );
          })}
        </Stack>
      )}

      <Group
        justify="space-between"
        align="center"
        pt="xs"
        gap="xs"
        wrap="wrap"
        style={{ borderTop: "1px solid var(--line)" }}
      >
        <Text size="sm" c="dimmed">
          {totalUnidades} {totalUnidades === 1 ? "producto" : "productos"} ·{" "}
          {etiquetaMedio(pago.medio)} · Cobrado por {pago.responsable.nombre}
        </Text>
        <Text fw={700} size="md">
          Total: {pesos(pago.importe)}
        </Text>
      </Group>
    </Stack>
  );
}

export function FilaVenta({
  pago,
  abierta,
  alAlternar,
  alSalir,
}: {
  pago: PagoVenta;
  abierta: boolean;
  alAlternar: () => void;
  alSalir: () => void;
}) {
  const panelId = `venta-detalle-${pago.id}`;
  const etiqueta = etiquetaMesa(pago.mesaNumero, pago.mesaNombre);

  return (
    <>
      <Table.Tr
        className="venta-fila"
        data-abierta={abierta || undefined}
        onClick={() => {
          if (window.getSelection()?.toString()) return;
          alAlternar();
        }}
      >
        <Table.Td data-label="Hora">{horaLocal(pago.cobradoEn)}</Table.Td>
        <Table.Td data-label="Mesa">{etiqueta}</Table.Td>
        <Table.Td data-label="Responsable">{pago.responsable.nombre}</Table.Td>
        <Table.Td data-label="Medio de pago">
          {etiquetaMedio(pago.medio)}
        </Table.Td>
        <Table.Td data-label="Importe" ta="right">
          <b>{pesos(pago.importe)}</b>
        </Table.Td>
        <Table.Td className="venta-toggle-celda" ta="right">
          <UnstyledButton
            type="button"
            className="venta-toggle-btn"
            aria-expanded={abierta}
            aria-controls={panelId}
            aria-label={
              abierta
                ? `Ocultar detalle de ${etiqueta}`
                : `Ver detalle de ${etiqueta}`
            }
            onClick={(e) => {
              e.stopPropagation();
              alAlternar();
            }}
          >
            <span className="venta-toggle-texto">
              {abierta ? "Ocultar detalle" : "Ver detalle"}
            </span>
            <span className="venta-chevron" data-abierta={abierta || undefined}>
              <Icono nombre="down" />
            </span>
          </UnstyledButton>
        </Table.Td>
      </Table.Tr>
      <Table.Tr
        className="venta-detalle-fila"
        data-abierta={abierta || undefined}
      >
        <Table.Td colSpan={6} className="venta-detalle-celda">
          <Collapse id={panelId} expanded={abierta} keepMounted={false}>
            <DetalleVenta pago={pago} abierta={abierta} alSalir={alSalir} />
          </Collapse>
        </Table.Td>
      </Table.Tr>
    </>
  );
}
