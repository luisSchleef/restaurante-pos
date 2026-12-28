import { Alert, Button, Group, Stack, Text } from "@mantine/core";
import type { ResultadoPruebaImpresionDto } from "@mesa-pos/contracts";
import { formatearFechaHoraImpresion } from "./EstadoImpresoraResumen";

export function PruebasImpresion({
  guardando,
  probando,
  host,
  destinoGuardado,
  hayCambiosParaPrueba,
  errorPrueba,
  ultimaPrueba,
  zonaHoraria,
  alProbar,
}: {
  guardando: boolean;
  probando: "conexion" | "ticket" | null;
  host: string;
  destinoGuardado: string | null;
  hayCambiosParaPrueba: boolean;
  errorPrueba: string | null;
  ultimaPrueba: ResultadoPruebaImpresionDto | null;
  zonaHoraria?: string;
  alProbar: (tipo: "conexion" | "ticket") => void;
}) {
  const deshabilitado =
    guardando || Boolean(probando) || !destinoGuardado || hayCambiosParaPrueba;

  return (
    <Stack gap="xs">
      <Group grow wrap="wrap">
        <Button
          type="button"
          variant="default"
          loading={probando === "conexion"}
          disabled={deshabilitado}
          onClick={() => alProbar("conexion")}
        >
          {probando === "conexion" ? "Probando conexión..." : "Probar conexión"}
        </Button>

        <Button
          type="button"
          variant="light"
          loading={probando === "ticket"}
          disabled={deshabilitado}
          onClick={() => alProbar("ticket")}
        >
          {probando === "ticket"
            ? "Imprimiendo prueba..."
            : "Imprimir ticket de prueba"}
        </Button>
      </Group>

      {hayCambiosParaPrueba && host.trim() ? (
        <Text size="xs" c="dimmed">
          Guarda los cambios antes de probar la impresora.
        </Text>
      ) : !destinoGuardado ? (
        <Text size="xs" c="dimmed">
          Configura y guarda una dirección IP para habilitar las pruebas.
        </Text>
      ) : null}

      {errorPrueba ? (
        <Alert color="red" variant="light" role="alert">
          {errorPrueba}
        </Alert>
      ) : null}

      {ultimaPrueba &&
      (ultimaPrueba.estado === "completada" ||
        ultimaPrueba.estado === "fallida" ||
        ultimaPrueba.estado === "expirada") ? (
        <Alert
          color={ultimaPrueba.ok ? "green" : "red"}
          variant="light"
          role={ultimaPrueba.ok ? "status" : "alert"}
        >
          <Stack gap={2}>
            <Text size="sm" fw={600}>
              {ultimaPrueba.tipo === "conexion"
                ? "Prueba de conexión"
                : "Ticket de prueba"}{" "}
              ·{" "}
              {ultimaPrueba.ok
                ? "Correcto"
                : ultimaPrueba.estado === "expirada"
                  ? "Sin respuesta"
                  : "Error"}
            </Text>
            <Text size="sm">
              {ultimaPrueba.mensaje ||
                (ultimaPrueba.ok ? "Operación completada" : "La prueba falló")}
            </Text>
            <Text size="xs" c="dimmed">
              {ultimaPrueba.host}:{ultimaPrueba.puerto} ·{" "}
              {formatearFechaHoraImpresion(
                ultimaPrueba.resueltoEn ?? ultimaPrueba.creadoEn,
                zonaHoraria,
              )}
            </Text>
          </Stack>
        </Alert>
      ) : null}
    </Stack>
  );
}
