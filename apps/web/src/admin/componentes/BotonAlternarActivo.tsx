import { Button } from "@mantine/core";
import { Icono } from "../../shared/componentes";

export function BotonAlternarActivo({
  activo,
  onClick,
}: {
  activo: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      color={activo ? "red.9" : "teal.9"}
      size="sm"
      miw={148}
      leftSection={<Icono nombre={activo ? "ban" : "check"} />}
      onClick={onClick}
    >
      {activo ? "Desactivar" : "Activar"}
    </Button>
  );
}
