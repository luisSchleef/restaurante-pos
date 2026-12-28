import { Button, Card, Group, SimpleGrid, Text, Title } from "@mantine/core";
import type { MesaSalon } from "../../../api/cliente";
import {
  AnimatedList,
  CargandoPedidos,
  ErrorCarga,
  Icono,
  Importe,
  ListaVacia,
} from "../../../shared/componentes";
import { etiquetaMesa, horaLocal } from "../../../shared/lib/formato";

export function VistaPorCobrar({
  mesas,
  cargando,
  error,
  enviando,
  alReintentar,
  alVerMesas,
  alVerCuenta,
  alCobrar,
}: {
  mesas: readonly MesaSalon[];
  cargando: boolean;
  error: boolean;
  enviando: boolean;
  alReintentar: () => void;
  alVerMesas: () => void;
  alVerCuenta: (mesa: MesaSalon) => void;
  alCobrar: (mesa: MesaSalon) => void;
}) {
  if (error) {
    return (
      <ErrorCarga
        texto="No se pudieron cargar las cuentas por cobrar."
        reintentar={alReintentar}
      />
    );
  }
  if (cargando) return <CargandoPedidos />;
  if (mesas.length === 0) {
    return (
      <ListaVacia
        titulo="Nada por cobrar"
        detalle="No hay cuentas listas para cobro."
        volver={alVerMesas}
      />
    );
  }
  return (
    <AnimatedList
      items={mesas}
      getKey={(m) => m.mesaId}
      className="mesero-lista"
      renderItem={(m) => (
        <Card component="article" withBorder padding="sm">
          <Title order={2} size="h4">
            {etiquetaMesa(m.numero, m.nombre)}
          </Title>
          <Group justify="space-between" gap="xs" my="sm">
            <Text size="sm" c="dimmed">
              {m.abiertaEn
                ? `Abierta ${horaLocal(m.abiertaEn)}`
                : "Lista para cobro"}
            </Text>
            <Importe total={m.total} />
          </Group>
          <SimpleGrid cols={2} spacing="xs">
            <Button
              variant="outline"
              h={48}
              px="xs"
              data-mesa-id={m.mesaId}
              onClick={() => alVerCuenta(m)}
            >
              Ver cuenta
            </Button>
            <Button
              h={48}
              px="xs"
              disabled={enviando}
              onClick={() => alCobrar(m)}
              leftSection={<Icono nombre="receipt" />}
            >
              Cobrar
            </Button>
          </SimpleGrid>
        </Card>
      )}
    />
  );
}
