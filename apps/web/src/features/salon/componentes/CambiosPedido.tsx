import { Alert, Button, Stack, Text } from "@mantine/core";
import type { EstadoPedido } from "@/features/pedidos";

export function CambiosPedido({
  pedido,
  alEditar,
}: {
  pedido: EstadoPedido;
  alEditar: () => void;
}) {
  if (!pedido.bloqueado) return null;
  return (
    <Alert color="red" my="sm" role="alert">
      <Stack gap="xs">
        {pedido.cuentaCambio && (
          <Text>
            La cuenta de esta mesa cambió. Revisa el pedido antes de enviarlo a
            la cuenta actual.
          </Text>
        )}
        {pedido.catalogoCambio && (
          <Text>
            Cambió el precio o el nombre de un producto. Revisa los nuevos
            datos.
          </Text>
        )}
        {pedido.faltantes.map((l) => (
          <Stack gap={4} key={l.productoId}>
            <Text>
              {l.cantidad} × {l.nombre} · No disponible. Quítalo para revisar el
              pedido.
            </Text>
            <Button
              variant="default"
              aria-label={`Quitar ${l.nombre}`}
              onClick={() => {
                pedido.cambiarCantidad(l.productoId, -l.cantidad);
                alEditar();
              }}
            >
              Quitar del pedido
            </Button>
          </Stack>
        ))}
        {!pedido.faltantes.length && (
          <Button
            variant="default"
            onClick={() => {
              pedido.revisarCambios();
              alEditar();
            }}
          >
            Revisar cambios
          </Button>
        )}
      </Stack>
    </Alert>
  );
}
