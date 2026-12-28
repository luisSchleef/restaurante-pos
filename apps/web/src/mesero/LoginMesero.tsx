import { useState } from "react";
import { Alert, Button, PinInput, SimpleGrid, Stack } from "@mantine/core";
import { LIMITES_CONTRATO } from "@mesa-pos/contracts";
import {
  api,
  ErrorApi,
  useNombreRestaurante,
  type Usuario,
} from "../api/cliente";
import { Acceso } from "../shared/componentes/Acceso";

const DIGITOS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
const LARGO_PIN = LIMITES_CONTRATO.pinLongitud;

export function LoginMesero({
  alIngresar,
  irAAdmin,
}: {
  alIngresar: (usuario: Usuario) => void;
  irAAdmin: () => void;
}) {
  const nombreRestaurante = useNombreRestaurante();
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(valor: string) {
    if (valor.length !== LARGO_PIN || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const { usuario } = await api.loginPin(valor);
      alIngresar(usuario);
    } catch (err) {
      setPin("");
      setError(
        err instanceof ErrorApi ? err.message : "No se pudo iniciar sesión",
      );
    } finally {
      setEnviando(false);
    }
  }

  function agregar(d: string) {
    if (pin.length >= LARGO_PIN || enviando) return;
    setError(null);
    const sig = pin + d;
    setPin(sig);
    if (sig.length === LARGO_PIN) void enviar(sig);
  }

  return (
    <Acceso
      titulo={nombreRestaurante}
      subtitulo="Ingresa tu PIN personal de 4 dígitos."
      icono="bell"
      enlaceTexto="Ir al panel administrativo"
      enlaceHref="/admin"
      alCambiar={irAAdmin}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void enviar(pin);
        }}
      >
        <Stack gap="md">
          <PinInput
            id="pin-input"
            name="pin"
            ariaLabel="PIN"
            mask
            type="number"
            size="lg"
            gap="xs"
            mx="auto"
            oneTimeCode={false}
            length={LARGO_PIN}
            value={pin}
            disabled={enviando}
            getInputProps={(indice) => ({
              "aria-label": `Dígito ${indice + 1} del PIN`,
              autoComplete: "current-password",
            })}
            onChange={(valor) => {
              setError(null);
              setPin(valor);
            }}
          />

          {error ? (
            <Alert color="red" variant="light" role="alert" radius="md" py="xs">
              {error}
            </Alert>
          ) : null}

          <SimpleGrid
            cols={3}
            spacing="xs"
            role="group"
            aria-label="Teclado numérico"
          >
            {DIGITOS.map((d) => (
              <Button
                key={d}
                type="button"
                variant="default"
                px={4}
                h={52}
                fz="lg"
                fw={700}
                onClick={() => agregar(d)}
                disabled={enviando || pin.length >= LARGO_PIN}
              >
                {d}
              </Button>
            ))}

            <Button
              type="button"
              variant="light"
              color="gray"
              px={4}
              h={52}
              fw={600}
              onClick={() => {
                setError(null);
                setPin((p) => p.slice(0, -1));
              }}
              disabled={!pin || enviando}
            >
              Borrar
            </Button>

            <Button
              type="button"
              variant="default"
              px={4}
              h={52}
              fz="lg"
              fw={700}
              onClick={() => agregar("0")}
              disabled={enviando || pin.length >= LARGO_PIN}
            >
              0
            </Button>

            <Button
              type="submit"
              px={4}
              h={52}
              fw={700}
              loading={enviando}
              disabled={pin.length !== LARGO_PIN || enviando}
            >
              {enviando ? "..." : "Entrar"}
            </Button>
          </SimpleGrid>
        </Stack>
      </form>
    </Acceso>
  );
}
