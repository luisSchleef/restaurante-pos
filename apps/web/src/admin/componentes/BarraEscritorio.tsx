import type { ReactNode } from "react";
import {
  Alert,
  AppShell,
  Avatar,
  Box,
  Burger,
  Button,
  Drawer,
  Group,
  Stack,
  Text,
  ThemeIcon,
  UnstyledButton,
} from "@mantine/core";
import type { Usuario } from "../../api/cliente";
import { Icono } from "../../shared/componentes";
import { SECCIONES, type Seccion } from "../constantes";

export function BarraEscritorio({
  nombreRestaurante,
  usuario,
  enLinea,
  estadoConexion,
  seccion,
  menuAbierto,
  alAbrirMenu,
  alCerrarMenu,
  alSeleccionarSeccion,
  alAbrirPerfil,
  children,
}: {
  nombreRestaurante: string;
  usuario: Usuario;
  enLinea: boolean;
  estadoConexion: string;
  seccion: Seccion;
  menuAbierto: boolean;
  alAbrirMenu: () => void;
  alCerrarMenu: () => void;
  alSeleccionarSeccion: (s: Seccion) => void;
  alAbrirPerfil: () => void;
  children: ReactNode;
}) {
  const navegacion = SECCIONES.map((s) => (
    <Button
      key={s.id}
      size="sm"
      px="sm"
      justify="start"
      variant={seccion === s.id ? "white" : "transparent"}
      color={seccion === s.id ? "navy" : "white"}
      aria-current={seccion === s.id ? "page" : undefined}
      leftSection={<Icono nombre={s.icono} />}
      onClick={() => alSeleccionarSeccion(s.id)}
    >
      {s.etiqueta}
    </Button>
  ));

  return (
    <AppShell header={{ height: 76 }} padding={{ base: "sm", sm: "lg" }}>
      <AppShell.Header bg="navy.6" c="white" withBorder={false}>
        <Group
          h="100%"
          px={{ base: "md", lg: "xl" }}
          wrap="nowrap"
          justify="space-between"
        >
          <Burger
            color="white"
            hiddenFrom="lg"
            opened={menuAbierto}
            onClick={alAbrirMenu}
            aria-label="Abrir menú"
            style={{ minWidth: 48, minHeight: 48 }}
          />
          <Group gap="xs" wrap="nowrap" miw={0}>
            <ThemeIcon color="var(--hot)" c="var(--ink)" size={38}>
              <Icono nombre="bell" />
            </ThemeIcon>
            <Text fw={700} fz="xl" truncate>
              {nombreRestaurante}
            </Text>
          </Group>
          <Group
            component="nav"
            aria-label="Panel administrativo"
            visibleFrom="lg"
            wrap="nowrap"
            gap={4}
          >
            {navegacion}
          </Group>
          <UnstyledButton
            aria-label={usuario.nombre}
            mih={48}
            onClick={alAbrirPerfil}
          >
            <Group gap="xs" wrap="nowrap">
              <Avatar variant="filled" color="#ffd596" autoContrast radius="xl">
                {usuario.nombre[0]?.toUpperCase() ?? "A"}
              </Avatar>
              <Box visibleFrom="sm" maw={155}>
                <Text size="sm" fw={600} truncate>
                  {usuario.nombre}
                </Text>
                <Text size="xs" c={enLinea ? "var(--mint)" : "orange.3"}>
                  {estadoConexion}
                </Text>
              </Box>
              <Icono nombre="down" />
            </Group>
          </UnstyledButton>
        </Group>
      </AppShell.Header>
      <Drawer
        opened={menuAbierto}
        onClose={alCerrarMenu}
        size="xs"
        title="Administración"
        closeButtonProps={{ "aria-label": "Cerrar menú", c: "white", size: 48 }}
        styles={{
          content: { background: "var(--ink)", color: "white" },
          header: { background: "var(--ink)" },
        }}
      >
        <Stack component="nav" aria-label="Panel administrativo" gap="xs">
          {navegacion}
        </Stack>
      </Drawer>
      <AppShell.Main>
        {!enLinea && (
          <Alert
            color="orange"
            mb="md"
            role="status"
            styles={{ message: { color: "var(--ink)" } }}
          >
            {estadoConexion} · Los datos pueden estar desactualizados.
          </Alert>
        )}
        {children}
      </AppShell.Main>
    </AppShell>
  );
}
