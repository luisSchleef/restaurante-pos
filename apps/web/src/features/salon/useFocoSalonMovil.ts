import { useCallback, useEffect, useRef } from "react";
import type { PantallaMovil } from "./useNavegacionSalonMovil";

export type FocoPrevioMovil =
  { tipo: "mesa"; id: string } | { tipo: "seccion"; id: string };

export type DestinoFocoMovil =
  | { tipo: "mesa"; id: string }
  | { tipo: "seccion"; id: string }
  | { tipo: "encabezado" }
  | null;

export type VistaFocoMovil = {
  pantalla: PantallaMovil;
  tituloAdmin: string | null;
  mesaIdActiva: string | null;
};

function esMismaVista(a: VistaFocoMovil, b: VistaFocoMovil): boolean {
  return (
    a.pantalla === b.pantalla &&
    a.tituloAdmin === b.tituloAdmin &&
    a.mesaIdActiva === b.mesaIdActiva
  );
}

export function resolverDestinoFocoMovil({
  vistaPrevia,
  vistaActual,
  ultimoFoco,
}: {
  vistaPrevia: VistaFocoMovil | null;
  vistaActual: VistaFocoMovil;
  ultimoFoco: FocoPrevioMovil | null;
}): DestinoFocoMovil {
  if (!vistaPrevia || esMismaVista(vistaPrevia, vistaActual)) return null;

  const volviendoDeMesa =
    vistaPrevia.pantalla === "table" ||
    vistaPrevia.pantalla === "edit" ||
    vistaPrevia.pantalla === "review";
  if (
    (vistaActual.pantalla === "home" || vistaActual.pantalla === "cobrar") &&
    volviendoDeMesa &&
    ultimoFoco?.tipo === "mesa"
  ) {
    return { tipo: "mesa", id: ultimoFoco.id };
  }

  if (
    vistaActual.pantalla === "mas" &&
    !vistaActual.tituloAdmin &&
    vistaPrevia.pantalla === "mas" &&
    vistaPrevia.tituloAdmin &&
    ultimoFoco?.tipo === "seccion"
  ) {
    return { tipo: "seccion", id: ultimoFoco.id };
  }

  if (
    vistaActual.pantalla === "table" ||
    vistaActual.pantalla === "edit" ||
    vistaActual.pantalla === "review" ||
    (vistaActual.pantalla === "mas" && Boolean(vistaActual.tituloAdmin))
  ) {
    return { tipo: "encabezado" };
  }

  return null;
}

export function useFocoSalonMovil({
  pantalla,
  mesaIdActiva,
  tituloAdmin,
  seccionIdAdmin,
}: {
  pantalla: PantallaMovil;
  mesaIdActiva: string | null;
  tituloAdmin?: string;
  seccionIdAdmin?: string;
}) {
  const h1Ref = useRef<HTMLHeadingElement>(null);
  const ultimoFocoRef = useRef<FocoPrevioMovil | null>(null);
  const vistaPrevRef = useRef<VistaFocoMovil | null>(null);

  const recordarFocoMesa = useCallback((mesaId: string) => {
    ultimoFocoRef.current = { tipo: "mesa", id: mesaId };
  }, []);

  useEffect(() => {
    if (seccionIdAdmin && seccionIdAdmin !== "salon") {
      ultimoFocoRef.current = { tipo: "seccion", id: seccionIdAdmin };
    }
  }, [seccionIdAdmin]);

  const tituloNormalizado = tituloAdmin ?? null;

  useEffect(() => {
    const vistaActual: VistaFocoMovil = {
      pantalla,
      tituloAdmin: tituloNormalizado,
      mesaIdActiva,
    };
    const vistaPrevia = vistaPrevRef.current;
    vistaPrevRef.current = vistaActual;

    const destino = resolverDestinoFocoMovil({
      vistaPrevia,
      vistaActual,
      ultimoFoco: ultimoFocoRef.current,
    });
    if (!destino) return;

    const raf = requestAnimationFrame(() => {
      if (destino.tipo === "mesa") {
        const tarjeta = document.querySelector<HTMLElement>(
          `[data-mesa-id="${CSS.escape(destino.id)}"]`,
        );
        if (tarjeta) {
          tarjeta.focus();
          return;
        }
      } else if (destino.tipo === "seccion") {
        const boton = document.querySelector<HTMLElement>(
          `[data-seccion-id="${CSS.escape(destino.id)}"]`,
        );
        if (boton) {
          boton.focus();
          return;
        }
      }
      if (destino.tipo === "encabezado") {
        h1Ref.current?.focus();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [pantalla, tituloNormalizado, mesaIdActiva]);

  return { h1Ref, recordarFocoMesa };
}
