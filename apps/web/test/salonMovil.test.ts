import { describe, expect, test } from "bun:test";
import { resolverDestinoFocoMovil } from "../src/features/salon/useFocoSalonMovil";
import {
  esPantallaRaizMovil,
  resolverPantallaAnteriorMovil,
  resolverTituloSalonMovil,
} from "../src/features/salon/useNavegacionSalonMovil";

describe("SalonMovil: navegación, títulos y restauración de foco", () => {
  test("clasifica pantallas raíz y resuelve títulos según pantalla y contexto", () => {
    expect(esPantallaRaizMovil("home")).toBe(true);
    expect(esPantallaRaizMovil("pending")).toBe(true);
    expect(esPantallaRaizMovil("cobrar")).toBe(true);
    expect(esPantallaRaizMovil("mas")).toBe(true);
    expect(esPantallaRaizMovil("table")).toBe(false);
    expect(esPantallaRaizMovil("edit")).toBe(false);
    expect(esPantallaRaizMovil("review")).toBe(false);

    expect(
      resolverTituloSalonMovil({ pantalla: "home", mesaActiva: null }),
    ).toBe("Salón");
    expect(
      resolverTituloSalonMovil({ pantalla: "pending", mesaActiva: null }),
    ).toBe("Pendientes");
    expect(
      resolverTituloSalonMovil({ pantalla: "cobrar", mesaActiva: null }),
    ).toBe("Por cobrar");
    expect(
      resolverTituloSalonMovil({ pantalla: "review", mesaActiva: null }),
    ).toBe("Revisar pedido");
    expect(
      resolverTituloSalonMovil({
        pantalla: "mas",
        mesaActiva: null,
        tituloAdmin: "Ventas",
      }),
    ).toBe("Ventas");
    expect(
      resolverTituloSalonMovil({ pantalla: "mas", mesaActiva: null }),
    ).toBe("Gestión");
    expect(
      resolverTituloSalonMovil({
        pantalla: "table",
        mesaActiva: { numero: 4, nombre: "Terraza" },
      }),
    ).toBe("Terraza");
    expect(
      resolverTituloSalonMovil({ pantalla: "edit", mesaActiva: null }),
    ).toBe("Mesa");
  });

  test("resuelve la pantalla anterior preservando flujo review -> edit -> table -> origen", () => {
    expect(
      resolverPantallaAnteriorMovil({
        pantalla: "review",
        volverA: "home",
        tieneCuentaActiva: true,
      }),
    ).toBe("edit");
    expect(
      resolverPantallaAnteriorMovil({
        pantalla: "edit",
        volverA: "home",
        tieneCuentaActiva: true,
      }),
    ).toBe("table");
    expect(
      resolverPantallaAnteriorMovil({
        pantalla: "edit",
        volverA: "home",
        tieneCuentaActiva: false,
      }),
    ).toBe("home");
    expect(
      resolverPantallaAnteriorMovil({
        pantalla: "table",
        volverA: "cobrar",
        tieneCuentaActiva: true,
      }),
    ).toBe("cobrar");
  });

  test("restaura foco a tarjeta de mesa, botón de sección o encabezado en transiciones", () => {
    expect(
      resolverDestinoFocoMovil({
        vistaPrevia: null,
        vistaActual: {
          pantalla: "home",
          tituloAdmin: null,
          mesaIdActiva: null,
        },
        ultimoFoco: null,
      }),
    ).toBeNull();

    expect(
      resolverDestinoFocoMovil({
        vistaPrevia: {
          pantalla: "table",
          tituloAdmin: null,
          mesaIdActiva: "m-1",
        },
        vistaActual: {
          pantalla: "home",
          tituloAdmin: null,
          mesaIdActiva: null,
        },
        ultimoFoco: { tipo: "mesa", id: "m-1" },
      }),
    ).toEqual({ tipo: "mesa", id: "m-1" });

    expect(
      resolverDestinoFocoMovil({
        vistaPrevia: {
          pantalla: "review",
          tituloAdmin: null,
          mesaIdActiva: "m-2",
        },
        vistaActual: {
          pantalla: "cobrar",
          tituloAdmin: null,
          mesaIdActiva: null,
        },
        ultimoFoco: { tipo: "mesa", id: "m-2" },
      }),
    ).toEqual({ tipo: "mesa", id: "m-2" });

    expect(
      resolverDestinoFocoMovil({
        vistaPrevia: {
          pantalla: "mas",
          tituloAdmin: "Ventas",
          mesaIdActiva: null,
        },
        vistaActual: {
          pantalla: "mas",
          tituloAdmin: null,
          mesaIdActiva: null,
        },
        ultimoFoco: { tipo: "seccion", id: "ventas" },
      }),
    ).toEqual({ tipo: "seccion", id: "ventas" });

    expect(
      resolverDestinoFocoMovil({
        vistaPrevia: {
          pantalla: "home",
          tituloAdmin: null,
          mesaIdActiva: null,
        },
        vistaActual: {
          pantalla: "table",
          tituloAdmin: null,
          mesaIdActiva: "m-1",
        },
        ultimoFoco: { tipo: "mesa", id: "m-1" },
      }),
    ).toEqual({ tipo: "encabezado" });

    expect(
      resolverDestinoFocoMovil({
        vistaPrevia: {
          pantalla: "mas",
          tituloAdmin: null,
          mesaIdActiva: null,
        },
        vistaActual: {
          pantalla: "mas",
          tituloAdmin: "Productos",
          mesaIdActiva: null,
        },
        ultimoFoco: { tipo: "seccion", id: "productos" },
      }),
    ).toEqual({ tipo: "encabezado" });
  });
});
