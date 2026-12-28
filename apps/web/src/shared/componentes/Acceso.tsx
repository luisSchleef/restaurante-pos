import type { ReactNode } from "react";
import {
  Anchor,
  Center,
  Container,
  Paper,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { Icono, type NombreIcono } from "./Icono";

export interface PropsAcceso {
  titulo: string;
  subtitulo?: string;
  icono?: NombreIcono;
  enlaceTexto?: string;
  enlaceHref?: string;
  alCambiar?: () => void;
  children: ReactNode;
}

export function Acceso({
  titulo,
  subtitulo,
  icono = "bell",
  enlaceTexto,
  enlaceHref,
  alCambiar,
  children,
}: PropsAcceso) {
  return (
    <Center component="main" mih="100dvh" px="md" py={{ base: "lg", sm: 48 }}>
      <Container size={420} w="100%" p={0}>
        <Stack gap={6} align="center">
          <ThemeIcon size={42} radius="md" variant="filled" color="navy" mb={4}>
            <Icono nombre={icono} />
          </ThemeIcon>

          <Title
            order={1}
            ta="center"
            fz={{ base: "1.5rem", sm: "1.75rem" }}
            fw={700}
            lh={1.2}
            style={{ letterSpacing: "-0.02em", textWrap: "balance" }}
          >
            {titulo}
          </Title>

          {subtitulo ? (
            <Text c="dimmed" size="sm" ta="center" maw={340}>
              {subtitulo}
            </Text>
          ) : null}
        </Stack>

        <Paper
          withBorder
          shadow="sm"
          bg="white"
          p={{ base: "lg", sm: 28 }}
          mt="lg"
          radius="md"
        >
          {children}
        </Paper>

        {enlaceTexto && enlaceHref && alCambiar ? (
          <Text ta="center" size="sm" mt="md">
            <Anchor
              href={enlaceHref}
              size="sm"
              fw={600}
              c="navy"
              onClick={(e) => {
                e.preventDefault();
                alCambiar();
              }}
            >
              {enlaceTexto}
            </Anchor>
          </Text>
        ) : null}
      </Container>
    </Center>
  );
}
