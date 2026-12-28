import {
  ActionIcon,
  Avatar,
  Box,
  Group,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import type { RefObject } from "react";
import type { Usuario } from "../../../api/cliente";
import { Icono } from "../../../shared/componentes";

export function EncabezadoMovil({
  h1Ref,
  esRaiz,
  esAdministracion,
  tieneSubtituloAdmin,
  titulo,
  mostrarPerfil,
  usuario,
  alVolver,
  alAbrirPerfil,
}: {
  h1Ref: RefObject<HTMLHeadingElement | null>;
  esRaiz: boolean;
  esAdministracion: boolean;
  tieneSubtituloAdmin: boolean;
  titulo: string;
  mostrarPerfil: boolean;
  usuario: Usuario;
  alVolver: () => void;
  alAbrirPerfil: () => void;
}) {
  return (
    <Box
      component="header"
      className="mesero-header"
      bg="var(--ink)"
      c="var(--cream)"
    >
      <Group gap="xs" wrap="nowrap">
        {esRaiz && !tieneSubtituloAdmin ? (
          <Box className="mesero-campana" c="var(--hot)">
            <Icono nombre="bell" />
          </Box>
        ) : (
          <ActionIcon
            variant="transparent"
            c="inherit"
            size={48}
            ml={-10}
            aria-label="Volver"
            onClick={alVolver}
          >
            <Icono nombre="back" />
          </ActionIcon>
        )}
        <Title
          ref={h1Ref}
          tabIndex={-1}
          order={1}
          flex={1}
          miw={0}
          fz={esRaiz ? "clamp(24px, 7.7vw, 32px)" : "clamp(18px, 5.6vw, 26px)"}
          lh={1.1}
          lts="-0.03em"
          lineClamp={2}
        >
          {titulo}
        </Title>
        {mostrarPerfil && (
          <UnstyledButton
            onClick={alAbrirPerfil}
            aria-label={`Perfil de ${usuario.nombre}`}
            maw={esAdministracion ? "40%" : "37%"}
            mih={48}
            style={{ flexShrink: 0 }}
          >
            <Group gap={5} wrap="nowrap">
              <Avatar
                size={32}
                radius="xl"
                variant="filled"
                color="#ffd596"
                autoContrast
              >
                {usuario.nombre[0]?.toUpperCase() ?? "M"}
              </Avatar>
              <Text fw={600} truncate size={esAdministracion ? "sm" : "md"}>
                {esAdministracion && usuario.nombre === "Administración"
                  ? "Admin"
                  : usuario.nombre}
              </Text>
              <Icono nombre="down" />
            </Group>
          </UnstyledButton>
        )}
      </Group>
    </Box>
  );
}
