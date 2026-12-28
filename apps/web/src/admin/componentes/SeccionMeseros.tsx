import {
  Alert,
  Badge,
  Button,
  Group,
  Paper,
  Stack,
  Table,
  Title,
} from "@mantine/core";
import type { MeseroAdmin } from "../../api/cliente";
import { AnimatedContent, Icono } from "../../shared/componentes";
import { BotonAlternarActivo } from "./BotonAlternarActivo";

export function SeccionMeseros({
  movil,
  meseros,
  error,
  alReintentar,
  alNuevo,
  alEditarNombre,
  alCambiarPin,
  alAlternar,
}: {
  movil: boolean;
  meseros: readonly MeseroAdmin[];
  error: boolean;
  alReintentar: () => void;
  alNuevo: () => void;
  alEditarNombre: (m: MeseroAdmin) => void;
  alCambiarPin: (m: MeseroAdmin) => void;
  alAlternar: (m: MeseroAdmin) => void;
}) {
  return (
    <AnimatedContent key="meseros" distance={6} durationMs={180}>
      <Stack component="section" maw={1240} mx="auto" gap="lg">
        <Group justify="space-between">
          {!movil && <Title order={1}>Meseros</Title>}
          <Button
            type="button"
            onClick={alNuevo}
            fullWidth={movil}
            leftSection={<Icono nombre="plus" />}
          >
            Nuevo mesero
          </Button>
        </Group>
        {error ? (
          <Alert color="red">
            <p>No se pudo cargar la lista de meseros.</p>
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
            aria-label="Accesos de meseros"
            verticalSpacing="sm"
            horizontalSpacing="md"
            highlightOnHover
          >
            <Table.Thead bg="var(--surface-warm)">
              <Table.Tr>
                <Table.Th>Nombre</Table.Th>
                <Table.Th>Acceso</Table.Th>
                <Table.Th ta="right">Acciones</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {meseros.map((m) => (
                <Table.Tr key={m.id}>
                  <Table.Td data-label="Nombre">{m.nombre}</Table.Td>
                  <Table.Td data-label="Acceso">
                    <Badge
                      variant="light"
                      color={m.activo ? "teal" : "gray"}
                      c="var(--ink)"
                    >
                      {m.activo ? "Activo" : "Inactivo"}
                    </Badge>
                  </Table.Td>
                  <Table.Td data-label="Acciones">
                    <Group gap="xs" justify="flex-end">
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        onClick={() => alEditarNombre(m)}
                        leftSection={<Icono nombre="edit" />}
                      >
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        onClick={() => alCambiarPin(m)}
                        leftSection={<Icono nombre="key" />}
                      >
                        Cambiar PIN
                      </Button>
                      <BotonAlternarActivo
                        activo={m.activo}
                        onClick={() => alAlternar(m)}
                      />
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
