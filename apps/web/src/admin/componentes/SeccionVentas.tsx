import {
  Alert,
  Button,
  Group,
  Paper,
  SimpleGrid,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import type { ReporteVentas } from "../../api/cliente";
import { AnimatedContent, Counter } from "../../shared/componentes";
import { FilaVenta } from "./FilaVenta";

export function SeccionVentas({
  movil,
  fecha,
  fechaMaxima,
  alCambiarFecha,
  datos,
  cargando,
  error,
  alReintentar,
  ventasAbiertas,
  alAlternarVenta,
  alSalir,
}: {
  movil: boolean;
  fecha: string;
  fechaMaxima: string;
  alCambiarFecha: (fecha: string) => void;
  datos: ReporteVentas | undefined;
  cargando: boolean;
  error: boolean;
  alReintentar: () => void;
  ventasAbiertas: Record<string, boolean>;
  alAlternarVenta: (pagoId: string) => void;
  alSalir: () => void;
}) {
  return (
    <AnimatedContent key="ventas" distance={6} durationMs={180}>
      <Stack component="section" maw={1240} mx="auto" gap="lg">
        <Group justify="space-between">
          {!movil && <Title order={1}>Ventas</Title>}
          <TextInput
            w={movil ? "100%" : undefined}
            type="date"
            aria-label="Fecha de ventas"
            value={fecha}
            max={fechaMaxima || undefined}
            onChange={(e) => {
              if (e.target.value) alCambiarFecha(e.target.value);
            }}
          />
        </Group>

        {error ? (
          <Alert color="red">
            <p>No se pudieron cargar las ventas de esta fecha.</p>
            <Button
              type="button"
              variant="default"
              ml="sm"
              onClick={alReintentar}
            >
              Reintentar
            </Button>
          </Alert>
        ) : cargando || !datos ? (
          <Stack role="status" aria-busy="true">
            <Text>Cargando ventas…</Text>
            <Skeleton height={100} />
          </Stack>
        ) : (
          <>
            <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
              {(
                [
                  ["Total vendido", datos.total],
                  ["Efectivo", datos.porMedio.efectivo],
                  ["Débito", datos.porMedio.debito],
                  ["Transferencia", datos.porMedio.transferencia],
                ] as const
              ).map(([etiqueta, monto], i) => (
                <Paper
                  key={etiqueta}
                  p={{ base: "xs", sm: "lg" }}
                  withBorder
                  bg={i === 0 ? "navy.6" : "white"}
                  c={i === 0 ? "white" : "navy"}
                >
                  <Text size="sm" fw={600} mb={4}>
                    {etiqueta}
                  </Text>
                  <Text fz={{ base: "md", sm: "xl", lg: 28 }} fw={700}>
                    <Counter value={monto ?? 0} prefix="$" />
                  </Text>
                </Paper>
              ))}
            </SimpleGrid>
            <Paper withBorder style={{ overflow: "hidden" }}>
              <Table
                className="tabla-admin tabla-ventas"
                aria-label="Pagos del día"
                verticalSpacing="sm"
                horizontalSpacing="md"
                highlightOnHover
              >
                <Table.Thead bg="var(--surface-warm)">
                  <Table.Tr>
                    <Table.Th>Hora</Table.Th>
                    <Table.Th>Mesa</Table.Th>
                    <Table.Th>Responsable</Table.Th>
                    <Table.Th>Medio de pago</Table.Th>
                    <Table.Th ta="right">Importe</Table.Th>
                    <Table.Th w={48} aria-label="Detalle" />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {datos.pagos.length > 0 ? (
                    datos.pagos.map((p) => (
                      <FilaVenta
                        key={p.id}
                        pago={p}
                        abierta={Boolean(ventasAbiertas[p.id])}
                        alAlternar={() => alAlternarVenta(p.id)}
                        alSalir={alSalir}
                      />
                    ))
                  ) : (
                    <Table.Tr>
                      <Table.Td colSpan={6}>
                        <Text c="dimmed" py="xl" ta="center">
                          Sin pagos registrados para esta fecha.
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Table.Tbody>
              </Table>
            </Paper>
          </>
        )}
      </Stack>
    </AnimatedContent>
  );
}
