import { Box, Button, Stack, ThemeIcon } from "@mantine/core";
import { Icono } from "../../shared/componentes";
import { SECCIONES, type Seccion } from "../constantes";

export function MenuGestionMovil({
  alSeleccionar,
}: {
  alSeleccionar: (seccion: Seccion) => void;
}) {
  return (
    <Stack component="nav" aria-label="Gestión del restaurante" gap="sm">
      {SECCIONES.filter((s) => s.id !== "salon").map((s) => (
        <Button
          key={s.id}
          data-seccion-id={s.id}
          variant="default"
          h={62}
          justify="space-between"
          leftSection={
            <ThemeIcon variant="light" size={36}>
              <Icono nombre={s.icono} />
            </ThemeIcon>
          }
          rightSection={
            <Box c="dimmed" style={{ transform: "rotate(-90deg)" }}>
              <Icono nombre="down" />
            </Box>
          }
          styles={{ label: { flex: 1 } }}
          onClick={() => alSeleccionar(s.id)}
        >
          {s.etiqueta}
        </Button>
      ))}
    </Stack>
  );
}
