import { expect, test } from "@playwright/test";
import {
  crearClienteAdmin,
  crearClienteMesero,
  crearMesaAislada,
  crearMeseroAislado,
  desactivarMeseroApi,
  drenarComandasPendientes,
  enviarPedidoApi,
  listarProductosApi,
  reportarComandaApi,
} from "./helpers/api";
import { ingresarComoAdmin, ingresarComoMesero } from "./helpers/ui";

test.describe("Mesa POS E2E", () => {
  test("enviar, entregar y cobrar un pedido completo", async ({
    page,
    baseURL,
  }) => {
    const adminApi = await crearClienteAdmin(baseURL!);
    try {
      const mesa = await crearMesaAislada(adminApi, "E2E Flujo");

      await page.setViewportSize({ width: 390, height: 844 });
      await ingresarComoMesero(page);

      await page
        .getByRole("button", { name: new RegExp(mesa.nombre!) })
        .click();
      await page
        .getByRole("button", { name: "Agregar Pollo con papas" })
        .click();
      await page
        .getByRole("button", { name: "Agregar Pollo con papas" })
        .click();
      await page.getByRole("button", { name: "Agregar Bebida 350 ml" }).click();

      await page.getByRole("button", { name: /Revisar pedido/i }).click();
      await page
        .getByLabel("Nota para Pollo con papas")
        .fill("Sin sal por favor");
      await page.getByRole("button", { name: /Enviar a cocina/i }).click();

      // En móvil, enviar la ronda vuelve al salón con la mesa "Por entregar"
      const botonMesa = page.getByRole("button", {
        name: new RegExp(`${mesa.nombre!}.*Por entregar`),
      });
      await expect(botonMesa).toBeVisible();
      await botonMesa.click();

      await expect(page.getByText("Pedido #1")).toBeVisible();
      await expect(page.getByText("2 × Pollo con papas")).toBeVisible();
      await expect(page.getByText("Sin sal por favor")).toBeVisible();

      await page.getByRole("button", { name: "Marcar entregado" }).click();
      await expect(page.getByText("Entregado", { exact: true })).toBeVisible();

      await page.getByRole("button", { name: /^Cobrar/ }).click();
      await page.getByRole("radio", { name: "Efectivo" }).click();
      await page
        .getByRole("button", { name: /Confirmar pago \$13\.500/ })
        .click();

      await expect(page.getByText(/\$13\.500 · Efectivo/)).toBeVisible();

      const resMesas = await adminApi.get("/api/mesas");
      const { mesas } = (await resMesas.json()) as {
        mesas: { mesaId: string; estado: string }[];
      };
      const mesaFinal = mesas.find((m) => m.mesaId === mesa.id);
      expect(mesaFinal?.estado).toBe("libre");
    } finally {
      await adminApi.dispose();
    }
  });

  test("anular parcialmente unidades de un pedido pendiente", async ({
    page,
    baseURL,
  }) => {
    const adminApi = await crearClienteAdmin(baseURL!);
    const meseroApi = await crearClienteMesero(baseURL!);
    try {
      const mesa = await crearMesaAislada(adminApi, "E2E Parcial");
      const productos = await listarProductosApi(meseroApi);
      const pollo = productos.find((p) => p.nombre === "Pollo con papas")!;
      const bebida = productos.find((p) => p.nombre === "Bebida 350 ml")!;

      await enviarPedidoApi(meseroApi, mesa.id, [
        { productoId: pollo.id, cantidad: 2, nota: "Bien dorado" },
        { productoId: bebida.id, cantidad: 1 },
      ]);

      await page.setViewportSize({ width: 390, height: 844 });
      await ingresarComoMesero(page);

      await page
        .getByRole("button", { name: new RegExp(mesa.nombre!) })
        .click();
      await expect(page.getByText("2 × Pollo con papas")).toBeVisible();

      await page.getByRole("button", { name: "Anular", exact: true }).click();
      const dialogo = page.getByRole("dialog");
      await expect(dialogo).toBeVisible();

      await dialogo
        .getByRole("button", {
          name: "Anular una unidad más de Pollo con papas, Bien dorado",
        })
        .click();

      await expect(dialogo.getByText("1/2")).toBeVisible();
      await expect(dialogo.getByText("$6.000", { exact: true })).toBeVisible();
      await expect(dialogo.getByText("$7.500", { exact: true })).toBeVisible();

      await dialogo.getByRole("button", { name: "Anular 1 unidad" }).click();

      await expect(dialogo).toBeHidden();
      await expect(page.getByText("1 × Pollo con papas")).toBeVisible();
      await expect(page.getByText("1 × Bebida 350 ml")).toBeVisible();
      await expect(page.getByText("$7.500").first()).toBeVisible();
    } finally {
      await meseroApi.dispose();
      await adminApi.dispose();
    }
  });

  test("impresión incierta permite emitir copia autorizada desde administración", async ({
    page,
    baseURL,
  }) => {
    const adminApi = await crearClienteAdmin(baseURL!);
    const meseroApi = await crearClienteMesero(baseURL!);
    try {
      const mesa = await crearMesaAislada(adminApi, "E2E Copia");
      const productos = await listarProductosApi(meseroApi);
      const lomo = productos.find((p) => p.nombre === "Lomo saltado")!;

      const { pedidoId } = await enviarPedidoApi(meseroApi, mesa.id, [
        { productoId: lomo.id, cantidad: 1 },
      ]);

      const comandaOriginal = await drenarComandasPendientes(adminApi, {
        mantenerPedidoId: pedidoId,
      });
      expect(comandaOriginal).not.toBeNull();
      await reportarComandaApi(
        adminApi,
        comandaOriginal!.id,
        "incierta",
        "Corte de red al imprimir",
      );

      await page.setViewportSize({ width: 1280, height: 800 });
      await ingresarComoAdmin(page);

      await page
        .getByRole("button", { name: new RegExp(mesa.nombre!) })
        .click();
      await expect(page.getByText("Verificar con cocina")).toBeVisible();
      await expect(page.getByText("Corte de red al imprimir")).toBeVisible();

      await page.getByRole("button", { name: "Emitir copia" }).click();
      const dialogo = page.getByRole("dialog");
      await expect(dialogo.getByText(/Emitir copia · Pedido #1/)).toBeVisible();
      await dialogo.getByRole("button", { name: "Confirmar copia" }).click();

      await expect(page.getByText(/Copia de pedido #1 en cola/)).toBeVisible();
      await expect(page.getByText("Impresión pendiente")).toBeVisible();

      const comandaCopia = await drenarComandasPendientes(adminApi, {
        mantenerPedidoId: pedidoId,
      });
      expect(comandaCopia).not.toBeNull();
      expect(comandaCopia!.esCopia).toBe(true);
      await reportarComandaApi(adminApi, comandaCopia!.id, "impresa");
    } finally {
      await meseroApi.dispose();
      await adminApi.dispose();
    }
  });

  test("conserva borrador al alternar entre escritorio, móvil y secciones", async ({
    page,
    baseURL,
  }) => {
    const adminApi = await crearClienteAdmin(baseURL!);
    try {
      const mesa = await crearMesaAislada(adminApi, "E2E Borrador");

      await page.setViewportSize({ width: 1280, height: 800 });
      await ingresarComoAdmin(page);

      await page
        .getByRole("button", { name: new RegExp(mesa.nombre!) })
        .click();
      await page
        .getByRole("button", { name: "Agregar Empanada de pino" })
        .click();
      await page
        .getByRole("button", { name: "Agregar Empanada de pino" })
        .click();
      await page.getByRole("button", { name: "Revisar pedido" }).click();
      await page
        .getByLabel("Observación para Empanada de pino")
        .fill("Calientes");

      // Alternar a vista móvil sin recargar
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByText("2 × Empanada de pino")).toBeVisible();
      await expect(page.getByLabel("Nota para Empanada de pino")).toHaveValue(
        "Calientes",
      );

      // Volver a escritorio
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(page.getByText("2 × Empanada de pino")).toBeVisible();
      await expect(
        page.getByLabel("Observación para Empanada de pino"),
      ).toHaveValue("Calientes");

      // Cambiar de sección a Ventas y volver a Salón
      await page.getByRole("button", { name: "Ventas" }).click();
      await expect(page.getByRole("heading", { name: "Ventas" })).toBeVisible();

      await page.getByRole("button", { name: "Salón" }).click();
      await page
        .getByRole("button", { name: new RegExp(mesa.nombre!) })
        .click();
      await page.getByRole("button", { name: "Revisar pedido" }).click();
      await expect(page.getByText("2 × Empanada de pino")).toBeVisible();
      await expect(
        page.getByLabel("Observación para Empanada de pino"),
      ).toHaveValue("Calientes");
    } finally {
      await adminApi.dispose();
    }
  });

  test("dos dispositivos concurrentes detectan cambios en la mesa y sincronizan en tiempo real", async ({
    browser,
    baseURL,
  }) => {
    const adminApi = await crearClienteAdmin(baseURL!);
    const ctxMesero = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
    });
    const ctxAdmin = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
    });

    try {
      const mesa = await crearMesaAislada(adminApi, "E2E Concurrente");
      const pageMesero = await ctxMesero.newPage();
      const pageAdmin = await ctxAdmin.newPage();

      await Promise.all([
        ingresarComoMesero(pageMesero),
        ingresarComoAdmin(pageAdmin),
      ]);

      // Dispositivo 1 (mesero) arma un borrador y pasa a revisar sin enviar
      await pageMesero
        .getByRole("button", { name: new RegExp(mesa.nombre!) })
        .click();
      await pageMesero
        .getByRole("button", { name: "Agregar Pollo con papas" })
        .click();
      await pageMesero.getByRole("button", { name: /Revisar pedido/i }).click();

      // Dispositivo 2 (admin) abre la misma mesa y envía su propia ronda
      await pageAdmin
        .getByRole("button", { name: new RegExp(mesa.nombre!) })
        .click();
      await pageAdmin
        .getByRole("button", { name: "Agregar Bebida 350 ml" })
        .click();
      await pageAdmin.getByRole("button", { name: "Revisar pedido" }).click();
      await pageAdmin.getByRole("button", { name: "Enviar a cocina" }).click();
      await expect(pageAdmin.getByText("Pedido #1")).toBeVisible();

      // Dispositivo 1 recibe notificación en tiempo real y bloquea envío hasta revisar
      await expect(
        pageMesero.getByText(/La cuenta de esta mesa cambió/i),
      ).toBeVisible();
      await expect(
        pageMesero.getByRole("button", { name: /Enviar a cocina/i }),
      ).toBeDisabled();

      await pageMesero.getByRole("button", { name: "Revisar cambios" }).click();
      await pageMesero.getByRole("button", { name: /Revisar pedido/i }).click();
      await pageMesero
        .getByRole("button", { name: /Enviar a cocina/i })
        .click();

      // Dispositivo 2 recibe el Pedido #2 en tiempo real sin recargar
      await expect(pageAdmin.getByText("Pedido #2")).toBeVisible();
      await expect(pageAdmin.getByText("1 × Pollo con papas")).toBeVisible();
    } finally {
      await ctxMesero.close();
      await ctxAdmin.close();
      await adminApi.dispose();
    }
  });

  test("al revocar sesión del mesero cierra sesión sin reconectar WebSocket y tolera fallo temporal de red", async ({
    browser,
    baseURL,
  }) => {
    const adminApi = await crearClienteAdmin(baseURL!);
    const ctxMesero = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
    });

    try {
      const mesero = await crearMeseroAislado(adminApi, "E2E Revocado", "2468");
      const pageMesero = await ctxMesero.newPage();

      // 1. Simular fallo temporal de red en /ws y /api/auth/yo (503): NO debe cerrar sesión
      let falloSimulado = true;
      await pageMesero.route("**/api/auth/yo", async (route) => {
        if (falloSimulado) {
          await route.fulfill({ status: 503, body: "{}" });
          return;
        }
        await route.continue();
      });
      await pageMesero.routeWebSocket("**/ws", (ws) => {
        if (falloSimulado) {
          ws.close();
          return;
        }
        ws.connectToServer();
      });

      await ingresarComoMesero(pageMesero, "2468");
      await expect(pageMesero.getByText("Reconectando")).toBeVisible();
      await expect(
        pageMesero.getByRole("heading", { name: /Salón/i }),
      ).toBeVisible();

      // 2. Recuperar red y conectar WebSocket real
      falloSimulado = false;
      const wsConectado = pageMesero.waitForEvent("websocket", (ws) =>
        ws.url().endsWith("/ws"),
      );
      await wsConectado;
      await expect(pageMesero.getByText("Reconectando")).toBeHidden();

      // 3. Revocar sesión desde administración: debe cerrar sesión sin reconectar /ws
      let wsDespuesDeRevocar = 0;
      let revocado = false;
      pageMesero.on("websocket", (ws) => {
        if (revocado && ws.url().endsWith("/ws")) {
          wsDespuesDeRevocar += 1;
        }
      });

      revocado = true;
      await desactivarMeseroApi(adminApi, mesero.id);

      await expect(
        pageMesero.getByText("Ingresa tu PIN personal de 4 dígitos."),
      ).toBeVisible();

      await pageMesero.waitForTimeout(2_500);
      expect(wsDespuesDeRevocar).toBe(0);
    } finally {
      await ctxMesero.close();
      await adminApi.dispose();
    }
  });

  test("fecha inicial y máxima de ventas usa TZ_LOCAL del restaurante y actualiza al cambiar de día", async ({
    browser,
    baseURL,
  }) => {
    // El restaurante corre en America/Santiago (UTC-3 en diciembre).
    // El navegador corre en Asia/Tokyo (UTC+9, 12h adelante).
    // A las 2026-12-27T02:59:50Z:
    // - En Tokio ya es 2026-12-27 11:59:50
    // - En Santiago todavía es 2026-12-26 23:59:50
    const ctx = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
      timezoneId: "Asia/Tokyo",
    });

    try {
      const page = await ctx.newPage();
      await page.clock.install({ time: new Date("2026-12-27T02:59:50.000Z") });

      await ingresarComoAdmin(page);
      await page.getByRole("button", { name: "Ventas" }).click();

      const inputFecha = page.getByLabel("Fecha de ventas");
      await expect(inputFecha).toHaveValue("2026-12-26");
      await expect(inputFecha).toHaveAttribute("max", "2026-12-26");

      // Cruzar medianoche en America/Santiago (03:00:00Z -> 2026-12-27 00:00:05)
      await page.clock.runFor(15_000);

      await expect(inputFecha).toHaveValue("2026-12-27");
      await expect(inputFecha).toHaveAttribute("max", "2026-12-27");
    } finally {
      await ctx.close();
    }
  });
});
