import { useSyncExternalStore } from "react";
import { textoEspera } from "../lib/formato";

// Un único temporizador compartido evita re-renderizar todo el salón cada 30 s.
let ahoraMs = Date.now();
const oyentes = new Set<() => void>();
let intervalo: ReturnType<typeof setInterval> | null = null;

function suscribir(cb: () => void) {
  oyentes.add(cb);
  if (!intervalo) {
    ahoraMs = Date.now();
    intervalo = setInterval(() => {
      ahoraMs = Date.now();
      for (const fn of oyentes) fn();
    }, 30_000);
  }
  return () => {
    oyentes.delete(cb);
    if (oyentes.size === 0 && intervalo) {
      clearInterval(intervalo);
      intervalo = null;
    }
  };
}

function suscribirVacio() {
  return () => undefined;
}

function leerAhora() {
  return ahoraMs;
}

export function useTextoEspera(desde: string | null, activo = true): string {
  const actual = useSyncExternalStore(
    activo ? suscribir : suscribirVacio,
    leerAhora,
    leerAhora,
  );
  return activo ? textoEspera(desde, actual) : "";
}

export function TiempoEspera({ desde }: { desde: string | null }) {
  return <>{useTextoEspera(desde, true)}</>;
}
