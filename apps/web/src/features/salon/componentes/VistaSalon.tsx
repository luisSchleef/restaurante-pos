import { Divider, Group, SimpleGrid, Skeleton, Text } from "@mantine/core";
import type { AlertaAnulacionComanda, MesaSalon } from "../../../api/cliente";
import { Counter, ErrorCarga } from "../../../shared/componentes";
import {
  AlertasAnulacionSalon,
  type SolicitudCopia,
} from "./AlertasAnulacionSalon";
import { TarjetaMesa } from "./TarjetaMesa";

export function VistaSalon({
  mesas,
  alertasAnulacion = [],
  porEntregar,
  porCobrar,
  libres,
  cargando,
  error,
  alReintentar,
  alAbrirMesa,
  alSolicitarCopia,
}: {
  mesas: readonly MesaSalon[];
  alertasAnulacion?: readonly AlertaAnulacionComanda[];
  porEntregar: number;
  porCobrar: number;
  libres: number;
  cargando: boolean;
  error: boolean;
  alReintentar: () => void;
  alAbrirMesa: (mesa: MesaSalon) => void;
  alSolicitarCopia?: (solicitud: SolicitudCopia) => void;
}) {
  return (
    <>
      <Group
        justify="space-between"
        gap={4}
        wrap="nowrap"
        className="mesero-resumen"
      >
        <span>
          <Counter value={porEntregar} /> Por entregar
        </span>
        <Divider orientation="vertical" h={20} my="auto" />
        <span>
          <Counter value={porCobrar} /> Por cobrar
        </span>
        <Divider orientation="vertical" h={20} my="auto" />
        <span>
          <Counter value={libres} /> Libres
        </span>
      </Group>
      <AlertasAnulacionSalon
        alertas={alertasAnulacion}
        alSolicitarCopia={alSolicitarCopia}
      />
      <SimpleGrid cols={2} spacing="var(--mesero-gap)">
        {mesas.map((m) => (
          <TarjetaMesa key={m.mesaId} mesa={m} alAbrir={() => alAbrirMesa(m)} />
        ))}
      </SimpleGrid>
      {error ? (
        <ErrorCarga
          texto="No se pudieron cargar las mesas."
          reintentar={alReintentar}
        />
      ) : cargando ? (
        <SimpleGrid
          cols={2}
          spacing="var(--mesero-gap)"
          aria-busy="true"
          aria-label="Cargando mesas"
        >
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <Skeleton key={n} height={108} radius="md" />
          ))}
        </SimpleGrid>
      ) : mesas.length === 0 ? (
        <Text ta="center" my="xl">
          No hay mesas activas.
        </Text>
      ) : null}
    </>
  );
}
