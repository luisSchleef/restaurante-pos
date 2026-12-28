import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Button, Center, Loader, Stack, Text } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  ErrorApi,
  limpiarSesionEnCache,
  useNombreRestaurante,
  type Usuario,
} from "./api/cliente";
import { Acceso } from "./shared/componentes/Acceso";
import { Icono } from "./shared/componentes/Icono";

const AppAdmin = lazy(() =>
  import("./features/admin/AppAdmin").then((m) => ({ default: m.AppAdmin })),
);
const LoginAdmin = lazy(() =>
  import("./features/admin/LoginAdmin").then((m) => ({
    default: m.LoginAdmin,
  })),
);
const AppMesero = lazy(() =>
  import("./features/mesero/AppMesero").then((m) => ({ default: m.AppMesero })),
);
const LoginMesero = lazy(() =>
  import("./features/mesero/LoginMesero").then((m) => ({
    default: m.LoginMesero,
  })),
);

type Ruta = "inicio" | "mesero" | "admin";

function leerRuta(): Ruta {
  const p = window.location.pathname;
  if (p.startsWith("/admin")) return "admin";
  if (p.startsWith("/mesero")) return "mesero";
  return "inicio";
}

function PantallaCarga({ nombre }: { nombre: string }) {
  return (
    <Center component="main" mih="100dvh" p="md">
      <Stack align="center" gap="sm" role="status">
        <Loader size="sm" color="navy" />
        <Text c="dimmed" size="sm">
          Cargando {nombre}...
        </Text>
      </Stack>
    </Center>
  );
}

class LimiteError extends Component<
  { children: ReactNode },
  { fallo: boolean }
> {
  state = { fallo: false };

  static getDerivedStateFromError() {
    return { fallo: true };
  }

  render() {
    if (!this.state.fallo) return this.props.children;
    return (
      <Acceso
        titulo="Ocurrió un problema en la pantalla"
        subtitulo="Recarga la página para volver a cargar el sistema."
        icono="bell"
      >
        <Button fullWidth onClick={() => window.location.reload()}>
          Recargar
        </Button>
      </Acceso>
    );
  }
}

export function App() {
  const qc = useQueryClient();
  const [ruta, setRuta] = useState<Ruta>(leerRuta);
  const nombreRestaurante = useNombreRestaurante();

  useEffect(() => {
    document.title = nombreRestaurante;
  }, [nombreRestaurante]);

  useEffect(() => {
    const onPop = () => setRuta(leerRuta());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function navegar(destino: Ruta, reemplazar = false) {
    const path = destino === "inicio" ? "/" : `/${destino}`;
    if (window.location.pathname !== path) {
      if (reemplazar) {
        window.history.replaceState(null, "", path);
      } else {
        window.history.pushState(null, "", path);
      }
    }
    setRuta(destino);
  }

  const sesionQ = useQuery({
    queryKey: ["auth", "yo"],
    queryFn: async () => {
      try {
        return await api.yo();
      } catch (err) {
        if (err instanceof ErrorApi && err.status === 401) return null;
        throw err;
      }
    },
    retry: false,
  });

  const usuario = sesionQ.data?.usuario ?? null;

  useEffect(() => {
    if (ruta === "mesero" && usuario?.rol === "administrador") {
      window.history.replaceState(null, "", "/admin");
      setRuta("admin");
    }
  }, [ruta, usuario?.rol]);

  function alIngresar(u: Usuario) {
    qc.setQueryData(["auth", "yo"], { usuario: u });
  }

  function alSalir() {
    limpiarSesionEnCache(qc);
  }

  if (sesionQ.isLoading) {
    return <PantallaCarga nombre={nombreRestaurante} />;
  }

  if (ruta === "inicio") {
    return (
      <Acceso
        titulo={nombreRestaurante}
        subtitulo="Elige la pantalla para continuar."
        icono="bell"
      >
        <Stack gap="sm">
          <Button
            fullWidth
            leftSection={<Icono nombre="grid" />}
            onClick={() => navegar("mesero")}
          >
            Atención de mesero (PIN)
          </Button>
          <Button
            fullWidth
            variant="outline"
            leftSection={<Icono nombre="receipt" />}
            onClick={() => navegar("admin")}
          >
            Panel administrativo
          </Button>
        </Stack>
      </Acceso>
    );
  }

  if (ruta === "mesero" && usuario?.rol !== "administrador") {
    return (
      <LimiteError>
        <Suspense fallback={<PantallaCarga nombre={nombreRestaurante} />}>
          {!usuario ? (
            <LoginMesero
              alIngresar={alIngresar}
              irAAdmin={() => navegar("admin", true)}
            />
          ) : (
            <AppMesero usuario={usuario} alSalir={alSalir} />
          )}
        </Suspense>
      </LimiteError>
    );
  }

  return (
    <LimiteError>
      <Suspense fallback={<PantallaCarga nombre={nombreRestaurante} />}>
        {usuario?.rol !== "administrador" ? (
          <LoginAdmin
            alIngresar={alIngresar}
            irAMesero={() => navegar("mesero", true)}
          />
        ) : (
          <AppAdmin usuario={usuario} alSalir={alSalir} />
        )}
      </Suspense>
    </LimiteError>
  );
}
