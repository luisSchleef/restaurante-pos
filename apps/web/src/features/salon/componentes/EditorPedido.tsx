import {
  ActionIcon,
  Box,
  Divider,
  Group,
  Skeleton,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import type { Producto } from "../../../api/cliente";
import { ErrorCarga, Icono } from "../../../shared/componentes";
import type { BorradorMesa } from "../../../shared/lib/borradores";
import { pesos } from "../../../shared/lib/formato";

export function EditorPedido({
  productos,
  borrador,
  busqueda,
  alBuscar,
  alCambiarCantidad,
  cargando = false,
  error = false,
  alReintentar,
  variante = "movil",
}: {
  productos: readonly Producto[];
  borrador: BorradorMesa | null;
  busqueda: string;
  alBuscar: (valor: string) => void;
  alCambiarCantidad: (productoId: string, delta: number) => void;
  cargando?: boolean;
  error?: boolean;
  alReintentar?: () => void;
  variante?: "movil" | "escritorio";
}) {
  const esEscritorio = variante === "escritorio";

  return (
    <>
      <Box
        component="search"
        pos="sticky"
        top={esEscritorio ? -16 : 0}
        bg={esEscritorio ? "var(--surface-warm)" : "var(--cream)"}
        py={esEscritorio ? "sm" : "xs"}
        mt={esEscritorio ? -12 : undefined}
        style={{ zIndex: 1 }}
      >
        <TextInput
          type="search"
          aria-label="Buscar producto"
          placeholder="Buscar producto"
          leftSection={<Icono nombre="search" />}
          value={busqueda}
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => alBuscar(e.currentTarget.value)}
        />
      </Box>

      {error && alReintentar ? (
        <ErrorCarga
          texto="No se pudieron cargar los productos."
          reintentar={alReintentar}
        />
      ) : cargando ? (
        <Stack aria-busy="true" aria-label="Cargando productos">
          {[1, 2, 3, 4, 5].map((n) => (
            <Skeleton key={n} height={64} radius="md" />
          ))}
        </Stack>
      ) : productos.length > 0 ? (
        productos.map((p) => {
          const qty = borrador?.lineas[p.id]?.cantidad ?? 0;
          return (
            <Box key={p.id}>
              <Group
                justify="space-between"
                wrap="nowrap"
                gap="xs"
                py={esEscritorio ? "xs" : "sm"}
              >
                <Box miw={0}>
                  <Text fw={esEscritorio ? 600 : 700}>{p.nombre}</Text>
                  <Text size="sm" c="dimmed">
                    {pesos(p.precio)}
                  </Text>
                </Box>
                <Group gap={esEscritorio ? "xs" : 4} wrap="nowrap">
                  {qty > 0 && (
                    <>
                      <ActionIcon
                        variant={esEscritorio ? "default" : "light"}
                        aria-label={`Quitar ${p.nombre}`}
                        onClick={() => alCambiarCantidad(p.id, -1)}
                      >
                        <Icono nombre="minus" />
                      </ActionIcon>
                      <Text
                        ta="center"
                        miw={esEscritorio ? undefined : 22}
                        fw={700}
                      >
                        {qty}
                      </Text>
                    </>
                  )}
                  <ActionIcon
                    aria-label={`Agregar ${p.nombre}`}
                    onClick={() => alCambiarCantidad(p.id, 1)}
                  >
                    <Icono nombre="plus" />
                  </ActionIcon>
                </Group>
              </Group>
              <Divider color="var(--line)" />
            </Box>
          );
        })
      ) : (
        <Text
          c={esEscritorio ? "dimmed" : undefined}
          ta="center"
          py={esEscritorio ? "xl" : undefined}
          my={esEscritorio ? undefined : "xl"}
        >
          {esEscritorio
            ? "Sin resultados"
            : "Sin resultados. Prueba otro nombre."}
        </Text>
      )}
    </>
  );
}
