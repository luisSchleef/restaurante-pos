import { Modal as MantineModal } from "@mantine/core";
import type { ReactNode } from "react";

export function Modal({
  abierto,
  titulo,
  alCerrar,
  children,
}: {
  abierto: boolean;
  titulo: string;
  alCerrar: () => void;
  children: ReactNode;
}) {
  return (
    <MantineModal opened={abierto} title={titulo} onClose={alCerrar}>
      {children}
    </MantineModal>
  );
}
