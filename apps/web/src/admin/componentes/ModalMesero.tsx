import type { FormEvent } from "react";
import { Alert, Button, Stack, TextInput } from "@mantine/core";
import { LIMITES_CONTRATO } from "@mesa-pos/contracts";
import { Modal } from "../../shared/componentes";
import type { ModalMeseroEstado } from "../constantes";

export function ModalMesero({
  estado,
  ocupado,
  error,
  alCerrar,
  alGuardar,
}: {
  estado: ModalMeseroEstado;
  ocupado: boolean;
  error: string | null;
  alCerrar: () => void;
  alGuardar: (e: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal
      abierto={estado !== null}
      titulo={
        estado === "nuevo"
          ? "Nuevo mesero"
          : estado?.modo === "nombre"
            ? `Editar nombre de ${estado.mesero.nombre}`
            : estado
              ? `Cambiar PIN de ${estado.mesero.nombre}`
              : ""
      }
      alCerrar={alCerrar}
    >
      {estado ? (
        <form onSubmit={alGuardar}>
          <Stack>
            {estado === "nuevo" || estado.modo === "nombre" ? (
              <TextInput
                label="Nombre"
                id="mesero-nombre"
                name="nombre"
                type="text"
                maxLength={LIMITES_CONTRATO.nombreMeseroMax}
                defaultValue={estado === "nuevo" ? "" : estado.mesero.nombre}
                required
                data-autofocus
              />
            ) : null}
            {estado === "nuevo" || estado.modo === "pin" ? (
              <TextInput
                label="PIN individual (4 dígitos)"
                id="mesero-pin"
                name="pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                pattern={`[0-9]{${LIMITES_CONTRATO.pinLongitud}}`}
                minLength={LIMITES_CONTRATO.pinLongitud}
                maxLength={LIMITES_CONTRATO.pinLongitud}
                placeholder="Ej. 4829"
                required
                data-autofocus={estado !== "nuevo" || undefined}
              />
            ) : null}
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
