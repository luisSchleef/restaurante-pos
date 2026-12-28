import { useEffect, useMemo, useRef } from "react";

export type PantallaHistorial =
  "mas" | "home" | "pending" | "cobrar" | "table" | "edit" | "review";

export type TabHistorial = "home" | "pending" | "cobrar" | "mas";

export type SeccionHistorial =
  "salon" | "ventas" | "productos" | "mesas" | "meseros" | "configuracion";

export type VistaMovil = {
  pantalla: PantallaHistorial;
  volverA: "home" | "cobrar";
  mesaId: string | null;
  seccion: SeccionHistorial;
};

export type EntradaHistorial = {
  __mesaNav: string;
  depth: number;
  vista: VistaMovil;
  modal: string | null;
};

export const VISTA_RAIZ: VistaMovil = {
  pantalla: "home",
  volverA: "home",
  mesaId: null,
  seccion: "salon",
};

export type ControladorHistorial = {
  irATab: (tab: TabHistorial) => void;
  empujarVista: (vista: VistaMovil) => void;
  abrirModal: (modal: string) => void;
  cerrarModal: () => void;
  volverAHome: () => void;
  retroceder: (fallback?: () => void) => void;
};

export type EntornoHistorial = {
  history: Pick<
    History,
    "state" | "pushState" | "replaceState" | "go" | "back"
  >;
  pathname: () => string;
  addPopStateListener: (fn: (ev: PopStateEvent) => void) => void;
  removePopStateListener: (fn: (ev: PopStateEvent) => void) => void;
};

type CallbacksHistorial = {
  alRestaurarVista: (vista: VistaMovil) => void;
  alCerrarModales: () => void;
};

type PendienteUnwind = {
  targetDepth: number;
  replaceWith?: EntradaHistorial;
  afterPop: (() => void)[];
  timer?: ReturnType<typeof setTimeout>;
};

const ENTORNO_NAVEGADOR: EntornoHistorial = {
  get history() {
    return window.history;
  },
  pathname: () => window.location.pathname,
  addPopStateListener: (fn) => window.addEventListener("popstate", fn),
  removePopStateListener: (fn) => window.removeEventListener("popstate", fn),
};

function esEntradaSesion(
  estado: unknown,
  sessionId: string,
): estado is EntradaHistorial {
  if (!estado || typeof estado !== "object") return false;
  const e = estado as Partial<EntradaHistorial>;
  return (
    e.__mesaNav === sessionId &&
    typeof e.depth === "number" &&
    Boolean(e.vista) &&
    typeof e.vista?.pantalla === "string"
  );
}

