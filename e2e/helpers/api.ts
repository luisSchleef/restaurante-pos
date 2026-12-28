import { randomUUID } from "node:crypto";
import {
  request as playwrightRequest,
  type APIRequestContext,
} from "@playwright/test";

export const E2E_ADMIN_USER = process.env.E2E_ADMIN_USER || "admin";
export const E2E_ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "admin1234";
export const E2E_MESERO_PIN = process.env.E2E_MESERO_PIN || "1111";
export const E2E_IMPRESORA_TOKEN =
  process.env.E2E_IMPRESORA_TOKEN || "e2e-impresora-token";

type MesaAdmin = {
  id: string;
  numero: number;
  nombre: string | null;
  activa: boolean;
  tieneCuentaAbierta: boolean;
};

type Producto = {
  id: string;
  nombre: string;
  precio: number;
  activo: boolean;
};

type ComandaPendiente = {
  id: string;
  pedidoId: string;
  esCopia: boolean;
  tipo: "pedido" | "anulacion_parcial" | "anulacion_total";
};

export async function crearClienteAdmin(
  baseURL: string,
): Promise<APIRequestContext> {
  const ctx = await playwrightRequest.newContext({ baseURL });
  const res = await ctx.post("/api/auth/admin", {
    data: { usuario: E2E_ADMIN_USER, clave: E2E_ADMIN_PASSWORD },
  });
  if (!res.ok()) {
    await ctx.dispose();
    throw new Error(`No se pudo autenticar admin: ${res.status()}`);
  }
  return ctx;
}

export async function crearClienteMesero(
  baseURL: string,
  pin = E2E_MESERO_PIN,
): Promise<APIRequestContext> {
  const ctx = await playwrightRequest.newContext({ baseURL });
  const res = await ctx.post("/api/auth/pin", { data: { pin } });
  if (!res.ok()) {
    await ctx.dispose();
    throw new Error(`No se pudo autenticar mesero: ${res.status()}`);
  }
  return ctx;
}

export async function crearMesaAislada(
  adminApi: APIRequestContext,
  nombre: string,
): Promise<MesaAdmin> {
  const resListar = await adminApi.get("/api/admin/mesas");
  if (!resListar.ok()) {
    throw new Error(`No se pudieron listar mesas: ${resListar.status()}`);
  }
  const { mesas } = (await resListar.json()) as { mesas: MesaAdmin[] };
  const siguiente = mesas.reduce((max, m) => Math.max(max, m.numero), 10) + 1;

  const resCrear = await adminApi.post("/api/admin/mesas", {
    data: { numero: siguiente, nombre },
  });
  if (!resCrear.ok()) {
    throw new Error(
      `No se pudo crear mesa ${siguiente}: ${resCrear.status()} ${await resCrear.text()}`,
    );
  }
  const { mesa } = (await resCrear.json()) as { mesa: MesaAdmin };
  return mesa;
}

export async function listarProductosApi(
  api: APIRequestContext,
): Promise<Producto[]> {
  const res = await api.get("/api/productos");
  if (!res.ok()) {
    throw new Error(`No se pudieron listar productos: ${res.status()}`);
  }
  const { productos } = (await res.json()) as { productos: Producto[] };
  return productos;
}

export async function enviarPedidoApi(
  api: APIRequestContext,
  mesaId: string,
  lineas: { productoId: string; cantidad: number; nota?: string }[],
): Promise<{ pedidoId: string; cuentaId: string }> {
  const res = await api.post(`/api/mesas/${mesaId}/pedidos`, {
    data: {
      clave: randomUUID(),
      cuentaId: null,
      version: 0,
      lineas: lineas.map((l) => ({
        productoId: l.productoId,
        cantidad: l.cantidad,
        ...(l.nota ? { nota: l.nota } : {}),
      })),
    },
  });
  if (!res.ok()) {
    throw new Error(
      `No se pudo enviar pedido: ${res.status()} ${await res.text()}`,
    );
  }
  const data = (await res.json()) as {
    pedidoId: string;
    cuentaId: string;
  };
  return { pedidoId: data.pedidoId, cuentaId: data.cuentaId };
}

export async function drenarComandasPendientes(
  api: APIRequestContext,
  opciones?: { mantenerPedidoId?: string },
): Promise<ComandaPendiente | null> {
  let encontrada: ComandaPendiente | null = null;
  for (let i = 0; i < 30; i += 1) {
    const res = await api.post("/api/impresion/siguiente", {
      headers: {
        authorization: `Bearer ${E2E_IMPRESORA_TOKEN}`,
        "x-mesa-anulaciones": "1",
      },
      data: { leaseSegundos: 60 },
    });
    if (!res.ok()) {
      throw new Error(
        `No se pudo reservar comanda: ${res.status()} ${await res.text()}`,
      );
    }
    const { comanda } = (await res.json()) as {
      comanda: ComandaPendiente | null;
    };
    if (!comanda) break;
    if (
      opciones?.mantenerPedidoId &&
      comanda.pedidoId === opciones.mantenerPedidoId
    ) {
      encontrada = comanda;
      break;
    }
    await reportarComandaApi(api, comanda.id, "impresa");
  }
  return encontrada;
}

export async function crearMeseroAislado(
  adminApi: APIRequestContext,
  nombre: string,
  pin: string,
): Promise<{ id: string; nombre: string }> {
  const res = await adminApi.post("/api/admin/meseros", {
    data: { nombre, pin },
  });
  if (!res.ok()) {
    throw new Error(
      `No se pudo crear mesero ${nombre}: ${res.status()} ${await res.text()}`,
    );
  }
  const { mesero } = (await res.json()) as {
    mesero: { id: string; nombre: string };
  };
  return mesero;
}

export async function desactivarMeseroApi(
  adminApi: APIRequestContext,
  meseroId: string,
): Promise<void> {
  const res = await adminApi.patch(`/api/admin/meseros/${meseroId}`, {
    data: { activo: false },
  });
  if (!res.ok()) {
    throw new Error(
      `No se pudo desactivar mesero ${meseroId}: ${res.status()} ${await res.text()}`,
    );
  }
}

export async function reportarComandaApi(
  api: APIRequestContext,
  comandaId: string,
  resultado: "impresa" | "fallo" | "incierta",
  error?: string,
): Promise<void> {
  const res = await api.post(`/api/impresion/${comandaId}/resultado`, {
    headers: { authorization: `Bearer ${E2E_IMPRESORA_TOKEN}` },
    data: error ? { resultado, error } : { resultado },
  });
  if (!res.ok()) {
    throw new Error(
      `No se pudo reportar comanda ${comandaId}: ${res.status()} ${await res.text()}`,
    );
  }
}
