import {
  Alert,
  Badge,
  Divider,
  Group,
  Paper,
  Stack,
  Text,
} from "@mantine/core";
import type { RespuestaEstadoImpresionAdmin } from "@mesa-pos/contracts";

export function formatearFechaHoraImpresion(
  iso: string | null,
  zonaHoraria?: string,
): string {
  if (!iso) return "Sin comunicación registrada";
  try {
    return new Date(iso).toLocaleString("es-CL", {
      timeZone: zonaHoraria || "America/Santiago",
      dateStyle: "short",
      timeStyle: "medium",
      hour12: false,
    });
  } catch {
    return new Date(iso).toLocaleString("es-CL", {
      dateStyle: "short",
      timeStyle: "medium",
      hour12: false,
    });
  }
}

function obtenerEstadoVisualImpresora(data: RespuestaEstadoImpresionAdmin): {
  color: string;
  etiqueta: string;
} {
  const { configuracion, ultimaPrueba } = data;
  if (configuracion.configurada) {
    if (!configuracion.activa) {
      return { color: "gray", etiqueta: "Desactivada" };
    }
    if (
      ultimaPrueba &&
      ultimaPrueba.host === configuracion.host &&
      ultimaPrueba.puerto === configuracion.puerto
    ) {
      if (ultimaPrueba.estado === "completada") {
        return { color: "green", etiqueta: "Disponible" };
      }
      if (ultimaPrueba.estado === "fallida") {
        return { color: "red", etiqueta: "Con error" };
      }
      if (ultimaPrueba.estado === "expirada") {
        return { color: "yellow", etiqueta: "Sin verificar" };
      }
    }
    return { color: "blue", etiqueta: "Activada (sin probar)" };
  }
  return { color: "gray", etiqueta: "Sin configurar" };
}

export function EstadoImpresoraResumen({
  data,
  zonaHoraria,
}: {
  data: RespuestaEstadoImpresionAdmin;
  zonaHoraria?: string;
}) {
  const estadoImpresora = obtenerEstadoVisualImpresora(data);

  return (
    <>
      <Paper p="sm" withBorder bg="var(--mantine-color-default-hover)">
        <Stack gap="xs">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text size="sm" fw={500}>
              Conector de impresión
            </Text>
            <Badge
              color={
                data.conector.conectado
                  ? "green"
                  : data.conector.ultimaComunicacionEn
                    ? "red"
                    : "gray"
              }
              variant="light"
            >
              {data.conector.conectado
                ? "Conectado"
                : data.conector.ultimaComunicacionEn
                  ? "Desconectado"
                  : "Sin comunicación"}
            </Badge>
          </Group>
          <Text size="xs" c="dimmed">
            Última comunicación:{" "}
            {formatearFechaHoraImpresion(
              data.conector.ultimaComunicacionEn,
              zonaHoraria,
            )}
          </Text>

          <Divider />

          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text size="sm" fw={500}>
              Impresora de cocina
            </Text>
            <Badge color={estadoImpresora.color} variant="light">
              {estadoImpresora.etiqueta}
            </Badge>
          </Group>
          <Text size="xs" c="dimmed">
            {data.configuracion.configurada
              ? data.configuracion.host
                ? `${data.configuracion.nombre} · ${data.configuracion.host}:${data.configuracion.puerto} (${data.configuracion.papel} mm)`
                : `${data.configuracion.nombre} · Sin IP configurada`
              : "Aún no configurada desde administración"}
          </Text>
        </Stack>
      </Paper>

      {data.configuracion.configurada &&
      !data.configuracion.activa &&
      data.pendientesEnCola > 0 ? (
        <Alert color="yellow" variant="light">
          {data.pendientesEnCola === 1
            ? "Hay 1 comanda pendiente en cola."
            : `Hay ${data.pendientesEnCola} comandas pendientes en cola.`}{" "}
          Se imprimirán cuando vuelvas a activar la impresión.
        </Alert>
      ) : null}
    </>
  );
}
