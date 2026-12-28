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
import type { Producto } from "../../api/cliente";
import { AnimatedContent, Icono } from "../../shared/componentes";
import { pesos } from "../../shared/lib/formato";
import { BotonAlternarActivo } from "./BotonAlternarActivo";

export function SeccionProductos({
  movil,
  productos,
  error,
  alReintentar,
  alNuevo,
  alEditar,
  alAlternar,
}: {
  movil: boolean;
  productos: readonly Producto[];
  error: boolean;
  alReintentar: () => void;
  alNuevo: () => void;
  alEditar: (p: Producto) => void;
  alAlternar: (p: Producto) => void;
}) {
  return (
    <AnimatedContent key="productos" distance={6} durationMs={180}>
      <Stack component="section" maw={1240} mx="auto" gap="lg">
        <Group justify="space-between">
          {!movil && <Title order={1}>Productos</Title>}
          <Button
            type="button"
            onClick={alNuevo}
            fullWidth={movil}
            leftSection={<Icono nombre="plus" />}
          >
            Nuevo producto
          </Button>
        </Group>
        {error ? (
          <Alert color="red">
            <p>No se pudo cargar el catálogo de productos.</p>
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
            aria-label="Catálogo de productos"
            verticalSpacing="sm"
            horizontalSpacing="md"
            highlightOnHover
          >
            <Table.Thead bg="var(--surface-warm)">
              <Table.Tr>
                <Table.Th>Producto</Table.Th>
                <Table.Th>Precio fijo</Table.Th>
                <Table.Th>Estado</Table.Th>
                <Table.Th ta="right">Acciones</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {productos.map((p) => (
                <Table.Tr key={p.id}>
                  <Table.Td data-label="Producto">{p.nombre}</Table.Td>
                  <Table.Td data-label="Precio fijo">
                    {pesos(p.precio)}
                  </Table.Td>
                  <Table.Td data-label="Estado">
                    <Badge
                      variant="light"
                      color={p.activo ? "teal" : "gray"}
                      c="var(--ink)"
                    >
                      {p.activo ? "Activo" : "Inactivo"}
                    </Badge>
                  </Table.Td>
                  <Table.Td data-label="Acciones">
                    <Group gap="xs" justify="flex-end">
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        onClick={() => alEditar(p)}
                        leftSection={<Icono nombre="edit" />}
                      >
                        Editar
                      </Button>
                      <BotonAlternarActivo
                        activo={p.activo}
                        onClick={() => alAlternar(p)}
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
