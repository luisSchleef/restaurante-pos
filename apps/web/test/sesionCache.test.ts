import { describe, expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { limpiarSesionEnCache } from "../src/api/cliente";

describe("Cierre de sesión en caché de TanStack Query", () => {
  test("notifica al observador activo de auth/yo con null y limpia las demás consultas", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { staleTime: 10_000, retry: false } },
    });

    const authObs = new QueryObserver(qc, {
      queryKey: ["auth", "yo"],
      queryFn: async () => ({
        usuario: { id: "u-1", nombre: "Administración", rol: "administrador" },
      }),
    });
    const mesasObs = new QueryObserver(qc, {
      queryKey: ["mesas"],
      queryFn: async () => ({ mesas: [{ numero: 1 }] }),
    });

    const estadosAuth: unknown[] = [];
    const desuscribirAuth = authObs.subscribe((res) => {
      estadosAuth.push(res.data);
    });
    const desuscribirMesas = mesasObs.subscribe(() => {});

    try {
      await Promise.all([authObs.refetch(), mesasObs.refetch()]);
      expect(authObs.getCurrentResult().data).toEqual({
        usuario: { id: "u-1", nombre: "Administración", rol: "administrador" },
      });

      limpiarSesionEnCache(qc);

      expect(authObs.getCurrentResult().data).toBeNull();
      expect(estadosAuth[estadosAuth.length - 1]).toBeNull();
      expect(
        qc
          .getQueryCache()
          .getAll()
          .map((q) => q.queryKey[0]),
      ).toEqual(["auth"]);
    } finally {
      desuscribirAuth();
      desuscribirMesas();
    }
  });
});