export function crearHistorialMovil({
  entorno = ENTORNO_NAVEGADOR,
  vistaInicial = VISTA_RAIZ,
  callbacks,
  sessionId = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
}: {
  entorno?: EntornoHistorial;
  vistaInicial?: VistaMovil;
  callbacks: () => CallbacksHistorial;
  sessionId?: string;
}): ControladorHistorial & { destruir: () => void } {
  const pathnameInicial = entorno.pathname();
  let depth = 0;
  let vista: VistaMovil = { ...vistaInicial };
  let modal: string | null = null;
  let pending: PendienteUnwind | null = null;
  let destruido = false;

  function crearEntrada(
    d: number,
    v: VistaMovil,
    m: string | null,
  ): EntradaHistorial {
    return {
      __mesaNav: sessionId,
      depth: d,
      vista: { ...v },
      modal: m,
    };
  }

  function limpiarTimer(p: PendienteUnwind | null) {
    if (p?.timer !== undefined) {
      clearTimeout(p.timer);
    }
  }

  function drenarCola(cola: (() => void)[]) {
    for (let i = 0; i < cola.length; i++) {
      if (destruido) return;
      if (pending) {
        pending.afterPop.push(...cola.slice(i));
        return;
      }
      cola[i]!();
    }
  }

  function ejecutarOEncolar(fn: () => void) {
    if (destruido) return;
    if (pending) {
      pending.afterPop.push(fn);
      return;
    }
    fn();
  }

  function iniciarUnwind(
    targetDepth: number,
    delta: number,
    replaceWith?: EntradaHistorial,
  ) {
    const p: PendienteUnwind = {
      targetDepth,
      replaceWith,
      afterPop: [],
    };
    p.timer = setTimeout(() => {
      if (pending !== p || destruido) return;
      pending = null;
      const st = entorno.history.state;
      if (p.replaceWith) {
        depth = p.replaceWith.depth;
        vista = { ...p.replaceWith.vista };
        modal = p.replaceWith.modal;
        entorno.history.replaceState(p.replaceWith, "", entorno.pathname());
      } else if (esEntradaSesion(st, sessionId)) {
        depth = st.depth;
        vista = { ...st.vista };
        modal = st.modal;
      } else {
        depth = targetDepth;
        modal = null;
      }
      drenarCola(p.afterPop);
    }, 500);
    pending = p;
    entorno.history.go(-delta);
  }

  function onPopState(ev: PopStateEvent) {
    if (destruido) return;

    if (pending) {
      const p = pending;
      limpiarTimer(p);
      pending = null;
      if (p.replaceWith) {
        depth = p.replaceWith.depth;
        vista = { ...p.replaceWith.vista };
        modal = p.replaceWith.modal;
        entorno.history.replaceState(p.replaceWith, "", entorno.pathname());
      } else if (esEntradaSesion(ev.state, sessionId)) {
        depth = ev.state.depth;
        vista = { ...ev.state.vista };
        modal = ev.state.modal;
      } else {
        depth = p.targetDepth;
        modal = null;
      }
      drenarCola(p.afterPop);
      return;
    }

    const cb = callbacks();
    if (esEntradaSesion(ev.state, sessionId)) {
      depth = ev.state.depth;
      vista = { ...ev.state.vista };
      modal = null;
      if (ev.state.modal) {
        entorno.history.replaceState(
          crearEntrada(depth, vista, null),
          "",
          entorno.pathname(),
        );
      }
      cb.alCerrarModales();
      cb.alRestaurarVista(vista);
      return;
    }

    if (entorno.pathname() !== pathnameInicial) {
      return;
    }

    depth = 0;
    vista = { ...VISTA_RAIZ };
    modal = null;
    entorno.history.replaceState(
      crearEntrada(0, vista, null),
      "",
      entorno.pathname(),
    );
    cb.alCerrarModales();
    cb.alRestaurarVista(vista);
  }

  entorno.history.replaceState(
    crearEntrada(0, vista, null),
    "",
    pathnameInicial,
  );
  entorno.addPopStateListener(onPopState);

  return {
    irATab(tab) {
      const nuevaVista: VistaMovil = {
        pantalla: tab,
        volverA: "home",
        mesaId: null,
        seccion: "salon",
      };
      const cb = callbacks();
      cb.alCerrarModales();
      cb.alRestaurarVista(nuevaVista);

      ejecutarOEncolar(() => {
        if (tab === "home") {
          const entrada = crearEntrada(0, nuevaVista, null);
          if (depth === 0) {
            vista = nuevaVista;
            modal = null;
            entorno.history.replaceState(entrada, "", entorno.pathname());
          } else {
            iniciarUnwind(0, depth, entrada);
          }
          return;
        }

        const entrada = crearEntrada(1, nuevaVista, null);
        if (depth === 0) {
          depth = 1;
          vista = nuevaVista;
          modal = null;
          entorno.history.pushState(entrada, "", entorno.pathname());
        } else if (depth === 1) {
          vista = nuevaVista;
          modal = null;
          entorno.history.replaceState(entrada, "", entorno.pathname());
        } else {
          iniciarUnwind(1, depth - 1, entrada);
        }
      });
    },

    empujarVista(nuevaVista) {
      const cb = callbacks();
      cb.alCerrarModales();
      cb.alRestaurarVista(nuevaVista);

      ejecutarOEncolar(() => {
        if (modal !== null) {
          vista = { ...nuevaVista };
          modal = null;
          entorno.history.replaceState(
            crearEntrada(depth, vista, null),
            "",
            entorno.pathname(),
          );
          return;
        }
        depth += 1;
        vista = { ...nuevaVista };
        modal = null;
        entorno.history.pushState(
          crearEntrada(depth, vista, null),
          "",
          entorno.pathname(),
        );
      });
    },

    abrirModal(nombre) {
      ejecutarOEncolar(() => {
        if (modal !== null) {
          modal = nombre;
          entorno.history.replaceState(
            crearEntrada(depth, vista, modal),
            "",
            entorno.pathname(),
          );
          return;
        }
        depth += 1;
        modal = nombre;
        entorno.history.pushState(
          crearEntrada(depth, vista, modal),
          "",
          entorno.pathname(),
        );
      });
    },

    cerrarModal() {
      ejecutarOEncolar(() => {
        if (modal === null) return;
        if (depth > 0) {
          iniciarUnwind(depth - 1, 1);
        } else {
          modal = null;
          entorno.history.replaceState(
            crearEntrada(0, vista, null),
            "",
            entorno.pathname(),
          );
        }
      });
    },

    volverAHome() {
      const cb = callbacks();
      cb.alCerrarModales();
      cb.alRestaurarVista(VISTA_RAIZ);

      ejecutarOEncolar(() => {
        const entrada = crearEntrada(0, VISTA_RAIZ, null);
        if (depth === 0) {
          vista = { ...VISTA_RAIZ };
          modal = null;
          entorno.history.replaceState(entrada, "", entorno.pathname());
        } else {
          iniciarUnwind(0, depth, entrada);
        }
      });
    },

    retroceder(fallback) {
      ejecutarOEncolar(() => {
        if (depth > 0) {
          entorno.history.back();
        } else {
          fallback?.();
        }
      });
    },

    destruir() {
      destruido = true;
      limpiarTimer(pending);
      pending = null;
      entorno.removePopStateListener(onPopState);
    },
  };
}

