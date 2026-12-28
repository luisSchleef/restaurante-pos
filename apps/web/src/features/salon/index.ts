export type { SolicitudCopia } from "./componentes/AlertasAnulacionSalon";
export {
  SalonMovil,
  type AdministracionMovil,
  type EstadoSalonCompartido,
  type PantallaMovil,
} from "./SalonMovil";
export {
  SalonEscritorio,
  type AccionesSalonEscritorio,
  type DetalleMesaEscritorio,
  type FiltroSalon,
  type ModoDetalle,
  type SalonListaEscritorio,
} from "./SalonEscritorio";
export {
  filtrarProductos,
  invalidarConsultasSalon,
  ordenarMesas,
  resumenMesas,
} from "./salon";
export {
  esRolAdministrador,
  invalidarSalonPorRol,
  manejarErrorNoAutorizado,
  useAvisoSalon,
  useConexionSalon,
  useConsultasSalon,
  useCuentaSalon,
} from "./useConsultasSalon";
