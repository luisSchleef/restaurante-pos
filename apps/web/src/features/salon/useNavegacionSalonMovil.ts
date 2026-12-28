import { useEffect, useState } from "react";
import type { MesaSalon } from "../../api/cliente";
import { etiquetaMesa } from "../../shared/lib/formato";
import {
  useHistorialMovil,
  type ControladorHistorial,
  type PantallaHistorial,
} from "../../shared/lib/historialMovil";
import type { ControlEstadoRonda } from "../pedidos";

export type PantallaMovil = PantallaHistorial;

export type EstadoSalonCompartido = {
  pantalla: PantallaMovil;
  setPantalla: (p: PantallaMovil) => void;
  volverA: "home" | "cobrar";
  setVolverA: (v: "home" | "cobrar") => void;
  mesaIdActiva: string | null;
  setMesaIdActiva: (id: string | null) => void;
  estadoRonda?: ControlEstadoRonda;
  historial: ControladorHistorial;
  registrarCierreModales: (fn: () => void) => void;
};

export function esPantallaRaizMovil(pantalla: PantallaMovil): boolean {
  return (
    pantalla === "mas" ||
    pantalla === "home" ||
    pantalla === "pending" ||
    pantalla === "cobrar"
  );
}

export function resolverTituloSalonMovil({
  pantalla,
  mesaActiva,
  tituloAdmin,
}: {
  pantalla: PantallaMovil;
  mesaActiva: Pick<MesaSalon, "numero" | "nombre"> | null;
  tituloAdmin?: string;
}): string {
  if (pantalla === "mas") return tituloAdmin ?? "Gestión";
  if (pantalla === "home") return "Salón";
  if (pantalla === "pending") return "Pendientes";
  if (pantalla === "cobrar") return "Por cobrar";
  if (pantalla === "review") return "Revisar pedido";
  return mesaActiva
    ? etiquetaMesa(mesaActiva.numero, mesaActiva.nombre)
    : "Mesa";
}

export function resolverPantallaAnteriorMovil({
  pantalla,
  volverA,
  tieneCuentaActiva,
}: {
  pantalla: PantallaMovil;
  volverA: "home" | "cobrar";
  tieneCuentaActiva: boolean;
}): PantallaMovil {
  if (pantalla === "review") return "edit";
  if (pantalla === "edit" && tieneCuentaActiva) return "table";
  return volverA;
}

export function useNavegacionSalonMovil({
  compartido,
  tieneTituloAdmin,
  alLimpiarErrorEnvio,
  alCerrarModales,
}: {
  compartido?: EstadoSalonCompartido;
  tieneTituloAdmin: boolean;
  alLimpiarErrorEnvio: () => void;
  alCerrarModales: () => void;
}) {
  const [pantallaLocal, setPantallaLocal] = useState<PantallaMovil>(
    tieneTituloAdmin ? "mas" : "home",
  );
  const [volverALocal, setVolverALocal] = useState<"home" | "cobrar">("home");
  const [mesaIdLocal, setMesaIdLocal] = useState<string | null>(null);

  const pantalla = compartido ? compartido.pantalla : pantallaLocal;
  const setPantalla = compartido ? compartido.setPantalla : setPantallaLocal;
  const volverA = compartido ? compartido.volverA : volverALocal;
  const mesaIdActiva = compartido ? compartido.mesaIdActiva : mesaIdLocal;
  const setMesaIdActiva = compartido
    ? compartido.setMesaIdActiva
    : setMesaIdLocal;

  const historialLocal = useHistorialMovil({
    activo: !compartido,
    alRestaurarVista: (vista) => {
      alLimpiarErrorEnvio();
      setVolverALocal(vista.volverA);
      setMesaIdLocal(vista.mesaId);
      setPantallaLocal(vista.pantalla);
    },
    alCerrarModales,
  });
  const historial = compartido ? compartido.historial : historialLocal;

  useEffect(() => {
    if (!compartido) return;
    compartido.registrarCierreModales(alCerrarModales);
    return () => {
      compartido.registrarCierreModales(() => {});
    };
  }, [compartido, alCerrarModales]);

  return {
    pantalla,
    setPantalla,
    volverA,
    mesaIdActiva,
    setMesaIdActiva,
    historial,
  };
}
