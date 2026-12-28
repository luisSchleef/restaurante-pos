import {
  Badge,
  Box,
  Group,
  SimpleGrid,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { Icono } from "../../../shared/componentes";
import type {
  PantallaHistorial,
  TabHistorial,
} from "../../../shared/lib/historialMovil";

export function BarraInferiorMovil({
  pantalla,
  esAdministracion,
  cantidadPendientes,
  cantidadPorCobrar,
  alSeleccionarTab,
}: {
  pantalla: PantallaHistorial;
  esAdministracion: boolean;
  cantidadPendientes: number;
  cantidadPorCobrar: number;
  alSeleccionarTab: (tab: TabHistorial) => void;
}) {
  const enGestion = pantalla === "mas";
  const navegacion = [
    { id: "home", nombre: "Mesas", icono: "grid" },
    {
      id: "pending",
      nombre: "Pendientes",
      icono: "bell",
      cantidad: cantidadPendientes,
    },
    {
      id: "cobrar",
      nombre: "Por cobrar",
      icono: "receipt",
      cantidad: cantidadPorCobrar,
    },
  ] as const;

  return (
    <Box
      component="nav"
      className="mesero-pie"
      bg="var(--ink)"
      aria-label={
        esAdministracion ? "Navegación de administración" : "Navegación mesero"
      }
    >
      <SimpleGrid
        className={esAdministracion ? "admin-tabs-movil" : undefined}
        cols={esAdministracion ? 4 : 3}
        spacing={esAdministracion ? 2 : 6}
      >
        {navegacion.map((tab) => (
          <UnstyledButton
            key={tab.id}
            className="mesero-tab"
            aria-current={pantalla === tab.id ? "page" : undefined}
            onClick={() => alSeleccionarTab(tab.id)}
          >
            <Stack align="center" gap={4}>
              <Group justify="center" gap={5} wrap="nowrap">
                <Icono nombre={tab.icono} />
                {"cantidad" in tab && (
                  <Badge
                    size="md"
                    bg={tab.id === "pending" ? "var(--hot)" : "var(--mint)"}
                    c="var(--ink)"
                    px={6}
                  >
                    {tab.cantidad}
                  </Badge>
                )}
              </Group>
              <Text size={esAdministracion ? "xs" : "sm"} fw={700}>
                {tab.nombre}
              </Text>
            </Stack>
          </UnstyledButton>
        ))}
        {esAdministracion && (
          <UnstyledButton
            className="mesero-tab"
            aria-current={enGestion ? "page" : undefined}
            onClick={() => alSeleccionarTab("mas")}
          >
            <Stack align="center" gap={4}>
              <Icono nombre="settings" />
              <Text size="xs" fw={700}>
                Más
              </Text>
            </Stack>
          </UnstyledButton>
        )}
      </SimpleGrid>
    </Box>
  );
}