export function useHistorialMovil({
  activo,
  vistaInicial = VISTA_RAIZ,
  alRestaurarVista,
  alCerrarModales,
}: {
  activo: boolean;
  vistaInicial?: VistaMovil;
  alRestaurarVista: (vista: VistaMovil) => void;
  alCerrarModales: () => void;
}): ControladorHistorial {
  const callbacksRef = useRef<CallbacksHistorial>({
    alRestaurarVista,
    alCerrarModales,
  });
  callbacksRef.current = { alRestaurarVista, alCerrarModales };

  const vistaInicialRef = useRef(vistaInicial);
  vistaInicialRef.current = vistaInicial;

  const ctrlRef = useRef<
    (ControladorHistorial & { destruir: () => void }) | null
  >(null);

  useEffect(() => {
    if (!activo) {
      ctrlRef.current = null;
      return;
    }
    const ctrl = crearHistorialMovil({
      vistaInicial: vistaInicialRef.current,
      callbacks: () => callbacksRef.current,
    });
    ctrlRef.current = ctrl;
    return () => {
      ctrl.destruir();
      if (ctrlRef.current === ctrl) {
        ctrlRef.current = null;
      }
    };
  }, [activo]);

  return useMemo<ControladorHistorial>(
    () => ({
      irATab: (tab) => {
        if (ctrlRef.current) {
          ctrlRef.current.irATab(tab);
        } else {
          callbacksRef.current.alCerrarModales();
          callbacksRef.current.alRestaurarVista({
            pantalla: tab,
            volverA: "home",
            mesaId: null,
            seccion: "salon",
          });
        }
      },
      empujarVista: (vista) => {
        if (ctrlRef.current) {
          ctrlRef.current.empujarVista(vista);
        } else {
          callbacksRef.current.alCerrarModales();
          callbacksRef.current.alRestaurarVista(vista);
        }
      },
      abrirModal: (modal) => {
        ctrlRef.current?.abrirModal(modal);
      },
      cerrarModal: () => {
        ctrlRef.current?.cerrarModal();
      },
      volverAHome: () => {
        if (ctrlRef.current) {
          ctrlRef.current.volverAHome();
        } else {
          callbacksRef.current.alCerrarModales();
          callbacksRef.current.alRestaurarVista(VISTA_RAIZ);
        }
      },
      retroceder: (fallback) => {
        if (ctrlRef.current) {
          ctrlRef.current.retroceder(fallback);
        } else {
          fallback?.();
        }
      },
    }),
    [],
  );
}
