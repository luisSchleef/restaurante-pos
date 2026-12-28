import type { Usuario } from "../api/cliente";
import { SalonMovil, useConexionSalon } from "../features/salon";

type Sesion = {
  usuario: Usuario;
  alSalir: () => void;
};

export function AppMesero(props: Sesion) {
  const { enLinea, estadoConexion } = useConexionSalon(true);
  return (
    <SalonMovil {...props} enLinea={enLinea} estadoConexion={estadoConexion} />
  );
}
