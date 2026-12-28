import { Box, Card, Divider, Group, Text } from "@mantine/core";
import type { MesaSalon } from "../../../api/cliente";
import { Icono, useTextoEspera } from "../../../shared/componentes";
import {
  etiquetaMesaCompleta,
  numMesa,
  pesos,
} from "../../../shared/lib/formato";

const ESTADOS = {
  por_entregar: { texto: "Por entregar", fondo: "var(--hot)" },
  por_cobrar: { texto: "Por cobrar", fondo: "var(--mint)" },
  libre: { texto: "Libre", fondo: "var(--white)" },
};

export function TarjetaMesa({
  mesa,
  alAbrir,
  seleccionada,
}: {
  mesa: MesaSalon;
  seleccionada?: boolean;
  alAbrir: () => void;
}) {
  const { texto, fondo } = ESTADOS[mesa.estado];
  const espera = useTextoEspera(
    mesa.esperaDesde,
    mesa.estado === "por_entregar",
  );
  const detalleEspera =
    mesa.estado === "por_entregar"
      ? espera === "Ahora"
        ? ", esperando desde ahora"
        : `, esperando ${espera}`
      : "";
  return (
    <Card
      component="button"
      type="button"
      className="tarjeta-mesa"
      data-mesa-id={mesa.mesaId}
      aria-pressed={seleccionada}
      withBorder
      bg={fondo}
      c={mesa.estado === "por_entregar" ? "var(--hot-text)" : "var(--ink)"}
      onClick={alAbrir}
      aria-label={`${etiquetaMesaCompleta(mesa.numero, mesa.nombre)}, ${texto}${detalleEspera}${mesa.total ? `, ${pesos(mesa.total)}` : ""}`}
    >
      <Group justify="space-between" gap={4}>
        <Text className="tarjeta-numero" fw={700} lh={1.08} lts="-0.04em">
          {numMesa(mesa.numero)}
        </Text>
        {mesa.estado === "por_entregar" ? (
          <Group gap={4} fz={13} wrap="nowrap">
            <Icono nombre="clock" />
            <span>{espera}</span>
          </Group>
        ) : (
          <Icono nombre={mesa.estado === "por_cobrar" ? "receipt" : "plus"} />
        )}
      </Group>
      {mesa.nombre && (
        <Text size="sm" fw={600} truncate>
          {mesa.nombre}
        </Text>
      )}
      <Divider mt="auto" color="var(--divider-hair)" />
      <Group justify="space-between" gap={2} fw={600} lh={1.2} pt={7}>
        <span>{texto}</span>
        {mesa.total > 0 && (
          <Box component="b" ml="auto">
            {pesos(mesa.total)}
          </Box>
        )}
      </Group>
    </Card>
  );
}
