import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  LIMITES_CONTRATO,
  type SolicitudCambiarClaveAdmin,
} from "@mesa-pos/contracts";
import { ErrorApi } from "../../api/cliente";
import { AnimatedContent } from "../../shared/componentes";
import { SeccionImpresion } from "./SeccionImpresion";

export function validarFormularioClaveAdmin(
  claveActual: string,
  claveNueva: string,
  claveConfirmacion: string,
): string | null {
  if (!claveActual) {
    return "Ingresa tu contraseña actual";
  }
  if (
    !claveNueva.trim() ||
    claveNueva.length < LIMITES_CONTRATO.claveAdminMin ||
    claveNueva.length > LIMITES_CONTRATO.claveAdminMax
  ) {
    return `La nueva contraseña debe tener entre ${LIMITES_CONTRATO.claveAdminMin} y ${LIMITES_CONTRATO.claveAdminMax} caracteres`;
  }
  if (claveNueva === claveActual) {
    return "La nueva contraseña debe ser distinta a la actual";
  }
  if (claveNueva !== claveConfirmacion) {
    return "La confirmación no coincide con la nueva contraseña";
  }
  return null;
}

export function SeccionConfiguracion({
  movil,
  nombreActual,
  nombreEditado,
  zonaHoraria,
  error,
  ocupado,
  alCambiarNombre,
  alGuardar,
  alCambiarClave,
  notificar,
  alSalir,
}: {
  movil: boolean;
  nombreActual: string;
  nombreEditado: string;
  zonaHoraria?: string;
  error: string | null;
  ocupado: boolean;
  alCambiarNombre: (valor: string) => void;
  alGuardar: (e: FormEvent<HTMLFormElement>) => void;
  alCambiarClave: (datos: SolicitudCambiarClaveAdmin) => Promise<void>;
  notificar: (msg: string) => void;
  alSalir: () => void;
}) {
  const [claveActual, setClaveActual] = useState("");
  const [claveNueva, setClaveNueva] = useState("");
  const [claveConfirmacion, setClaveConfirmacion] = useState("");
  const [mostrarActual, setMostrarActual] = useState(false);
  const [mostrarNueva, setMostrarNueva] = useState(false);
  const [mostrarConfirmacion, setMostrarConfirmacion] = useState(false);
  const [errorClave, setErrorClave] = useState<string | null>(null);
  const [cambiandoClave, setCambiandoClave] = useState(false);

  async function enviarCambioClave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (cambiandoClave) return;
    const errorValidacion = validarFormularioClaveAdmin(
      claveActual,
      claveNueva,
      claveConfirmacion,
    );
    if (errorValidacion) {
      setErrorClave(errorValidacion);
      return;
    }
    setCambiandoClave(true);
    setErrorClave(null);
    try {
      await alCambiarClave({ claveActual, claveNueva });
      setClaveActual("");
      setClaveNueva("");
      setClaveConfirmacion("");
    } catch (err) {
      setErrorClave(
        err instanceof ErrorApi
          ? err.message
          : "No se pudo cambiar la contraseña",
      );
    } finally {
      setCambiandoClave(false);
    }
  }

  return (
    <AnimatedContent key="configuracion" distance={6} durationMs={180}>
      <Stack component="section" maw={1240} mx="auto" gap="lg">
        {!movil && <Title order={1}>Configuración</Title>}

        <Paper p="lg" withBorder maw={600}>
          <form onSubmit={alGuardar}>
            <Stack>
              <TextInput
                label="Nombre del restaurante"
                id="cfg-nombre-restaurante"
                name="nombreRestaurante"
                type="text"
                maxLength={LIMITES_CONTRATO.nombreRestauranteMax}
                value={nombreEditado}
                onChange={(e) => alCambiarNombre(e.target.value)}
                required
              />
              <Text c="dimmed" size="sm">
                Se muestra en las pantallas de acceso, la barra superior y el
                encabezado de las comandas de cocina.
              </Text>
              {error ? <Alert color="red">{error}</Alert> : null}
              <Button
                type="submit"
                disabled={
                  ocupado ||
                  !nombreEditado.trim() ||
                  nombreEditado.trim() === nombreActual
                }
              >
                {ocupado ? "Guardando..." : "Guardar cambios"}
              </Button>
            </Stack>
          </form>
        </Paper>

        <SeccionImpresion
          zonaHoraria={zonaHoraria}
          notificar={notificar}
          alSalir={alSalir}
        />

        <Paper p="lg" withBorder maw={600}>
          <form onSubmit={(e) => void enviarCambioClave(e)} noValidate>
            <Stack>
              <Title order={2} size="h3">
                Contraseña de administración
              </Title>
              <Text c="dimmed" size="sm">
                Al cambiar la contraseña se cerrará tu sesión en este y en todos
                los demás dispositivos.
              </Text>

              <PasswordInput
                id="cfg-clave-actual"
                name="claveActual"
                label="Contraseña actual"
                autoComplete="current-password"
                value={claveActual}
                onChange={(e) => {
                  setErrorClave(null);
                  setClaveActual(e.currentTarget.value);
                }}
                visible={mostrarActual}
                onVisibilityChange={setMostrarActual}
                visibilityToggleButtonProps={{
                  "aria-label": mostrarActual
                    ? "Ocultar contraseña actual"
                    : "Mostrar contraseña actual",
                }}
                required
                withAsterisk={false}
                disabled={cambiandoClave}
              />

              <PasswordInput
                id="cfg-clave-nueva"
                name="claveNueva"
                label="Nueva contraseña"
                description={`Entre ${LIMITES_CONTRATO.claveAdminMin} y ${LIMITES_CONTRATO.claveAdminMax} caracteres.`}
                autoComplete="new-password"
                maxLength={LIMITES_CONTRATO.claveAdminMax}
                value={claveNueva}
                onChange={(e) => {
                  setErrorClave(null);
                  setClaveNueva(e.currentTarget.value);
                }}
                visible={mostrarNueva}
                onVisibilityChange={setMostrarNueva}
                visibilityToggleButtonProps={{
                  "aria-label": mostrarNueva
                    ? "Ocultar nueva contraseña"
                    : "Mostrar nueva contraseña",
                }}
                required
                withAsterisk={false}
                disabled={cambiandoClave}
              />

              <PasswordInput
                id="cfg-clave-confirmar"
                name="claveConfirmacion"
                label="Confirmar nueva contraseña"
                autoComplete="new-password"
                maxLength={LIMITES_CONTRATO.claveAdminMax}
                value={claveConfirmacion}
                onChange={(e) => {
                  setErrorClave(null);
                  setClaveConfirmacion(e.currentTarget.value);
                }}
                visible={mostrarConfirmacion}
                onVisibilityChange={setMostrarConfirmacion}
                visibilityToggleButtonProps={{
                  "aria-label": mostrarConfirmacion
                    ? "Ocultar confirmación de contraseña"
                    : "Mostrar confirmación de contraseña",
                }}
                required
                withAsterisk={false}
                disabled={cambiandoClave}
              />

              {errorClave ? (
                <Alert color="red" variant="light" role="alert">
                  {errorClave}
                </Alert>
              ) : null}

              <Button
                type="submit"
                loading={cambiandoClave}
                disabled={
                  cambiandoClave ||
                  !claveActual ||
                  !claveNueva ||
                  !claveConfirmacion
                }
              >
                {cambiandoClave
                  ? "Cambiando contraseña..."
                  : "Cambiar contraseña"}
              </Button>
            </Stack>
          </form>
        </Paper>
      </Stack>
    </AnimatedContent>
  );
}
