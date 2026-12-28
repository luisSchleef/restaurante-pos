import "@mantine/core/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { App } from "./App";
import { ErrorApi, limpiarSesionEnCache } from "./api/cliente";
import { MantineProvider } from "@mantine/core";
import { theme, variables } from "./theme";
import "./styles/global.css";

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err) => {
      if (err instanceof ErrorApi && err.status === 401) {
        limpiarSesionEnCache(queryClient);
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      retry: (intentos, err) => {
        if (
          err instanceof ErrorApi &&
          (err.status === 401 || err.status === 403)
        ) {
          return false;
        }
        return intentos < 1;
      },
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MantineProvider
        theme={theme}
        cssVariablesResolver={variables}
        forceColorScheme="light"
      >
        <App />
      </MantineProvider>
    </QueryClientProvider>
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Registro opcional; la app sigue operando sin Service Worker.
    });
  });
}
