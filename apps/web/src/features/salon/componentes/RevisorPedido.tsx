import {
  Alert,
  Box,
  Divider,
  Group,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { Importe } from "../../../shared/componentes";
import { etiquetaMesa, pesos } from "../../../shared/lib/formato";

type LineaRevision = {
  productoId: string;
  nombre: string;
  precio: number;
  cantidad: number;
  nota: string;
};

export function RevisorPedido({
  lineas,
  alCambiarNota,
  variante = "movil",
  mesaNumero,
  mesaNombre,
  total,
  error,
}: {
  lineas: readonly LineaRevision[];
  alCambiarNota: (productoId: string, nota: string) => void;
  variante?: "movil" | "escritorio";
  mesaNumero?: number;
  mesaNombre?: string | null;
  total?: number;
  error?: string | null;
}) {
  if (variante === "escritorio") {
    return (
      <Stack>
        {lineas.map((l) => (
          <Box key={l.productoId}>
            <Group justify="space-between" mb="xs">
              <b>
                {l.cantidad} × {l.nombre}
              </b>
              <b>{pesos(l.precio * l.cantidad)}</b>
            </Group>
            <TextInput
              maxLength={120}
              aria-label={`Observación para ${l.nombre}`}
              placeholder="Observación (opcional)"
              value={l.nota}
              onChange={(e) =>
                alCambiarNota(l.productoId, e.currentTarget.value)
              }
            />
          </Box>
        ))}
      </Stack>
    );
  }

  return (
    <Stack pt="md" gap="sm">
      {mesaNumero !== undefined && total !== undefined && (
        <Group justify="space-between" gap="xs">
          <Text fw={700}>{etiquetaMesa(mesaNumero, mesaNombre)}</Text>
          <Importe total={total} />
        </Group>
      )}
      {error && <Alert color="red">{error}</Alert>}
      {lineas.map((l) => (
        <Stack key={l.productoId} gap="xs">
          <Divider color="var(--line)" />
          <Group justify="space-between" wrap="nowrap" gap="xs">
            <Text fw={700}>
              {l.cantidad} × {l.nombre}
            </Text>
            <Text fw={700} style={{ flexShrink: 0 }}>
              {pesos(l.precio * l.cantidad)}
            </Text>
          </Group>
          <TextInput
            maxLength={120}
            aria-label={`Nota para ${l.nombre}`}
            placeholder="Observación (opcional)"
            value={l.nota}
            onChange={(e) => alCambiarNota(l.productoId, e.currentTarget.value)}
          />
        </Stack>
      ))}
      {total !== undefined && (
        <Group justify="space-between" gap="xs">
          <Text fw={700}>Total de la ronda</Text>
          <Importe total={total} />
        </Group>
      )}
    </Stack>
  );
}
