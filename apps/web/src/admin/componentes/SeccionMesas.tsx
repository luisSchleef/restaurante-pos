import {
  Alert,
  Button,
  Group,
  Paper,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import type { MesaAdmin } from "../../api/cliente";
import { AnimatedContent, Icono } from "../../shared/componentes";
import { numMesa } from "../../shared/lib/formato";
import { BotonAlternarActivo } from "./BotonAlternarActivo";

export function SeccionMesas({
  movil,
  mesas,
  error,
  alReintentar,
  alNueva,
  alEditar,
  alAlternar,
}: {
  movil: boolean;
  mesas: readonly MesaAdmin[];
  error: boolean;
  alReintentar: () => void;
  alNueva: () => void;
  alEditar: (m: MesaAdmin) => void;
  alAlternar: (id: string, activa: boolean) => void;
}) {
  return (
    <AnimatedContent key="mesas" distance={6} durationMs={180}>
      <Stack component="section" maw={1240} mx="auto" gap="lg">
        <Group justify="space-between">
          {!movil && <Title order={1}>Mesas</Title>}
          <Button
            type="button"
            onClick={alNueva}
            fullWidth={movil}
            leftSection={<Icono nombre="plus" />}
          >
            Agregar mesa
          </Button>
        </Group>
        {error ? (
          <Alert color="red">
            <p>No se pudo cargar la lista de mesas.</p>
            <Button
              type="button"
              variant="default"
              ml="sm"
              onClick={alReintentar}
            >
              Reintentar
            </Button>
          </Alert>
        ) : null}
        <Paper withBorder style={{ overflow: "hidden" }}>
          <Table
            className="tabla-admin"
            aria-label="Mesas configuradas"
            verticalSpacing="sm"
            horizontalSpacing="md"
            highlightOnHover
          >
            <Table.Thead bg="var(--surface-warm)">
              <Table.Tr>
                <Table.Th>Número</Table.Th>
                <Table.Th>Nombre</Table.Th>
                <Table.Th>Estado</Table.Th>
                <Table.Th ta="right">Acciones</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {mesas.map((m) => (
                <Table.Tr key={m.id}>
                  <Table.Td data-label="Número">
                    Mesa {numMesa(m.numero)}
                  </Table.Td>
                  <Table.Td data-label="Nombre">
                    {m.nombre ? (
                      m.nombre
                    ) : (
                      <Text c="dimmed" size="sm">
                        Por defecto
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td data-label="Estado">
                    {!m.activa
                      ? "Inactiva"
                      : m.tieneCuentaAbierta
                        ? "Cuenta abierta"
                        : "Activa"}
                  </Table.Td>
                  <Table.Td data-label="Acciones">
                    <Group gap="xs" justify="flex-end">
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        onClick={() => alEditar(m)}
                        leftSection={<Icono nombre="edit" />}
                      >
                        Editar
                      </Button>
                      {m.tieneCuentaAbierta ? (
                        <Text c="dimmed" size="sm" miw={148} ta="center">
                          Cierra cuenta primero
                        </Text>
                      ) : (
                        <BotonAlternarActivo
                          activo={m.activa}
                          onClick={() => alAlternar(m.id, m.activa)}
                        />
                      )}
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      </Stack>
    </AnimatedContent>
  );
}
