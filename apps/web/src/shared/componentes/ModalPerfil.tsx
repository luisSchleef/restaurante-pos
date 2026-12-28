import { Button } from "@mantine/core";
import { api } from "../../api/cliente";
import { Icono } from "./Icono";
import { Modal } from "./Modal";

export function ModalPerfil({
  abierto,
  titulo,
  varianteBoton = "outline",
  alCerrar,
  alAntesDeSalir,
  alSalir,
}: {
  abierto: boolean;
  titulo: string;
  varianteBoton?: "outline" | "default";
  alCerrar: () => void;
  alAntesDeSalir?: () => void;
  alSalir: () => void;
}) {
  return (
    <Modal abierto={abierto} titulo={titulo} alCerrar={alCerrar}>
      <Button
        type="button"
        variant={varianteBoton}
        fullWidth
        leftSection={<Icono nombre="logout" />}
        onClick={async () => {
          alAntesDeSalir?.();
          await api.salir().catch(() => undefined);
          alSalir();
        }}
      >
        Cerrar sesión
      </Button>
    </Modal>
  );
}
