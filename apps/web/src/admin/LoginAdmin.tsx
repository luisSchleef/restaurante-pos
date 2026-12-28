import { useState, type FormEvent } from "react";
import { Alert, Button, PasswordInput, Stack, TextInput } from "@mantine/core";
import {
  api,
  ErrorApi,
  useNombreRestaurante,
  type Usuario,
} from "../api/cliente";
import { Acceso } from "../shared/componentes/Acceso";

export function LoginAdmin({
  alIngresar,
  irAMesero,
}: {
  alIngresar: (usuario: Usuario) => void;
  irAMesero: () => void;
}) {
  const nombreRestaurante = useNombreRestaurante();
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [mostrarClave, setMostrarClave] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!usuario.trim() || !clave || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const res = await api.loginAdmin(usuario.trim(), clave);
      alIngresar(res.usuario);
    } catch (err) {
      setError(
        err instanceof ErrorApi ? err.message : "No se pudo iniciar sesión",
      );
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Acceso
      titulo={nombreRestaurante}
      subtitulo="Acceso al panel administrativo."
      icono="bell"
      enlaceTexto="Ir a vista de mesero (PIN)"
      enlaceHref="/mesero"
      alCambiar={irAMesero}
    >
      <form onSubmit={enviar}>
        <Stack gap="md">
          <TextInput
            id="admin-usuario"
            name="usuario"
            label="Usuario"
            placeholder="Tu usuario"
            autoComplete="username"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={usuario}
            onChange={(e) => {
              setError(null);
              setUsuario(e.currentTarget.value);
            }}
            required
            withAsterisk={false}
            autoFocus
            disabled={enviando}
          />

          <PasswordInput
            id="admin-clave"
            name="clave"
            label="Contraseña"
            placeholder="Tu contraseña"
            autoComplete="current-password"
            value={clave}
            onChange={(e) => {
              setError(null);
              setClave(e.currentTarget.value);
            }}
            visible={mostrarClave}
            onVisibilityChange={setMostrarClave}
            visibilityToggleButtonProps={{
              "aria-label": mostrarClave
                ? "Ocultar contraseña"
                : "Mostrar contraseña",
            }}
            required
            withAsterisk={false}
            disabled={enviando}
          />

          {error ? (
            <Alert color="red" variant="light" role="alert" radius="md" py="xs">
              {error}
            </Alert>
          ) : null}

          <Button type="submit" fullWidth loading={enviando} mt="xs">
            {enviando ? "Ingresando..." : "Ingresar"}
          </Button>
        </Stack>
      </form>
    </Acceso>
  );
}
