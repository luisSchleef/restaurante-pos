import type { FormEvent } from "react";
import { Alert, Button, Stack, Text, TextInput } from "@mantine/core";
import { LIMITES_CONTRATO } from "@mesa-pos/contracts";
import { Modal } from "../../shared/componentes";
import { numMesa } from "../../shared/lib/formato";
import type { ModalMesaEstado } from "../constantes";

export function ModalMesa({
  estado,
  siguienteNumero,
  ocupado,
  error,
  alCerrar,
  alGuardar,
}: {
  estado: ModalMesaEstado;
  siguienteNumero: number;
  ocupado: boolean;
  error: string | null;
  alCerrar: () => void;
  alGuardar: (e: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal
      abierto={estado !== null}
      titulo={
        estado === "nueva"
          ? "Agregar mesa"
          : estado
            ? `Editar Mesa ${numMesa(estado.numero)}`
            : ""
      }
      alCerrar={alCerrar}
    >
      {estado ? (
        <form onSubmit={alGuardar}>
          <Stack>
            {estado === "nueva" ? (
              <TextInput
                label="Número de mesa"
                id="mesa-num"
                name="numero"
                type="number"
                min={1}
                max={999}
                step={1}
                defaultValue={siguienteNumero}
                required
                data-autofocus
              />
            ) : null}
            <TextInput
              label="Nombre personalizado (opcional)"
              id="mesa-nombre"
              name="nombre"
              type="text"
              maxLength={LIMITES_CONTRATO.nombreMesaMax}
              defaultValue={estado === "nueva" ? "" : (estado.nombre ?? "")}
              placeholder="Ej. Terraza 1, Barra"
              data-autofocus={estado !== "nueva" || undefined}
            />
            <Text c="dimmed" size="sm">
              Si lo dejas vacío se mostrará como Mesa{" "}
              {numMesa(estado === "nueva" ? siguienteNumero : estado.numero)}.
            </Text>
            {error ? <Alert color="red">{error}</Alert> : null}
            <Button type="submit" fullWidth disabled={ocupado}>
              {ocupado
                ? "Guardando..."
                : estado === "nueva"
                  ? "Agregar mesa"
                  : "Guardar"}
            </Button>
          </Stack>
        </form>
      ) : null}
    </Modal>
  );
}
