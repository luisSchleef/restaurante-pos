export {
  actualizarConfiguracionImpresion,
  obtenerEstadoImpresionAdmin,
  sincronizarConectorImpresion,
  UMBRAL_CONECTOR_CONECTADO_MS,
} from "./configuracion";
export {
  crearEsperadorPruebasImpresion,
  expirarPruebaSiSigueActiva,
  iniciarPruebaImpresion,
  obtenerPruebaImpresion,
  reportarPruebaImpresion,
  type EsperadorPruebasImpresion,
} from "./pruebas";
export {
  autorizarReimpresion,
  reportarComanda,
  reservarSiguienteComanda,
  resolverAnulacionIncierta,
  type ComandaEstado,
  type ResultadoReporteComanda,
  type TrabajoComanda,
} from "./repositorio";
export { rutasImpresion } from "./rutas";
