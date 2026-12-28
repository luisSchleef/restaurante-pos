import { describe, expect, test } from "bun:test";
import {
  crearHistorialMovil,
  VISTA_RAIZ,
  type EntornoHistorial,
  type VistaMovil,
} from "../src/shared/lib/historialMovil";

function crearMockNavegador(pathnameInicial = "/mesero") {
  let stack: { state: unknown; url: string }[] = [
    { state: null, url: pathnameInicial },
  ];
  let index = 0;
  const listeners = new Set<(ev: PopStateEvent) => void>();

  function dispararPop() {
    const ev = { state: stack[index]?.state ?? null } as PopStateEvent;
    for (const fn of [...listeners]) fn(ev);
  }

  const entorno: EntornoHistorial = {
    history: {
      get state() {
        return stack[index]?.state ?? null;
      },
      pushState(state, _unused, url) {
        stack = stack.slice(0, index + 1);
        stack.push({
          state,
          url:
            typeof url === "string"
              ? url
              : (stack[index]?.url ?? pathnameInicial),
        });
        index = stack.length - 1;
      },
      replaceState(state, _unused, url) {
        stack[index] = {
          state,
          url:
            typeof url === "string"
              ? url
              : (stack[index]?.url ?? pathnameInicial),
        };
      },
      go(delta = 0) {
        const next = index + delta;
        if (next < 0 || next >= stack.length) return;
        index = next;
        dispararPop();
      },
      back() {
        if (index <= 0) return;
        index -= 1;
        dispararPop();
      },
    },
    pathname: () => stack[index]?.url ?? pathnameInicial,
    addPopStateListener: (fn) => {
      listeners.add(fn);
    },
    removePopStateListener: (fn) => {
      listeners.delete(fn);
    },
  };

  return {
    entorno,
    get index() {
      return index;
    },
    get length() {
      return stack.length;
    },
    swipeBack() {
      entorno.history.back();
    },
    swipeForward() {
      entorno.history.go(1);
    },
  };
}

