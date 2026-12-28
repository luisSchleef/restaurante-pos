import { mkdtempSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { expect, test } from "@playwright/test";
import {
  crearClienteAdmin,
  crearClienteMesero,
  crearMesaAislada,
  drenarComandasPendientes,
  E2E_ADMIN_PASSWORD,
  E2E_ADMIN_USER,
  E2E_IMPRESORA_TOKEN,
  enviarPedidoApi,
  listarProductosApi,
} from "./helpers/api";

async function reservarPuerto(): Promise<number> {
  const srv = createServer();
  await new Promise<void>((resolve, reject) => {
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = srv.address() as AddressInfo;
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  return port;
}

async function esperarHttp(url: string, timeoutMs = 15_000): Promise<void> {
  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`No respondió ${url} en ${timeoutMs} ms`);
}

async function detenerHijo(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.exitCode !== null) return;
  proc.kill("SIGTERM");
  await Promise.race([
    new Promise<void>((resolve) => proc.once("exit", () => resolve())),
    new Promise<void>((resolve) =>
      setTimeout(() => {
        if (proc.exitCode === null) proc.kill("SIGKILL");
        resolve();
      }, 3000),
    ),
  ]);
}

async function obtenerJobsSimulador(
  httpPort: number,
): Promise<
  Array<{ id: string; text?: string; raw?: string; lines?: string[] }>
> {
  const res = await fetch(
    `http://127.0.0.1:${httpPort}/api/jobs?printer=cocina`,
  );
  if (!res.ok) {
    throw new Error(`Error consultando simulador: ${res.status}`);
  }
  const data = (await res.json()) as
    | Array<{ id: string; text?: string; raw?: string; lines?: string[] }>
    | {
        jobs?: Array<{
          id: string;
          text?: string;
          raw?: string;
          lines?: string[];
        }>;
      };
  return Array.isArray(data) ? data : (data.jobs ?? []);
}

test.describe("Configuración de impresora ESC/POS desde /admin > Configuración > Impresión", () => {
  test("flujo completo con simulador real: permisos, hot-reload, pruebas, desactivación, desconexión y vista móvil", async ({
    browser,
    baseURL,
  }) => {
    const raizRepo = path.resolve(__dirname, "..");
    const simHttpPort = await reservarPuerto();
    const simTcpPort = await reservarPuerto();
    const dirSimulador = mkdtempSync(
      path.join(os.tmpdir(), "mesa-pos-e2e-sim-"),
    );

    let simuladorProc: ChildProcess | null = null;
    let conectorProc: ChildProcess | null = null;
    const adminApi = await crearClienteAdmin(baseURL!);
    const meseroApi = await crearClienteMesero(baseURL!);
    const ctxEscritorio = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 860 },
    });
    const ctxMovil = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
    });

    try {
      // 0. Drenar comandas remanentes de pruebas E2E anteriores para iniciar con cola limpia
      await drenarComandasPendientes(adminApi);

      // 1. Verificar permisos y aislamiento en ruta pública
      const pubRes = await meseroApi.get("/api/configuracion");
      expect(pubRes.ok()).toBe(true);
      const pubJson = await pubRes.json();
      expect(Object.keys(pubJson).sort()).toEqual([
        "nombreRestaurante",
        "zonaHoraria",
      ]);

      const meseroImpresionRes = await meseroApi.get("/api/admin/impresion");
      expect(meseroImpresionRes.status()).toBe(403);

      // 2. Iniciar simulador ESC/POS aislado en loopback
      simuladorProc = spawn(
        "bun",
        [
          "--no-env-file",
          path.join(
            raizRepo,
            "node_modules/escpos-printer-emulator/dist/cli.js",
          ),
          "start",
          "--http",
          `127.0.0.1:${simHttpPort}`,
          "--printer",
          `id=cocina,name=Cocina,host=127.0.0.1,port=${simTcpPort},paper=80`,
        ],
        { cwd: dirSimulador, stdio: "ignore" },
      );
      await esperarHttp(`http://127.0.0.1:${simHttpPort}/api/printers/cocina`);

      // 3. Iniciar conector sin impresora configurada (como instalación nueva)
      conectorProc = spawn(
        "bun",
        ["--no-env-file", path.join(raizRepo, "apps/impresion/src/index.ts")],
        {
          cwd: raizRepo,
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            NODE_ENV: "development",
            API_URL: baseURL!,
            IMPRESORA_TOKEN: E2E_IMPRESORA_TOKEN,
            IMPRESORA_PERMITIR_LOOPBACK: "true",
            IMPRESION_INTERVALO_MS: "300",
            TZ_LOCAL: "America/Santiago",
          },
          stdio: "ignore",
        },
      );

      // 4. Abrir /admin > Configuración > Impresión en escritorio
      const page = await ctxEscritorio.newPage();
      await page.goto("/admin");
      await page.getByLabel("Usuario").fill(E2E_ADMIN_USER);
      await page
        .getByLabel("Contraseña", { exact: true })
        .fill(E2E_ADMIN_PASSWORD);
      await page.getByRole("button", { name: "Ingresar" }).click();
      await expect(page.getByRole("heading", { name: "Salón" })).toBeVisible();

      await page.getByRole("button", { name: "Configuración" }).click();
      await expect(
        page.getByRole("heading", { name: "Impresión" }),
      ).toBeVisible();

      // Conector conectado en vivo
      await expect(page.getByText("Conectado", { exact: true })).toBeVisible();

      // Validación rechaza IP pública
      await page.getByLabel("Dirección IP LAN").fill("8.8.8.8");
      await page.getByRole("button", { name: "Guardar configuración" }).click();
      await expect(page.getByRole("alert")).toContainText("red local");

      // Configurar simulador loopback, puerto efímero, 80 mm y activar
      await page.getByLabel("Nombre de la impresora").fill("Cocina E2E");
      await page.getByLabel("Dirección IP LAN").fill("127.0.0.1");
      await page.getByLabel("Puerto TCP").fill(String(simTcpPort));
      await page.getByLabel("Activar impresión de comandas").check();
      await page.getByRole("button", { name: "Guardar configuración" }).click();
      await expect(
        page.getByText("Configuración de impresión guardada"),
      ).toBeVisible();

      // Probar conexión real contra simulador
      await page.getByRole("button", { name: "Probar conexión" }).click();
      await expect(
        page.getByText("Conexión verificada: impresora lista"),
      ).toBeVisible();

      // Simular impresora sin papel -> el conector sigue Conectado pero la impresora reporta error claro
      const resSinPapel = await fetch(
        `http://127.0.0.1:${simHttpPort}/api/printers/cocina/status`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ paperOut: true }),
        },
      );
      expect(resSinPapel.ok).toBe(true);
      await page.getByRole("button", { name: "Probar conexión" }).click();
      await expect(page.getByRole("alert")).toContainText(
        "Impresora sin papel",
      );
      await expect(page.getByText("Conectado", { exact: true })).toBeVisible();

      // Restaurar papel y confirmar ticket de prueba real contra simulador
      const resConPapel = await fetch(
        `http://127.0.0.1:${simHttpPort}/api/printers/cocina/status`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ paperOut: false }),
        },
      );
      expect(resConPapel.ok).toBe(true);

      const jobsAntes = await obtenerJobsSimulador(simHttpPort);
      await page
        .getByRole("button", { name: "Imprimir ticket de prueba" })
        .click();
      await expect(
        page.getByText("Ticket de prueba impreso correctamente"),
      ).toBeVisible();

      const jobsTrasPrueba = await obtenerJobsSimulador(simHttpPort);
      expect(jobsTrasPrueba.length).toBe(jobsAntes.length + 1);
      const rawPruebaRes = await fetch(
        `http://127.0.0.1:${simHttpPort}/api/jobs/${jobsTrasPrueba[0]!.id}/raw`,
      );
      expect(rawPruebaRes.ok).toBe(true);
      const rawPrueba = Buffer.from(await rawPruebaRes.arrayBuffer()).toString(
        "latin1",
      );
      expect(rawPrueba).toContain("TICKET DE PRUEBA");
      expect(rawPrueba).toContain("Cocina E2E");

      // 5. Cambio en caliente a 58 mm y pedido real del mesero -> se imprime sin reiniciar conector
      await page.getByText("58 mm").click();
      await page.getByRole("button", { name: "Guardar configuración" }).click();
      await expect(
        page.getByText("Configuración de impresión guardada"),
      ).toBeVisible();

      const mesa = await crearMesaAislada(adminApi, "Mesa Impresora E2E");
      const productos = await listarProductosApi(meseroApi);
      await enviarPedidoApi(meseroApi, mesa.id, [
        { productoId: productos[0]!.id, cantidad: 2, nota: "caliente" },
      ]);

      await expect
        .poll(async () => (await obtenerJobsSimulador(simHttpPort)).length, {
          timeout: 10_000,
        })
        .toBe(jobsTrasPrueba.length + 1);

      // 6. Desactivar impresión: nuevo pedido queda en cola y NO se imprime hasta reactivar
      await page.getByLabel("Activar impresión de comandas").uncheck();
      await page.getByRole("button", { name: "Guardar configuración" }).click();
      await expect(
        page.getByText("Configuración de impresión guardada"),
      ).toBeVisible();

      const mesa2 = await crearMesaAislada(adminApi, "Mesa Cola Pausada");
      await enviarPedidoApi(meseroApi, mesa2.id, [
        { productoId: productos[0]!.id, cantidad: 1 },
      ]);

      await new Promise((r) => setTimeout(r, 1200));
      const jobsPausada = await obtenerJobsSimulador(simHttpPort);
      expect(jobsPausada.length).toBe(jobsTrasPrueba.length + 1);

      // Reactivar impresión -> la comanda pendiente sale en el simulador
      await page.getByLabel("Activar impresión de comandas").check();
      await page.getByRole("button", { name: "Guardar configuración" }).click();
      await expect
        .poll(async () => (await obtenerJobsSimulador(simHttpPort)).length, {
          timeout: 10_000,
        })
        .toBe(jobsTrasPrueba.length + 2);

      // 7. Vista móvil: Más > Configuración muestra la sección Impresión
      const movilPage = await ctxMovil.newPage();
      await movilPage.goto("/admin");
      await movilPage.getByLabel("Usuario").fill(E2E_ADMIN_USER);
      await movilPage
        .getByLabel("Contraseña", { exact: true })
        .fill(E2E_ADMIN_PASSWORD);
      await movilPage.getByRole("button", { name: "Ingresar" }).click();
      await expect(
        movilPage.getByRole("heading", { name: /Salón/i }),
      ).toBeVisible();
      await movilPage.getByRole("button", { name: "Más" }).click();
      await movilPage.getByRole("button", { name: "Configuración" }).click();
      await expect(
        movilPage.getByRole("heading", { name: "Impresión" }),
      ).toBeVisible();
      await expect(movilPage.getByLabel("Dirección IP LAN")).toHaveValue(
        "127.0.0.1",
      );

      // 8. Desconectar conector -> probar conexión falla claramente sin falso éxito
      await detenerHijo(conectorProc);
      conectorProc = null;

      await page.getByRole("button", { name: "Probar conexión" }).click();
      await expect(page.getByRole("alert")).toContainText("conector", {
        timeout: 20_000,
      });
    } finally {
      await detenerHijo(conectorProc);
      await detenerHijo(simuladorProc);
      rmSync(dirSimulador, { recursive: true, force: true });
      await ctxEscritorio.close();
      await ctxMovil.close();
      await adminApi.dispose();
      await meseroApi.dispose();
    }
  });
});
