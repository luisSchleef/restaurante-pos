import {
  ActionIcon,
  Button,
  Checkbox,
  Divider,
  Group,
  Stack,
  Text,
} from "@mantine/core";
import type { CantidadAnulada } from "@mesa-pos/contracts";
import { useState } from "react";
import { Icono, Modal } from "../../../shared/componentes";
import { etiquetaMesa, pesos } from "../../../shared/lib/formato";
import type { AnulacionObjetivo } from "./TarjetaPedido";

type Props = {
  objetivo: AnulacionObjetivo;
  enviando: boolean;
  alCerrar: () => void;
  alConfirmar: (seleccion: CantidadAnulada[]) => void;
};

export function ModalAnularPedido({
  objetivo,
  ...acciones
}: Omit<Props, "objetivo"> & { objetivo: AnulacionObjetivo | null }) {
  return (
    <Modal
      abierto={objetivo !== null}
      titulo={objetivo ? `Anular · Pedido #${objetivo.numero}` : ""}
      alCerrar={() => {
        if (!acciones.enviando) acciones.alCerrar();
      }}
    >
      {objetivo && (
        <SeleccionAnulacion
          key={`${objetivo.pedidoId}:${objetivo.version}`}
          objetivo={objetivo}
          {...acciones}
        />
      )}
    </Modal>
  );
}

function SeleccionAnulacion({
  objetivo,
  enviando,
  alCerrar,
  alConfirmar,
}: Props) {
  const [cantidades, setCantidades] = useState<Record<string, number>>({});
  const { lineas, importe } = objetivo;
  const seleccion = lineas
    .map(({ lineaId }) => ({ lineaId, cantidad: cantidades[lineaId] ?? 0 }))
    .filter((l) => l.cantidad > 0);
  const descuento = lineas.reduce(
    (s, l) => s + l.precio * (cantidades[l.lineaId] ?? 0),
    0,
  );
  const todo =
    lineas.length > 0 &&
    lineas.every((l) => (cantidades[l.lineaId] ?? 0) === l.cantidad);
  const unidades = seleccion.reduce((s, l) => s + l.cantidad, 0);
  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        {etiquetaMesa(objetivo.mesaNumero, objetivo.mesaNombre)} · Elige cuántas
        unidades quieres anular.
      </Text>
      <Checkbox
        checked={todo}
        indeterminate={!todo && unidades > 0}
        label="Anular todo el pedido"
        disabled={enviando}
        onChange={() =>
          setCantidades(
            todo
              ? {}
              : Object.fromEntries(lineas.map((l) => [l.lineaId, l.cantidad])),
          )
        }
      />
      <Stack gap="xs" style={{ maxHeight: "38dvh", overflowY: "auto" }}>
        {lineas.map(({ lineaId, nombre, nota, cantidad, precio }) => {
          const valor = cantidades[lineaId] ?? 0;
          const cambiar = (n: number) =>
            setCantidades((prev) => ({ ...prev, [lineaId]: n }));
          const etiqueta = nota ? `${nombre}, ${nota}` : nombre;
          return (
            <Group key={lineaId} wrap="nowrap" gap="xs" py={6}>
              <Stack
                gap={2}
                flex={1}
                style={{ minWidth: 0, overflowWrap: "anywhere" }}
              >
                <Text fw={600}>{nombre}</Text>
                {nota && <Text size="sm">{nota}</Text>}
                <Text size="xs" c="dimmed">
                  {cantidad} × {pesos(precio)}
                </Text>
              </Stack>
              <Group gap={6} wrap="nowrap">
                <ActionIcon
                  size={42}
                  variant="outline"
                  aria-label={`Anular una unidad menos de ${etiqueta}`}
                  disabled={enviando || valor === 0}
                  onClick={() => cambiar(valor - 1)}
                >
                  <Icono nombre="minus" />
                </ActionIcon>
                <Text fw={700} ta="center" miw={38} aria-live="polite">
                  {valor}/{cantidad}
                </Text>
                <ActionIcon
                  size={42}
                  variant="outline"
                  aria-label={`Anular una unidad más de ${etiqueta}`}
                  disabled={enviando || valor >= cantidad}
                  onClick={() => cambiar(valor + 1)}
                >
                  <Icono nombre="plus" />
                </ActionIcon>
              </Group>
            </Group>
          );
        })}
      </Stack>
      <Divider />
      <Stack gap={4} aria-live="polite">
        <Group justify="space-between">
          <Text>Se descontará</Text>
          <Text fw={700} c="var(--cancel)">
            {pesos(descuento)}
          </Text>
        </Group>
        <Group justify="space-between">
          <Text fw={600}>Queda en este pedido</Text>
          <Text fw={700}>{pesos(importe - descuento)}</Text>
        </Group>
      </Stack>
      <Group gap="xs" wrap="nowrap">
        <Button
          variant="outline"
          px="md"
          data-autofocus
          disabled={enviando}
          onClick={alCerrar}
        >
          Volver
        </Button>
        <Button
          color="red.9"
          flex={1}
          px="xs"
          disabled={enviando || !unidades}
          onClick={() => alConfirmar(seleccion)}
        >
          {enviando
            ? "Anulando…"
            : todo
              ? "Anular todo"
              : unidades === 1
                ? "Anular 1 unidad"
                : `Anular ${unidades} unidades`}
        </Button>
      </Group>
    </Stack>
  );
}
