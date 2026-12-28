import type { FormEvent } from "react";
import { Alert, Button, Stack, TextInput } from "@mantine/core";
import { Modal } from "../../shared/componentes";
import type { ModalProductoEstado } from "../constantes";

export function ModalProducto({
  estado,
  ocupado,
  error,
  alCerrar,
  alGuardar,
}: {
  estado: ModalProductoEstado;
  ocupado: boolean;
  error: string | null;
  alCerrar: () => void;
  alGuardar: (e: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal
      abierto={estado !== null}
      titulo={estado === "nuevo" ? "Nuevo producto" : "Editar producto"}
      alCerrar={alCerrar}
    >
      {estado ? (
        <form onSubmit={alGuardar}>
          <Stack>
            <TextInput
              label="Nombre"
              id="prod-nombre"
              name="nombre"
              type="text"
              maxLength={60}
              defaultValue={estado === "nuevo" ? "" : estado.nombre}
              required
              data-autofocus
            />
            <TextInput
              label="Precio en pesos"
              id="prod-precio"
              name="precio"
              type="number"
              min={1}
              max={99999999}
              step={1}
              defaultValue={estado === "nuevo" ? "" : estado.precio}
              required
            />
            {error ? <Alert color="red">{error}</Alert> : null}
            <Button type="submit" fullWidth disabled={ocupado}>
              {ocupado ? "Guardando..." : "Guardar"}
            </Button>
          </Stack>
        </form>
      ) : null}
    </Modal>
  );
}
