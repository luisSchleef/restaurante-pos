import {
  Alert,
  Button,
  EmptyState,
  Skeleton,
  Stack,
  Text,
} from "@mantine/core";
import { Counter } from "./reactbits/Counter";

export function Importe({ total }: { total: number }) {
  return (
    <Text fw={700} fz={25} lts="-0.03em" lh={1.2} ml="auto">
      <Counter value={total} prefix="$" />
    </Text>
  );
}

export function CargandoPedidos() {
  return (
    <Stack pt="sm" aria-busy="true" aria-label="Cargando pedidos">
      <Skeleton height={132} radius="md" />
      <Skeleton height={132} radius="md" />
    </Stack>
  );
}

export function ErrorCarga({
  texto,
  reintentar,
}: {
  texto: string;
  reintentar: () => void;
}) {
  return (
    <Alert color="red" mt="md" title={texto}>
      <Button variant="outline" onClick={reintentar}>
        Reintentar
      </Button>
    </Alert>
  );
}

export function ListaVacia({
  titulo,
  detalle,
  volver,
}: {
  titulo: string;
  detalle: string;
  volver: () => void;
}) {
  return (
    <EmptyState title={titulo} description={detalle} my="xl">
      <EmptyState.Actions>
        <Button variant="outline" onClick={volver}>
          Ver mesas
        </Button>
      </EmptyState.Actions>
    </EmptyState>
  );
}
