import { expect, test } from "bun:test";
import { elegirNavegador } from "./navegador-e2e";

test("respeta la ruta explícita aunque haya otros navegadores", async () => {
  const manual = { PLAYWRIGHT_BROWSER_PATH: "/manual" };
  expect(
    await elegirNavegador(
      async () => {},
      manual,
      () => "/otro",
    ),
  ).toBe("/manual");
  await expect(
    elegirNavegador(async () => {
      throw new Error("ruta inválida");
    }, manual),
  ).rejects.toThrow("ruta inválida");
});

test("usa el primer ejecutable que Playwright puede abrir", async () => {
  const intentos: (string | undefined)[] = [];
  const rutas = ["/primero", "/segundo", "/tercero"];
  const elegido = await elegirNavegador(
    async (ruta) => {
      intentos.push(ruta);
      if (ruta === "/primero") throw new Error("incompatible");
    },
    {},
    () => rutas.shift() ?? null,
  );
  expect(elegido).toBe("/segundo");
  expect(intentos).toEqual(["/primero", "/segundo"]);
});

test("prueba Chromium de Playwright y explica cómo instalarlo si falta", async () => {
  const buscar = () => null;
  const intentos: (string | undefined)[] = [];
  await elegirNavegador(
    async (ruta) => {
      intentos.push(ruta);
    },
    {},
    buscar,
  );
  expect(intentos).toEqual([undefined]);
  await expect(
    elegirNavegador(
      async () => {
        throw new Error("ausente");
      },
      {},
      buscar,
    ),
  ).rejects.toThrow("bunx --bun playwright install chromium");
});