describe("historialMovil", () => {
  test("retrocede paso a paso desde review -> edit -> table -> home sin salir de la app", () => {
    const nav = crearMockNavegador("/mesero");
    let vistaActual: VistaMovil = VISTA_RAIZ;
    let modalesCerrados = 0;

    const h = crearHistorialMovil({
      entorno: nav.entorno,
      callbacks: () => ({
        alRestaurarVista: (v) => {
          vistaActual = v;
        },
        alCerrarModales: () => {
          modalesCerrados += 1;
        },
      }),
    });

    h.empujarVista({
      pantalla: "table",
      volverA: "home",
      mesaId: "m1",
      seccion: "salon",
    });
    h.empujarVista({
      pantalla: "edit",
      volverA: "home",
      mesaId: "m1",
      seccion: "salon",
    });
    h.empujarVista({
      pantalla: "review",
      volverA: "home",
      mesaId: "m1",
      seccion: "salon",
    });

    expect(nav.index).toBe(3);
    expect(vistaActual.pantalla).toBe("review");

    nav.swipeBack();
    expect(nav.index).toBe(2);
    expect(vistaActual).toEqual({
      pantalla: "edit",
      volverA: "home",
      mesaId: "m1",
      seccion: "salon",
    });

    nav.swipeBack();
    expect(nav.index).toBe(1);
    expect(vistaActual.pantalla).toBe("table");

    nav.swipeBack();
    expect(nav.index).toBe(0);
    expect(vistaActual).toEqual(VISTA_RAIZ);
    expect(modalesCerrados).toBeGreaterThan(0);

    h.destruir();
  });

  test("pestañas inferiores no acumulan historial infinito y retroceder vuelve a home", () => {
    const nav = crearMockNavegador("/admin");
    let vistaActual: VistaMovil = VISTA_RAIZ;

    const h = crearHistorialMovil({
      entorno: nav.entorno,
      callbacks: () => ({
        alRestaurarVista: (v) => {
          vistaActual = v;
        },
        alCerrarModales: () => {},
      }),
    });

    h.irATab("pending");
    expect(nav.index).toBe(1);
    expect(vistaActual.pantalla).toBe("pending");

    h.irATab("cobrar");
    expect(nav.index).toBe(1);
    expect(vistaActual.pantalla).toBe("cobrar");

    h.irATab("mas");
    expect(nav.index).toBe(1);
    expect(vistaActual.pantalla).toBe("mas");

    h.empujarVista({
      pantalla: "mas",
      volverA: "home",
      mesaId: null,
      seccion: "productos",
    });
    expect(nav.index).toBe(2);
    expect(vistaActual.seccion).toBe("productos");

    nav.swipeBack();
    expect(nav.index).toBe(1);
    expect(vistaActual).toEqual({
      pantalla: "mas",
      volverA: "home",
      mesaId: null,
      seccion: "salon",
    });

    nav.swipeBack();
    expect(nav.index).toBe(0);
    expect(vistaActual).toEqual(VISTA_RAIZ);

    h.destruir();
  });

  test("cambiar a otra pestaña desde una subsección de Más deja profundidad 1 limpia", () => {
    const nav = crearMockNavegador("/admin");
    let vistaActual: VistaMovil = VISTA_RAIZ;

    const h = crearHistorialMovil({
      entorno: nav.entorno,
      callbacks: () => ({
        alRestaurarVista: (v) => {
          vistaActual = v;
        },
        alCerrarModales: () => {},
      }),
    });

    h.irATab("mas");
    h.empujarVista({
      pantalla: "mas",
      volverA: "home",
      mesaId: null,
      seccion: "ventas",
    });
    expect(nav.index).toBe(2);

    h.irATab("cobrar");
    expect(nav.index).toBe(1);
    expect(vistaActual.pantalla).toBe("cobrar");

    nav.swipeBack();
    expect(nav.index).toBe(0);
    expect(vistaActual).toEqual(VISTA_RAIZ);

    h.destruir();
  });

  test("gesto atrás cierra modal abierto sin perder la pantalla actual", () => {
    const nav = crearMockNavegador("/mesero");
    let vistaActual: VistaMovil = VISTA_RAIZ;
    let modalAbierto = false;

    const h = crearHistorialMovil({
      entorno: nav.entorno,
      callbacks: () => ({
        alRestaurarVista: (v) => {
          vistaActual = v;
        },
        alCerrarModales: () => {
          modalAbierto = false;
        },
      }),
    });

    h.empujarVista({
      pantalla: "table",
      volverA: "home",
      mesaId: "m2",
      seccion: "salon",
    });
    modalAbierto = true;
    h.abrirModal("cobro");

    expect(nav.index).toBe(2);
    expect(modalAbierto).toBe(true);

    nav.swipeBack();
    expect(nav.index).toBe(1);
    expect(modalAbierto).toBe(false);
    expect(vistaActual.pantalla).toBe("table");
    expect(vistaActual.mesaId).toBe("m2");

    nav.swipeBack();
    expect(nav.index).toBe(0);
    expect(vistaActual).toEqual(VISTA_RAIZ);

    h.destruir();
  });

  test("cerrar modal desde la UI y volverAHome limpian la pila sin colisiones", () => {
    const nav = crearMockNavegador("/mesero");
    let vistaActual: VistaMovil = VISTA_RAIZ;
    let modalAbierto = false;

    const h = crearHistorialMovil({
      entorno: nav.entorno,
      callbacks: () => ({
        alRestaurarVista: (v) => {
          vistaActual = v;
        },
        alCerrarModales: () => {
          modalAbierto = false;
        },
      }),
    });

    h.empujarVista({
      pantalla: "table",
      volverA: "home",
      mesaId: "m3",
      seccion: "salon",
    });
    modalAbierto = true;
    h.abrirModal("cobro");
    expect(nav.index).toBe(2);

    modalAbierto = false;
    h.cerrarModal();
    h.cerrarModal();
    expect(nav.index).toBe(1);
    expect(vistaActual.pantalla).toBe("table");

    modalAbierto = true;
    h.abrirModal("cobro");
    expect(nav.index).toBe(2);

    h.volverAHome();
    expect(nav.index).toBe(0);
    expect(modalAbierto).toBe(false);
    expect(vistaActual).toEqual(VISTA_RAIZ);

    h.destruir();
  });

  test("ir adelante hacia un modal cerrado no deja un modal fantasma", () => {
    const nav = crearMockNavegador("/mesero");
    let vistaActual: VistaMovil = VISTA_RAIZ;
    let modalAbierto = false;

    const h = crearHistorialMovil({
      entorno: nav.entorno,
      callbacks: () => ({
        alRestaurarVista: (v) => {
          vistaActual = v;
        },
        alCerrarModales: () => {
          modalAbierto = false;
        },
      }),
    });

    h.empujarVista({
      pantalla: "table",
      volverA: "home",
      mesaId: "m1",
      seccion: "salon",
    });
    modalAbierto = true;
    h.abrirModal("perfil");
    nav.swipeBack();
    expect(modalAbierto).toBe(false);

    nav.swipeForward();
    expect(modalAbierto).toBe(false);
    expect(vistaActual.pantalla).toBe("table");

    h.destruir();
  });
});
